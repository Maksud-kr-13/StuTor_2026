import type { Express, Request, Response } from "express";
import { dispatchPrivatePushEvents, type PrivatePushEvent } from "./push-registry";

import {
  dispatchExpoPush,
  readFirestoreDocument,
  verifyFirebaseBearerToken,
  type ExpoPushPayload,
  type FirebaseIdentity,
  type JsonObject,
} from "./message-push";

const TOKEN_MAX_AGE_MS = 60 * 24 * 60 * 60_000;
const DEDUPE_TTL_MS = 10 * 60_000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 30;

export type ConnectionPushRequest = {
  requestId: string;
  kind: "request" | "decision";
  approved?: boolean;
};

export type ConnectionPushDependencies = {
  authenticate: (bearerToken: string) => Promise<FirebaseIdentity>;
  readFirestore: (documentPath: string, bearerToken: string) => Promise<JsonObject | null>;
  dispatchExpo: (payloads: ExpoPushPayload[], expoAccessToken?: string) => Promise<{ sent: number }>;
  dispatchRegistry?: (events: PrivatePushEvent[]) => Promise<{ sent: number; skipped: number; duplicate: boolean }>;
  now?: () => number;
};

export class ConnectionPushRelayError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, status = 400, retryable = false) {
    super(message);
    this.name = "ConnectionPushRelayError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

function fail(code: string, message: string, status = 400, retryable = false): never {
  throw new ConnectionPushRelayError(code, message, status, retryable);
}

function asObject(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function normalizedUniqueId(value: unknown): string | undefined {
  const text = stringValue(value);
  return text ? text.toUpperCase() : undefined;
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function authorizationToken(header: string | undefined): string {
  if (typeof header !== "string" || !/^Bearer\s+\S+$/.test(header)) fail("unauthorized", "A Firebase bearer token is required.", 401);
  return header.replace(/^Bearer\s+/, "").trim();
}

function parseRequest(value: unknown): ConnectionPushRequest {
  const body = asObject(value);
  if (!body) fail("invalid_request", "The connection push body must be an object.");
  const keys = Object.keys(body).sort().join(",");
  const kind = body.kind;
  if (kind === "request" && keys !== "kind,requestId") fail("invalid_request", "Only an opaque request ID and request kind are accepted.");
  if (kind === "decision" && keys !== "approved,kind,requestId") fail("invalid_request", "A decision requires only an opaque request ID, kind, and approval state.");
  const requestId = stringValue(body.requestId);
  if (!requestId || !/^[A-Za-z0-9_-]{1,240}$/.test(requestId) || (kind !== "request" && kind !== "decision")) fail("invalid_request", "The connection request ID or kind is invalid.");
  if (kind === "decision" && typeof body.approved !== "boolean") fail("invalid_request", "The connection decision is invalid.");
  return { requestId, kind, ...(kind === "decision" ? { approved: body.approved as boolean } : {}) };
}

function isExpoPushToken(value: unknown): value is string {
  return typeof value === "string" && /^ExponentPushToken\[[^\]\r\n]{1,220}\]$/.test(value) && value.length <= 256;
}

type Device = JsonObject & { token: string; updatedAt: number };

function devicesFromDocument(document: JsonObject | null, now: number): Device[] {
  if (!document) return [];
  const values: Device[] = [];
  const tokens = asObject(document.tokens);
  if (tokens) {
    for (const item of Object.values(tokens)) {
      const device = asObject(item);
      if (device && isExpoPushToken(device.token) && finiteNumber(device.updatedAt) !== undefined && (device.updatedAt as number) >= now - TOKEN_MAX_AGE_MS) {
        values.push({ ...device, token: device.token, updatedAt: device.updatedAt as number });
      }
    }
  }
  if (isExpoPushToken(document.token) && finiteNumber(document.updatedAt) !== undefined && (document.updatedAt as number) >= now - TOKEN_MAX_AGE_MS) {
    values.push({ ...document, token: document.token, updatedAt: document.updatedAt as number });
  }
  return [...new Map(values.map((item) => [item.token, item])).values()];
}

function isValidClock(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function minutes(value: string): number {
  const [hours, mins] = value.split(":").map(Number);
  return hours * 60 + mins;
}

function localMinute(device: JsonObject, now: number): number {
  const offset = finiteNumber(device.timezoneOffsetMinutes);
  if (offset !== undefined && offset >= -840 && offset <= 840) {
    const local = new Date(now - offset * 60_000);
    return local.getUTCHours() * 60 + local.getUTCMinutes();
  }
  const zone = stringValue(device.timeZone);
  if (zone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
      const hour = Number(parts.find((part) => part.type === "hour")?.value);
      const minute = Number(parts.find((part) => part.type === "minute")?.value);
      if (Number.isFinite(hour) && Number.isFinite(minute)) return hour * 60 + minute;
    } catch {
      // Fall through to the server clock for malformed optional time zones.
    }
  }
  const date = new Date(now);
  return date.getHours() * 60 + date.getMinutes();
}

function withinQuietHours(device: JsonObject, now: number): boolean {
  if (device.quietHoursEnabled !== true || !isValidClock(device.quietHoursStart) || !isValidClock(device.quietHoursEnd)) return false;
  const start = minutes(device.quietHoursStart);
  const end = minutes(device.quietHoursEnd);
  if (start === end) return false;
  const current = localMinute(device, now);
  return start < end ? current >= start && current < end : current >= start || current < end;
}

function profileUniqueId(profile: JsonObject | null): string | undefined {
  return normalizedUniqueId(profile?.uniqueId);
}

async function isBlocked(
  senderUid: string,
  senderUniqueId: string,
  recipientUid: string,
  recipientUniqueId: string,
  bearerToken: string,
  readFirestore: ConnectionPushDependencies["readFirestore"],
): Promise<boolean> {
  const paths = [
    `stutorBlocks/${senderUid}__${recipientUniqueId}`,
    `stutorBlocks/${recipientUid}__${senderUniqueId}`,
  ];
  for (const path of paths) if (await readFirestore(path, bearerToken)) return true;
  return false;
}

function recipientUniqueId(requestDocument: JsonObject, kind: ConnectionPushRequest["kind"]): string | undefined {
  const target = kind === "request" ? asObject(requestDocument.to) : asObject(requestDocument.from);
  return normalizedUniqueId(target?.uniqueId);
}

function recipientUid(requestDocument: JsonObject, kind: ConnectionPushRequest["kind"]): string | undefined {
  return stringValue(kind === "request" ? requestDocument.toUid : requestDocument.fromUid);
}

function senderUid(requestDocument: JsonObject, kind: ConnectionPushRequest["kind"]): string | undefined {
  return stringValue(kind === "request" ? requestDocument.fromUid : requestDocument.toUid);
}

function payloadForDevice(
  device: Device,
  senderName: string,
  senderUniqueId: string,
  recipientUidValue: string,
  kind: ConnectionPushRequest["kind"],
  approved?: boolean,
): ExpoPushPayload {
  const isRequest = kind === "request";
  const sound = device.connectionRequestSoundEnabled !== false;
  return {
    to: device.token,
    title: isRequest ? "New connection request" : approved ? "Connection request accepted" : "Connection request declined",
    body: isRequest ? `${senderName} wants to connect with you` : approved ? `${senderName} accepted your connection request` : `${senderName} declined your connection request`,
    sound: sound ? "alert.mp3" : false,
    channelId: sound ? "connection-requests" : "connection-requests-silent",
    priority: "high",
    data: {
      recipientUid: recipientUidValue,
      senderUniqueId,
      route: isRequest ? "/discover" : "/messages",
      kind: isRequest ? "connection-request" : approved ? "connection-approved" : "connection-declined",
    },
  };
}

export function createConnectionPushRelay(dependencies: ConnectionPushDependencies) {
  const now = dependencies.now || (() => Date.now());
  const completed = new Map<string, number>();
  const inFlight = new Map<string, Promise<{ ok: true; duplicate: boolean; dispatched: number; skipped: number }>>();
  const rateWindows = new Map<string, { startedAt: number; count: number }>();

  const handle = async (input: { authorization?: string; body: unknown }) => {
    const bearerToken = authorizationToken(input.authorization);
    const identity = await dependencies.authenticate(bearerToken);
    const request = parseRequest(input.body);
    const timestamp = now();
    for (const [key, expiresAt] of completed) if (expiresAt <= timestamp) completed.delete(key);
    for (const [uid, window] of rateWindows) if (window.startedAt + RATE_WINDOW_MS <= timestamp) rateWindows.delete(uid);
    const dedupeKey = `${identity.uid}:${request.kind}:${request.requestId}:${request.approved ?? ""}`;
    if (completed.has(dedupeKey)) return { ok: true as const, duplicate: true, dispatched: 0, skipped: 0 };
    const existing = inFlight.get(dedupeKey);
    if (existing) return existing;
    const window = rateWindows.get(identity.uid);
    if (window && window.startedAt + RATE_WINDOW_MS > timestamp && window.count >= RATE_LIMIT) fail("rate_limited", "Connection push rate limit exceeded; retry shortly.", 429, true);
    if (!window || window.startedAt + RATE_WINDOW_MS <= timestamp) rateWindows.set(identity.uid, { startedAt: timestamp, count: 1 });
    else window.count += 1;

    const operation = (async () => {
      const requestDocument = await dependencies.readFirestore(`stutorConnectionRequests/${request.requestId}`, bearerToken);
      if (!requestDocument) fail("request_not_found", "The connection request was not found.", 404);
      const expectedSenderUid = senderUid(requestDocument, request.kind);
      const targetUid = recipientUid(requestDocument, request.kind);
      const targetUniqueId = recipientUniqueId(requestDocument, request.kind);
      if (!expectedSenderUid || expectedSenderUid !== identity.uid || !targetUid || !targetUniqueId) fail("request_forbidden", "This account is not the authoritative sender for the connection notification.", 403);
      if (request.kind === "request" && requestDocument.status !== "pending") fail("request_stale", "Only a pending connection request can trigger a request notification.", 409);
      if (request.kind === "decision" && requestDocument.status !== (request.approved ? "approved" : "declined")) fail("request_stale", "The connection decision is no longer current.", 409);

      const senderProfile = await dependencies.readFirestore(`stutorPrivateProfiles/${identity.uid}`, bearerToken);
      const senderUniqueId = profileUniqueId(senderProfile);
      if (!senderProfile || stringValue(senderProfile.uid) !== identity.uid || !senderUniqueId) fail("profile_not_ready", "The sender profile is not ready for notification delivery.", 503);
      const targetProfile = await dependencies.readFirestore(`stutorProfiles/${targetUniqueId}`, bearerToken);
      if (!targetProfile || stringValue(targetProfile.uid) !== targetUid || profileUniqueId(targetProfile) !== targetUniqueId) fail("audience_unavailable", "The notification recipient could not be authoritatively resolved.", 503);
      if (await isBlocked(identity.uid, senderUniqueId, targetUid, targetUniqueId, bearerToken, dependencies.readFirestore)) return { ok: true as const, duplicate: false, dispatched: 0, skipped: 1 };

      let dispatched = 0;
      let skipped = 0;
      let registryDuplicate = false;
      if (dependencies.dispatchRegistry) {
        const data = {
          recipientUid: targetUid,
          senderUniqueId,
          route: request.kind === "request" ? "/discover" : "/messages",
          kind: request.kind === "request" ? "connection-request" : request.approved ? "connection-approved" : "connection-declined",
        };
        const isRequest = request.kind === "request";
        const title = isRequest ? "New connection request" : request.approved ? "Connection request accepted" : "Connection request declined";
        const name = stringValue(senderProfile.name) || "StuTor user";
        const body = isRequest ? `${name} wants to connect with you` : request.approved ? `${name} accepted your connection request` : `${name} declined your connection request`;
        const result = await dependencies.dispatchRegistry([{
          eventId: `connection:${request.requestId}:${request.kind}:${request.approved ?? ""}:${targetUid}`,
          category: "connection",
          recipientUid: targetUid,
          senderUniqueId,
          payload: { title, body, sound: "alert.mp3", channelId: "connection-requests", priority: "high", data },
        }]);
        dispatched = result.sent;
        skipped = result.skipped;
        registryDuplicate = result.duplicate;
      } else {
        const tokenDocument = await dependencies.readFirestore(`stutorPushTokens/${targetUid}`, bearerToken);
        const devices = devicesFromDocument(tokenDocument, timestamp).filter((device) => device.connectionRequestNotificationsEnabled !== false && !withinQuietHours(device, timestamp));
        const payloads = devices.map((device) => payloadForDevice(device, stringValue(senderProfile.name) || "StuTor user", senderUniqueId, targetUid, request.kind, request.approved));
        dispatched = payloads.length ? (await dependencies.dispatchExpo(payloads)).sent : 0;
        skipped = payloads.length ? 0 : 1;
      }
      completed.set(dedupeKey, timestamp + DEDUPE_TTL_MS);
      return { ok: true as const, duplicate: registryDuplicate, dispatched, skipped: skipped || (dispatched ? 0 : 1) };
    })();
    inFlight.set(dedupeKey, operation);
    try { return await operation; }
    finally { inFlight.delete(dedupeKey); }
  };

  return { handle };
}

export function defaultConnectionPushDependencies(): ConnectionPushDependencies {
  return {
    authenticate: verifyFirebaseBearerToken,
    readFirestore: readFirestoreDocument,
    dispatchExpo: dispatchExpoPush,
    dispatchRegistry: dispatchPrivatePushEvents,
  };
}

export function registerConnectionPushRoutes(app: Express, dependencies: ConnectionPushDependencies = defaultConnectionPushDependencies()): void {
  const relay = createConnectionPushRelay(dependencies);
  app.post("/api/notifications/connection-push", async (req: Request, res: Response) => {
    try {
      res.status(200).json(await relay.handle({ authorization: req.headers.authorization, body: req.body }));
    } catch (error) {
      const relayError = error instanceof ConnectionPushRelayError ? error : new ConnectionPushRelayError("relay_failed", "Connection push failed without dispatch confirmation.", 500, true);
      res.status(relayError.status).json({ error: relayError.code, message: relayError.message });
    }
  });
}
