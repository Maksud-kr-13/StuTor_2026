import type { Express, Request, Response } from "express";
import { dispatchPrivatePushEvents, type PrivatePushEvent } from "./push-registry";

import {
  dispatchExpoPush,
  queryFirestoreArrayContains,
  readFirestoreDocument,
  verifyFirebaseBearerToken,
  type ExpoPushPayload,
  type FirebaseIdentity,
  type JsonObject,
} from "./message-push";

export const TARGETED_LEARNING_PUSH_DEDUPE_TTL_MS = 10 * 60_000;
export const TARGETED_LEARNING_PUSH_MAX_STATE_ENTRIES = 2_000;
export const TARGETED_LEARNING_PUSH_TOKEN_MAX_AGE_MS = 60 * 24 * 60 * 60_000;
export const TARGETED_LEARNING_PUSH_RATE_WINDOW_MS = 60_000;
export const TARGETED_LEARNING_PUSH_RATE_LIMIT = 30;

export type TargetedLearningResourceType = "note" | "alert" | "schedule" | "unlock";

export type TargetedLearningPushRequest = {
  resourceType: TargetedLearningResourceType;
  resourceId: string;
};

export type TargetedLearningPushPayload = ExpoPushPayload & {
  channelId: "tutor-notices" | "tutor-notices-silent";
  sound: "alert.mp3" | "message.mp3" | false;
  data: {
    recipientUid: string;
    senderUniqueId: string;
    route: "/" | "/tutor-notes" | "/schedule" | "/game";
    kind: "tutor-note" | "tutor-alert" | "schedule-update" | "game-unlock-approved";
    noticeId?: string;
    eventId?: string;
    unlockRequestId?: string;
  };
};

export type TargetedLearningPushResult = {
  ok: true;
  duplicate: boolean;
  dispatched: number;
  skipped: number;
};

export type TargetedLearningFirestoreReader = (
  documentPath: string,
  bearerToken: string,
) => Promise<JsonObject | null>;

export type TargetedLearningConnectionFinder = (
  ownerUid: string,
  studentUid: string,
  bearerToken: string,
) => Promise<JsonObject | null>;

export type TargetedLearningPushDispatcher = (
  payloads: ExpoPushPayload[],
  expoAccessToken?: string,
) => Promise<{ sent: number }>;

export type TargetedLearningRelayDependencies = {
  authenticate: (bearerToken: string) => Promise<FirebaseIdentity>;
  readFirestore: TargetedLearningFirestoreReader;
  findActiveConnection: TargetedLearningConnectionFinder;
  dispatchExpo: TargetedLearningPushDispatcher;
  dispatchRegistry?: (events: PrivatePushEvent[]) => Promise<{ sent: number; skipped: number; duplicate: boolean }>;
  now?: () => number;
};

export type TargetedLearningRouteInput = {
  authorization?: string;
  body: unknown;
};

export class TargetedLearningPushRelayError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, status = 400, retryable = false) {
    super(message);
    this.name = "TargetedLearningPushRelayError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

function fail(code: string, message: string, status = 400, retryable = false): never {
  throw new TargetedLearningPushRelayError(code, message, status, retryable);
}

function asObject(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizedUniqueId(value: unknown): string | undefined {
  const string = stringValue(value);
  return string ? string.toUpperCase() : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function boundedText(value: unknown, fallback: string, maxLength: number): string {
  return (stringValue(value) || fallback).replace(/\s+/g, " ").slice(0, maxLength);
}

function authorizationToken(header: string | undefined): string {
  if (typeof header !== "string" || !/^Bearer\s+\S+$/.test(header)) {
    fail("unauthorized", "A Firebase bearer token is required.", 401);
  }
  return header.replace(/^Bearer\s+/, "").trim();
}

function parseRequest(value: unknown): TargetedLearningPushRequest {
  const body = asObject(value);
  if (!body || Object.keys(body).sort().join(",") !== "resourceId,resourceType") {
    fail("invalid_request", "Only an opaque learning resource type and ID are accepted.");
  }
  const resourceType = body.resourceType;
  const resourceId = stringValue(body.resourceId);
  if ((resourceType !== "note" && resourceType !== "alert" && resourceType !== "schedule" && resourceType !== "unlock") || !resourceId || !/^[A-Za-z0-9_-]{1,240}$/.test(resourceId)) {
    fail("invalid_request", "The learning resource type or ID is invalid.");
  }
  return { resourceType, resourceId };
}

function participantUids(value: JsonObject | null): string[] {
  return [...new Set(arrayValue(value?.participantUids).map(stringValue).filter((uid): uid is string => Boolean(uid)))];
}

function isActiveConnectionFor(connection: JsonObject | null, ownerUid: string, studentUid: string): boolean {
  if (!connection || stringValue(connection.status) !== "active") return false;
  const participants = participantUids(connection);
  return participants.length === 2 && participants.includes(ownerUid) && participants.includes(studentUid);
}

function isExpoPushToken(value: unknown): value is string {
  return typeof value === "string" && /^ExponentPushToken\[[^\]\r\n]{1,220}\]$/.test(value) && value.length <= 256;
}

type PushDevice = JsonObject & { token: string; updatedAt: number };

function deviceEntries(tokenDocument: JsonObject | null, now: number): PushDevice[] {
  if (!tokenDocument) return [];
  const devices: PushDevice[] = [];
  const savedTokens = asObject(tokenDocument.tokens);
  if (savedTokens) {
    for (const value of Object.values(savedTokens)) {
      const device = asObject(value);
      const token = device && isExpoPushToken(device.token) ? device.token : undefined;
      const updatedAt = finiteNumber(device?.updatedAt);
      if (token && updatedAt !== undefined && updatedAt >= now - TARGETED_LEARNING_PUSH_TOKEN_MAX_AGE_MS) devices.push({ ...device, token, updatedAt });
    }
  }
  const legacyToken = isExpoPushToken(tokenDocument.token) ? tokenDocument.token : undefined;
  const legacyUpdatedAt = finiteNumber(tokenDocument.updatedAt);
  if (legacyToken && legacyUpdatedAt !== undefined && legacyUpdatedAt >= now - TARGETED_LEARNING_PUSH_TOKEN_MAX_AGE_MS) {
    devices.push({ ...tokenDocument, token: legacyToken, updatedAt: legacyUpdatedAt });
  }
  const byToken = new Map<string, PushDevice>();
  for (const device of devices) byToken.set(device.token, device);
  return [...byToken.values()];
}

function isValidClock(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function minutesFromClock(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function localMinuteOfDay(device: JsonObject, now: number): number {
  const timezoneOffsetMinutes = finiteNumber(device.timezoneOffsetMinutes);
  if (timezoneOffsetMinutes !== undefined && timezoneOffsetMinutes >= -840 && timezoneOffsetMinutes <= 840) {
    const local = new Date(now - timezoneOffsetMinutes * 60_000);
    return local.getUTCHours() * 60 + local.getUTCMinutes();
  }
  const timeZone = stringValue(device.timeZone);
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
      const hours = Number(parts.find((part) => part.type === "hour")?.value);
      const minutes = Number(parts.find((part) => part.type === "minute")?.value);
      if (Number.isFinite(hours) && Number.isFinite(minutes)) return hours * 60 + minutes;
    } catch {
      // An invalid optional timezone must not make a notification unsafe.
    }
  }
  const local = new Date(now);
  return local.getHours() * 60 + local.getMinutes();
}

function withinQuietHours(device: JsonObject, now: number): boolean {
  if (device.quietHoursEnabled !== true || !isValidClock(device.quietHoursStart) || !isValidClock(device.quietHoursEnd)) return false;
  const start = minutesFromClock(device.quietHoursStart);
  const end = minutesFromClock(device.quietHoursEnd);
  if (start === end) return false;
  const current = localMinuteOfDay(device, now);
  return start < end ? current >= start && current < end : current >= start || current < end;
}

function hasTutorMute(device: JsonObject, senderUniqueId: string, now: number): boolean {
  const globalUntil = finiteNumber(device.mutedUntil);
  if (globalUntil !== undefined && globalUntil > now) return true;
  const keys = ["mutedContactsUntil", "mutedUntilByThread", "mutes"];
  for (const key of keys) {
    const values = asObject(device[key]);
    const until = values ? finiteNumber(values[senderUniqueId]) : undefined;
    if (until !== undefined && until > now) return true;
  }
  for (const key of ["mutedUniqueIds", "mutedContacts", "mutedThreads"]) {
    if (arrayValue(device[key]).map(stringValue).some((value) => value?.toUpperCase() === senderUniqueId)) return true;
  }
  return false;
}

function recipientEligible(device: PushDevice, senderUniqueId: string, resourceType: TargetedLearningResourceType, now: number): boolean {
  const categoryEnabled = resourceType === "note" || resourceType === "alert"
    ? device.tutorNoticeNotificationsEnabled !== false
    : resourceType === "schedule" ? device.scheduleNotificationsEnabled !== false : device.messageNotificationsEnabled !== false;
  return categoryEnabled
    && !withinQuietHours(device, now)
    && !hasTutorMute(device, senderUniqueId, now);
}

function tokenPreferenceSound(device: PushDevice, resourceType: TargetedLearningResourceType): boolean {
  return resourceType === "schedule" ? device.scheduleSoundEnabled !== false : device.messageSoundEnabled !== false;
}

function payloadForDevice(
  authorized: AuthorizedLearningTarget,
  device: PushDevice,
): TargetedLearningPushPayload {
  const isNote = authorized.resourceType === "note";
  const isAlert = authorized.resourceType === "alert";
  const isUnlock = authorized.resourceType === "unlock";
  const soundEnabled = tokenPreferenceSound(device, authorized.resourceType);
  return {
    to: device.token,
    title: isNote ? `You got a note from ${authorized.senderName}` : isAlert ? `Alert from ${authorized.senderName}` : isUnlock ? "Game unlock approved" : authorized.senderName,
    body: isNote ? "New note" : isAlert ? "New tutor alert" : isUnlock ? "Your tutor approved a game unlock" : "Schedule updated",
    sound: soundEnabled ? (isNote || isUnlock ? "message.mp3" : "alert.mp3") : false,
    channelId: soundEnabled ? "tutor-notices" : "tutor-notices-silent",
    priority: "high",
    data: {
      recipientUid: authorized.recipient.uid,
      senderUniqueId: authorized.senderUniqueId,
      route: isNote || isAlert ? "/tutor-notes" : isUnlock ? "/game" : "/schedule",
      kind: isNote ? "tutor-note" : isUnlock ? "game-unlock-approved" : isAlert ? "tutor-alert" : "schedule-update",
      ...(authorized.resourceType === "note" || authorized.resourceType === "alert" ? { noticeId: authorized.resourceId } : authorized.resourceType === "schedule" ? { eventId: authorized.resourceId } : { unlockRequestId: authorized.resourceId }),
    },
  };
}

type LearningAudience = { uid: string; uniqueId: string };
type AuthorizedLearningTarget = {
  resourceType: TargetedLearningResourceType;
  resourceId: string;
  noticeKind?: "note" | "alert";
  senderName: string;
  senderUniqueId: string;
  recipient: LearningAudience;
};

async function relationshipBlocked(
  ownerUid: string,
  ownerUniqueId: string,
  recipientUid: string,
  recipientUniqueId: string,
  bearerToken: string,
  readFirestore: TargetedLearningFirestoreReader,
): Promise<boolean> {
  const paths = [
    `stutorBlocks/${ownerUid}__${recipientUniqueId}`,
    `stutorBlocks/${recipientUid}__${ownerUniqueId}`,
  ];
  for (const path of paths) if (await readFirestore(path, bearerToken)) return true;
  return false;
}

async function studentAudience(
  ownerUid: string,
  ownerUniqueId: string,
  studentUniqueId: unknown,
  studentUid: unknown,
  bearerToken: string,
  readFirestore: TargetedLearningFirestoreReader,
): Promise<LearningAudience> {
  const uniqueId = normalizedUniqueId(studentUniqueId);
  const uid = stringValue(studentUid);
  if (!uniqueId || !uid || uid === ownerUid) fail("audience_unavailable", "The selected student audience is not authoritative.", 403);
  const profile = await readFirestore(`stutorProfiles/${uniqueId}`, bearerToken);
  if (!profile || stringValue(profile.uid) !== uid || normalizedUniqueId(profile.uniqueId) !== uniqueId || profile.role !== "student") {
    fail("audience_unavailable", "The selected student audience is not authoritative.", 403);
  }
  if (await relationshipBlocked(ownerUid, ownerUniqueId, uid, uniqueId, bearerToken, readFirestore)) {
    fail("blocked_relationship", "The active learning relationship is blocked; push delivery was not attempted.", 403);
  }
  return { uid, uniqueId };
}

async function authorizeTarget(
  request: TargetedLearningPushRequest,
  identity: FirebaseIdentity,
  bearerToken: string,
  dependencies: TargetedLearningRelayDependencies,
): Promise<AuthorizedLearningTarget> {
  const ownerProfile = await dependencies.readFirestore(`stutorPrivateProfiles/${identity.uid}`, bearerToken);
  const ownerUniqueId = normalizedUniqueId(ownerProfile?.uniqueId);
  if (!ownerProfile || stringValue(ownerProfile.uid) !== identity.uid || ownerProfile.role !== "tutor" || !ownerUniqueId) {
    fail("profile_not_owned", "The authenticated account has no owned tutor profile; push delivery was not attempted.", 403);
  }
  const senderName = boundedText(ownerProfile.name, "Tutor", 120);

  if (request.resourceType === "unlock") {
    const unlock = await dependencies.readFirestore(`stutorGameUnlockRequests/${request.resourceId}`, bearerToken);
    if (!unlock || (stringValue(unlock.id) && stringValue(unlock.id) !== request.resourceId)) {
      fail("target_not_found", "The game-unlock request was not found.", 404);
    }
    if (unlock.status !== "approved" || stringValue(unlock.tutorUid) !== identity.uid || normalizedUniqueId(unlock.tutorUniqueId) !== ownerUniqueId) {
      fail("target_forbidden", "The approved game-unlock request is not owned by this tutor.", 403);
    }
    if (!["sudoku", "dots", "word", "puzzle"].includes(stringValue(unlock.targetGame) || "")) {
      fail("target_forbidden", "The game-unlock target is invalid.", 403);
    }
    const recipient = await studentAudience(identity.uid, ownerUniqueId, unlock.studentUniqueId, unlock.studentUid, bearerToken, dependencies.readFirestore);
    const connectionId = stringValue(unlock.connectionId);
    if (!connectionId || !/^[A-Za-z0-9_-]{1,240}$/.test(connectionId) || !isActiveConnectionFor(await dependencies.readFirestore(`stutorConnections/${connectionId}`, bearerToken), identity.uid, recipient.uid)) {
      fail("not_connected", "The tutor/student connection is not active; push delivery was not attempted.", 403);
    }
    return { resourceType: request.resourceType, resourceId: request.resourceId, senderName, senderUniqueId: ownerUniqueId, recipient };
  }

  if (request.resourceType === "note" || request.resourceType === "alert") {
    const notice = await dependencies.readFirestore(`stutorStudentNotices/${request.resourceId}`, bearerToken);
    if (!notice || (stringValue(notice.id) && stringValue(notice.id) !== request.resourceId)) fail("target_not_found", "The published tutor note was not found.", 404);
    if (notice.kind !== request.resourceType || stringValue(notice.tutorUid) !== identity.uid || normalizedUniqueId(notice.tutorUniqueId) !== ownerUniqueId) {
      fail("target_forbidden", "The notice is not an authorized tutor publication.", 403);
    }
    const recipient = await studentAudience(identity.uid, ownerUniqueId, notice.studentUniqueId, notice.studentUid, bearerToken, dependencies.readFirestore);
    const connectionId = stringValue(notice.connectionId);
    if (!connectionId || !/^[A-Za-z0-9_-]{1,240}$/.test(connectionId) || !isActiveConnectionFor(await dependencies.readFirestore(`stutorConnections/${connectionId}`, bearerToken), identity.uid, recipient.uid)) {
      fail("not_connected", "The tutor/student connection is not active; push delivery was not attempted.", 403);
    }
    return { resourceType: request.resourceType, resourceId: request.resourceId, noticeKind: request.resourceType, senderName, senderUniqueId: ownerUniqueId, recipient };
  }

  const event = await dependencies.readFirestore(`stutorCalendarEvents/${request.resourceId}`, bearerToken);
  if (!event || (stringValue(event.id) && stringValue(event.id) !== request.resourceId)) fail("target_not_found", "The shared schedule was not found.", 404);
  if (stringValue(event.ownerUid) !== identity.uid || normalizedUniqueId(event.ownerUniqueId) !== ownerUniqueId || event.scope !== "shared") {
    fail("target_forbidden", "The schedule is not an authorized shared tutor schedule.", 403);
  }
  const selectedUniqueId = normalizedUniqueId(event.sharedWithUniqueId);
  const audience = [...new Set(arrayValue(event.audienceUniqueIds).map(normalizedUniqueId).filter((value): value is string => Boolean(value)))];
  if (!selectedUniqueId || audience.length !== 2 || !audience.includes(ownerUniqueId) || !audience.includes(selectedUniqueId)) {
    fail("target_forbidden", "The schedule does not identify exactly one selected student audience.", 403);
  }
  const participantIds = participantUids(event);
  const recipientProfile = await dependencies.readFirestore(`stutorProfiles/${selectedUniqueId}`, bearerToken);
  const recipient = await studentAudience(identity.uid, ownerUniqueId, selectedUniqueId, recipientProfile?.uid, bearerToken, dependencies.readFirestore);
  if (audience.some((uniqueId) => uniqueId !== ownerUniqueId && uniqueId !== recipient.uniqueId) || participantIds.length !== 2 || !participantIds.includes(identity.uid) || !participantIds.includes(recipient.uid)) {
    fail("target_forbidden", "The schedule audience does not match the selected student.", 403);
  }
  if (!isActiveConnectionFor(await dependencies.findActiveConnection(identity.uid, recipient.uid, bearerToken), identity.uid, recipient.uid)) {
    fail("not_connected", "The tutor/student connection is not active; push delivery was not attempted.", 403);
  }
  return { resourceType: request.resourceType, resourceId: request.resourceId, senderName, senderUniqueId: ownerUniqueId, recipient };
}

function pruneState<T>(map: Map<string, T>, maxEntries: number): void {
  while (map.size > maxEntries) {
    const first = map.keys().next().value as string | undefined;
    if (!first) return;
    map.delete(first);
  }
}

export function createTargetedLearningPushRelay(dependencies: TargetedLearningRelayDependencies) {
  const now = dependencies.now || (() => Date.now());
  const completedDedupe = new Map<string, number>();
  const inFlight = new Map<string, Promise<TargetedLearningPushResult>>();
  const rateWindows = new Map<string, { startedAt: number; count: number }>();

  const cleanup = (timestamp: number): void => {
    for (const [key, expiresAt] of completedDedupe) if (expiresAt <= timestamp) completedDedupe.delete(key);
    for (const [key, window] of rateWindows) if (window.startedAt + TARGETED_LEARNING_PUSH_RATE_WINDOW_MS <= timestamp) rateWindows.delete(key);
    pruneState(completedDedupe, TARGETED_LEARNING_PUSH_MAX_STATE_ENTRIES);
    pruneState(rateWindows, TARGETED_LEARNING_PUSH_MAX_STATE_ENTRIES);
  };

  const relayAuthenticated = async (
    request: TargetedLearningPushRequest,
    bearerToken: string,
    identity: FirebaseIdentity,
  ): Promise<TargetedLearningPushResult> => {
    const timestamp = now();
    cleanup(timestamp);
    const dedupeKey = `${identity.uid}:${request.resourceType}:${request.resourceId}`;
    if (completedDedupe.has(dedupeKey)) return { ok: true, duplicate: true, dispatched: 0, skipped: 0 };
    const existing = inFlight.get(dedupeKey);
    if (existing) return existing;
    const currentWindow = rateWindows.get(identity.uid);
    if (currentWindow && currentWindow.startedAt + TARGETED_LEARNING_PUSH_RATE_WINDOW_MS > timestamp && currentWindow.count >= TARGETED_LEARNING_PUSH_RATE_LIMIT) {
      fail("rate_limited", "Targeted learning push rate limit exceeded; retry shortly.", 429, true);
    }
    if (!currentWindow || currentWindow.startedAt + TARGETED_LEARNING_PUSH_RATE_WINDOW_MS <= timestamp) rateWindows.set(identity.uid, { startedAt: timestamp, count: 1 });
    else currentWindow.count += 1;

    const operation = (async (): Promise<TargetedLearningPushResult> => {
      const authorized = await authorizeTarget(request, identity, bearerToken, dependencies);
      let dispatchResult: { sent: number; skipped: number; duplicate: boolean };
      if (dependencies.dispatchRegistry) {
        const category = authorized.resourceType === "note" || authorized.resourceType === "alert" ? "tutor_notice"
          : authorized.resourceType === "schedule" ? "schedule" : "unlock";
        const payload = payloadForDevice(authorized, { token: "", updatedAt: timestamp });
        dispatchResult = await dependencies.dispatchRegistry([{
          eventId: `learning:${authorized.resourceType}:${authorized.resourceId}:${authorized.recipient.uid}`,
          category,
          recipientUid: authorized.recipient.uid,
          senderUniqueId: authorized.senderUniqueId,
          muteKey: authorized.senderUniqueId,
          payload: {
            title: payload.title,
            body: payload.body,
            sound: payload.sound,
            channelId: payload.channelId,
            priority: payload.priority,
            data: payload.data,
          },
        }]);
      } else {
        const tokenDocument = await dependencies.readFirestore(`stutorPushTokens/${authorized.recipient.uid}`, bearerToken);
        const devices = deviceEntries(tokenDocument, timestamp).filter((device) => recipientEligible(device, authorized.senderUniqueId, authorized.resourceType, timestamp));
        if (!devices.length) {
          completedDedupe.set(dedupeKey, timestamp + TARGETED_LEARNING_PUSH_DEDUPE_TTL_MS);
          return { ok: true, duplicate: false, dispatched: 0, skipped: 1 };
        }
        const payloads = [...new Map(devices.map((device) => [device.token, payloadForDevice(authorized, device)])).values()];
        const sent = await dependencies.dispatchExpo(payloads);
        dispatchResult = { ...sent, skipped: 0, duplicate: false };
      }
      completedDedupe.set(dedupeKey, timestamp + TARGETED_LEARNING_PUSH_DEDUPE_TTL_MS);
      pruneState(completedDedupe, TARGETED_LEARNING_PUSH_MAX_STATE_ENTRIES);
      return { ok: true, duplicate: dispatchResult.duplicate, dispatched: dispatchResult.sent, skipped: dispatchResult.skipped || (dispatchResult.sent ? 0 : 1) };
    })();
    inFlight.set(dedupeKey, operation);
    try {
      return await operation;
    } finally {
      inFlight.delete(dedupeKey);
    }
  };

  const handle = async (input: TargetedLearningRouteInput): Promise<TargetedLearningPushResult> => {
    const bearerToken = authorizationToken(input.authorization);
    let identity: FirebaseIdentity;
    try {
      identity = await dependencies.authenticate(bearerToken);
    } catch (error) {
      if (error instanceof TargetedLearningPushRelayError && error.status === 401) throw error;
      fail("unauthorized", "The Firebase bearer token is invalid or expired.", 401);
    }
    return relayAuthenticated(parseRequest(input.body), bearerToken, identity);
  };

  return { handle, relayAuthenticated };
}

export function defaultTargetedLearningPushDependencies(): TargetedLearningRelayDependencies {
  return {
    authenticate: verifyFirebaseBearerToken,
    readFirestore: readFirestoreDocument,
    findActiveConnection: async (ownerUid, studentUid, bearerToken) => {
      const candidates = await queryFirestoreArrayContains("stutorConnections", "participantUids", ownerUid, bearerToken);
      return candidates.find((candidate) => isActiveConnectionFor(candidate, ownerUid, studentUid)) || null;
    },
    dispatchExpo: dispatchExpoPush,
    dispatchRegistry: dispatchPrivatePushEvents,
  };
}

export function registerTargetedLearningPushRoutes(
  app: Express,
  dependencies: TargetedLearningRelayDependencies = defaultTargetedLearningPushDependencies(),
): void {
  const relay = createTargetedLearningPushRelay(dependencies);
  app.post("/api/notifications/targeted-learning-push", async (req: Request, res: Response) => {
    try {
      res.status(200).json(await relay.handle({ authorization: req.headers.authorization, body: req.body }));
    } catch (error) {
      const relayError = error instanceof TargetedLearningPushRelayError
        ? error
        : new TargetedLearningPushRelayError("relay_failed", "Targeted learning push failed without dispatch confirmation.", 500, true);
      res.status(relayError.status).json({ error: relayError.code, message: relayError.message });
    }
  });
}

export async function handleTargetedLearningPushRequest(
  input: TargetedLearningRouteInput,
  dependencies: TargetedLearningRelayDependencies,
): Promise<TargetedLearningPushResult> {
  return createTargetedLearningPushRelay(dependencies).handle(input);
}
