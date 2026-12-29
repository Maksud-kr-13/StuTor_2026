import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { Express, Request, Response } from "express";
import { dispatchPrivatePushEvents, type PrivatePushEvent } from "./push-registry";

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID?.trim() || "stutor26-d6ae0";
const FIREBASE_JWK_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const DEFAULT_CHAT_WORKER_URL = "https://stutor-chat-worker.maksudkhan0164official.workers.dev";
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const MESSAGE_PUSH_ENABLE_ENV = "STUTOR_MESSAGE_PUSH_RELAY_ENABLED";

/** A message must be relayed soon after its committed chat write, not replayed from retained history. */
export const MESSAGE_PUSH_MAX_AGE_MS = 10 * 60_000;
export const MESSAGE_PUSH_CLOCK_SKEW_MS = 2 * 60_000;
export const MESSAGE_PUSH_TOKEN_MAX_AGE_MS = 60 * 24 * 60 * 60_000;
export const MESSAGE_PUSH_DEDUPE_TTL_MS = 10 * 60_000;
export const MESSAGE_PUSH_RATE_WINDOW_MS = 60_000;
export const MESSAGE_PUSH_RATE_LIMIT = 30;
export const MESSAGE_PUSH_MAX_STATE_ENTRIES = 2_000;

const remoteJwks = createRemoteJWKSet(new URL(FIREBASE_JWK_URL));

export type JsonObject = Record<string, unknown>;

export type MessagePushRequest = {
  conversationId: string;
  messageId: string;
  type: "direct" | "group";
  connectionId?: string;
};

export type FirebaseIdentity = {
  uid: string;
  claims?: JWTPayload;
};

export type MessagePushFirestoreReader = (
  documentPath: string,
  bearerToken: string,
) => Promise<JsonObject | null>;

export type MessagePushChatFetcher = (
  path: string,
  bearerToken: string,
) => Promise<unknown>;

export type ExpoPushPayload = {
  to: string;
  title: string;
  body: string;
  sound: "message.mp3" | "alert.mp3" | false;
  channelId: string;
  priority: "high";
  data: JsonObject;
};

export type ExpoPushDispatchResult = {
  sent: number;
};

export type MessagePushDispatcher = (
  payloads: ExpoPushPayload[],
  expoAccessToken?: string,
) => Promise<ExpoPushDispatchResult>;

export type MessagePushRelayDependencies = {
  authenticate: (bearerToken: string) => Promise<FirebaseIdentity>;
  readFirestore: MessagePushFirestoreReader;
  fetchChat: MessagePushChatFetcher;
  dispatchExpo: MessagePushDispatcher;
  dispatchRegistry?: (events: PrivatePushEvent[]) => Promise<{ sent: number; skipped: number; duplicate: boolean }>;
  now?: () => number;
};

export type MessagePushRouteInput = {
  authorization?: string;
  body: unknown;
};

export type MessagePushResult = {
  ok: true;
  duplicate: boolean;
  dispatched: number;
  skipped: number;
};

type CloudMessage = JsonObject & {
  id?: unknown;
  senderUid?: unknown;
  senderUniqueId?: unknown;
  createdAt?: unknown;
  sentAt?: unknown;
  unsent?: unknown;
  deletedFor?: unknown;
};

type GroupMember = JsonObject & {
  uid?: unknown;
  uniqueId?: unknown;
};

type AuthorizedAudience = {
  uid: string;
  uniqueId: string;
};

type AuthorizedMessage = {
  message: CloudMessage;
  audience: AuthorizedAudience[];
  title: string;
  senderUniqueId: string;
};

type PushDevice = JsonObject & {
  token: string;
  updatedAt: number;
};

export class MessagePushRelayError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, status = 400, retryable = false) {
    super(message);
    this.name = "MessagePushRelayError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

function fail(code: string, message: string, status = 400, retryable = false): never {
  throw new MessagePushRelayError(code, message, status, retryable);
}

function asObject(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function normalizedUniqueId(value: unknown): string | undefined {
  const string = stringValue(value);
  return string ? string.toUpperCase() : undefined;
}

function boundedText(value: unknown, fallback: string, maxLength: number): string {
  const text = stringValue(value) || fallback;
  return text.slice(0, maxLength);
}

function isExpoPushToken(value: unknown): value is string {
  return typeof value === "string"
    && /^ExponentPushToken\[[^\]\r\n]{1,220}\]$/.test(value)
    && value.length <= 256;
}

function isValidClock(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function decodeFirestoreValue(value: unknown): unknown {
  const record = asObject(value);
  if (!record) return undefined;
  if (Object.prototype.hasOwnProperty.call(record, "stringValue")) return record.stringValue;
  if (Object.prototype.hasOwnProperty.call(record, "integerValue")) return finiteNumber(record.integerValue);
  if (Object.prototype.hasOwnProperty.call(record, "doubleValue")) return finiteNumber(record.doubleValue);
  if (Object.prototype.hasOwnProperty.call(record, "booleanValue")) return record.booleanValue === true;
  if (Object.prototype.hasOwnProperty.call(record, "timestampValue")) return record.timestampValue;
  if (Object.prototype.hasOwnProperty.call(record, "nullValue")) return null;
  if (Object.prototype.hasOwnProperty.call(record, "referenceValue")) return record.referenceValue;
  if (Object.prototype.hasOwnProperty.call(record, "bytesValue")) return record.bytesValue;
  if (Object.prototype.hasOwnProperty.call(record, "mapValue")) {
    const map = asObject(record.mapValue);
    const fields = asObject(map?.fields) || {};
    return Object.fromEntries(Object.entries(fields).map(([key, item]) => [key, decodeFirestoreValue(item)]));
  }
  if (Object.prototype.hasOwnProperty.call(record, "arrayValue")) {
    const array = asObject(record.arrayValue);
    const values = Array.isArray(array?.values) ? array.values : [];
    return values.map(decodeFirestoreValue);
  }
  return undefined;
}

function decodeFirestoreFields(value: unknown): JsonObject {
  const fields = asObject(asObject(value)?.fields) || {};
  return Object.fromEntries(Object.entries(fields).map(([key, item]) => [key, decodeFirestoreValue(item)]));
}

function encodeDocumentPath(path: string): string {
  return path.split("/").map((segment) => encodeURIComponent(segment)).join("/");
}

function firebaseProjectId(): string {
  return process.env.FIREBASE_PROJECT_ID?.trim() || FIREBASE_PROJECT_ID;
}

export async function verifyFirebaseBearerToken(bearerToken: string): Promise<FirebaseIdentity> {
  if (!bearerToken || bearerToken.length > 8_192) fail("unauthorized", "A Firebase bearer token is required.", 401);
  try {
    const { payload } = await jwtVerify(bearerToken, remoteJwks, {
      issuer: `https://securetoken.google.com/${firebaseProjectId()}`,
      audience: firebaseProjectId(),
    });
    const uid = stringValue(payload.sub) || stringValue(payload.user_id);
    if (!uid || uid.length > 256) fail("unauthorized", "The Firebase bearer token has no valid account identity.", 401);
    return { uid, claims: payload };
  } catch (error) {
    if (error instanceof MessagePushRelayError) throw error;
    fail("unauthorized", "The Firebase bearer token is invalid or expired.", 401);
  }
}

export async function readFirestoreDocument(documentPath: string, bearerToken: string): Promise<JsonObject | null> {
  const projectId = firebaseProjectId();
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodeDocumentPath(documentPath)}`,
    { headers: { authorization: `Bearer ${bearerToken}` } },
  ).catch(() => null);
  if (!response) fail("firestore_unavailable", "The authorization data store is unavailable; push delivery was not attempted.", 503, true);
  if (response.status === 404) return null;
  if (response.status === 401 || response.status === 403) {
    fail("firestore_read_denied", "The signed-in account cannot read required authorization data; push delivery was not attempted.", 403);
  }
  if (!response.ok) fail("firestore_unavailable", "Required authorization data could not be read; push delivery was not attempted.", 503, true);
  const body = await response.json().catch(() => null);
  return decodeFirestoreFields(body);
}

/**
 * Read a bounded Firestore array-contains query using the caller's Firebase
 * bearer. This remains server-only: no token or private registry data crosses
 * the client boundary.
 */
export async function queryFirestoreArrayContains(
  collectionId: string,
  fieldPath: string,
  value: string,
  bearerToken: string,
): Promise<JsonObject[]> {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(collectionId) || !/^[A-Za-z0-9_.-]{1,120}$/.test(fieldPath) || !value || value.length > 256) {
    fail("invalid_firestore_query", "The authorization data query is invalid.", 400);
  }
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId())}/databases/(default)/documents:runQuery`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${bearerToken}`, "content-type": "application/json" },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: { fieldFilter: { field: { fieldPath }, op: "ARRAY_CONTAINS", value: { stringValue: value } } },
          limit: 100,
        },
      }),
    },
  ).catch(() => null);
  if (!response) fail("firestore_unavailable", "The authorization data store is unavailable; push delivery was not attempted.", 503, true);
  if (response.status === 401 || response.status === 403) fail("firestore_read_denied", "The signed-in account cannot read required authorization data; push delivery was not attempted.", 403);
  if (!response.ok) fail("firestore_unavailable", "Required authorization data could not be queried; push delivery was not attempted.", 503, true);
  const body = await response.json().catch(() => null);
  if (!Array.isArray(body)) return [];
  return body
    .map((entry) => asObject(asObject(entry)?.document))
    .filter((document): document is JsonObject => Boolean(document))
    .map((document) => decodeFirestoreFields(document));
}

function chatWorkerUrl(): string {
  const configured = process.env.EXPO_PUBLIC_CLOUDFLARE_CHAT_WORKER_URL?.trim()
    || process.env.EXPO_PUBLIC_STUTOR_CHAT_WORKER_URL?.trim()
    || DEFAULT_CHAT_WORKER_URL;
  return configured.replace(/\/$/, "");
}

async function fetchCloudflareChat(path: string, bearerToken: string): Promise<unknown> {
  const response = await fetch(`${chatWorkerUrl()}${path}`, {
    headers: { authorization: `Bearer ${bearerToken}`, accept: "application/json" },
  }).catch(() => null);
  if (!response) fail("chat_unavailable", "The authoritative chat backend is unavailable; push delivery was not attempted.", 503, true);
  if (response.status === 401 || response.status === 403) {
    fail("chat_forbidden", "The signed-in account is not authorized for this chat; push delivery was not attempted.", 403);
  }
  if (response.status === 404) fail("message_not_found", "The committed message was not found in the authoritative chat backend.", 404);
  if (!response.ok) fail("chat_unavailable", "The authoritative chat backend rejected the read; push delivery was not attempted.", 503, true);
  return response.json().catch(() => null);
}

function expoAccessToken(): string | undefined {
  // Optional only: never log, return, request, or copy this server-only value.
  return process.env.EXPO_ACCESS_TOKEN?.trim() || process.env.EXPO_PUSH_ACCESS_TOKEN?.trim() || undefined;
}

export async function dispatchExpoPush(payloads: ExpoPushPayload[], accessToken = expoAccessToken()): Promise<ExpoPushDispatchResult> {
  if (!payloads.length) return { sent: 0 };
  if (process.env[MESSAGE_PUSH_ENABLE_ENV] === "false") {
    fail("relay_disabled", "Trusted push delivery is disabled by the server administrator.", 503);
  }
  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify(payloads.length === 1 ? payloads[0] : payloads),
  }).catch(() => null);
  if (!response) fail("expo_unavailable", "The Expo push provider is unavailable; push delivery was not confirmed.", 502, true);
  const responseBody = await response.json().catch(() => null);
  if (!response.ok) fail("expo_provider_error", "The Expo push provider rejected the delivery request.", 502, true);
  const tickets = Array.isArray(asObject(responseBody)?.data)
    ? asObject(responseBody)?.data as unknown[]
    : responseBody && asObject(responseBody)?.status ? [responseBody] : [];
  const ticketErrors = tickets
    .map(asObject)
    .filter((ticket): ticket is JsonObject => Boolean(ticket) && ticket?.status !== "ok");
  if (!tickets.length) fail("expo_provider_error", "The Expo push provider returned no delivery tickets.", 502, true);
  if (ticketErrors.length) {
    const reasons = ticketErrors.map((ticket) => {
      const details = asObject(ticket.details);
      const reason = stringValue(details?.error) || stringValue(ticket.message);
      return reason || "provider ticket error";
    }).slice(0, 3).join(", ");
    fail("expo_ticket_error", `Expo push tickets were not accepted (${reasons}).`, 502, true);
  }
  return { sent: tickets.length || payloads.length };
}

function authorizationToken(header: string | undefined): string {
  if (typeof header !== "string" || !/^Bearer\s+\S+$/.test(header)) {
    fail("unauthorized", "A Firebase bearer token is required.", 401);
  }
  return header.replace(/^Bearer\s+/, "").trim();
}

function parseMessagePushRequest(value: unknown): MessagePushRequest {
  const body = asObject(value);
  if (!body) fail("invalid_request", "The message push body must be an object.", 400);
  const keys = Object.keys(body).sort();
  if (keys.join(",") !== "conversationId,messageId,type" && keys.join(",") !== "connectionId,conversationId,messageId,type") {
    fail("invalid_request", "Only opaque conversation, message, type and optional active connection IDs are accepted.", 400);
  }
  const conversationId = stringValue(body.conversationId);
  const messageId = stringValue(body.messageId);
  const type = body.type;
  if (!conversationId || conversationId.length > 240 || !messageId || messageId.length > 240 || (type !== "direct" && type !== "group")) {
    fail("invalid_request", "conversationId, messageId, and type are invalid.", 400);
  }
  const connectionId = body.connectionId === undefined ? undefined : stringValue(body.connectionId);
  if (body.connectionId !== undefined && (type !== "direct" || !connectionId || !/^[A-Za-z0-9_-]{1,240}$/.test(connectionId))) fail("invalid_request", "The active connection ID is invalid.", 400);
  return { conversationId, messageId, type, ...(connectionId ? { connectionId } : {}) };
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isActiveConnection(value: JsonObject | null): boolean {
  if (!value) return false;
  const status = stringValue(value.status);
  return status === "active";
}

function participantUids(value: JsonObject | null): string[] {
  return [...new Set(arrayValue(value?.participantUids).map(stringValue).filter((uid): uid is string => Boolean(uid)))];
}

function parseCreatedAt(message: CloudMessage): number | undefined {
  const createdAt = finiteNumber(message.createdAt);
  if (createdAt !== undefined) return createdAt;
  const sentAt = stringValue(message.sentAt);
  if (!sentAt) return undefined;
  const parsed = Date.parse(sentAt);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function ensureFreshMessage(message: CloudMessage, messageId: string, now: number): void {
  if (stringValue(message.id) !== messageId) fail("message_not_found", "The committed message was not found in the authoritative chat backend.", 404);
  if (message.unsent === true) fail("message_deleted", "The committed message is deleted and cannot trigger a push.", 410);
  const createdAt = parseCreatedAt(message);
  if (createdAt === undefined || createdAt < now - MESSAGE_PUSH_MAX_AGE_MS || createdAt > now + MESSAGE_PUSH_CLOCK_SKEW_MS) {
    fail("message_stale", "The committed message is outside the trusted push freshness window.", 409);
  }
}

function deletedForUid(message: CloudMessage, uid: string): boolean {
  const deletedFor = asObject(message.deletedFor);
  return Boolean(deletedFor && Object.prototype.hasOwnProperty.call(deletedFor, uid));
}

function groupMembers(value: unknown): GroupMember[] {
  return arrayValue(value).map(asObject).filter((member): member is GroupMember => Boolean(member));
}

function findMessage(response: unknown, messageId: string): CloudMessage {
  const body = asObject(response);
  const messages = arrayValue(body?.messages).map(asObject).filter((message): message is CloudMessage => Boolean(message));
  const message = messages.find((candidate) => stringValue(candidate.id) === messageId);
  if (!message) fail("message_not_found", "The committed message was not found in the authoritative chat backend.", 404);
  return message;
}

function directAudienceFromConnection(
  connection: JsonObject | null,
  chatResponse: unknown,
  identity: FirebaseIdentity,
  senderUniqueId: string,
  conversationId: string,
): AuthorizedAudience {
  if (!isActiveConnection(connection)) fail("not_connected", "The direct connection is not active; push delivery was not attempted.", 403);
  const connectionUids = participantUids(connection);
  if (connectionUids.length !== 2 || !connectionUids.includes(identity.uid)) fail("not_connected", "The signed-in account is not an active member of this conversation.", 403);
  const response = asObject(chatResponse);
  const rootHasParticipants = Boolean(response && (
    Object.prototype.hasOwnProperty.call(response, "participant_a")
    || Object.prototype.hasOwnProperty.call(response, "participant_b")
    || Object.prototype.hasOwnProperty.call(response, "participantA")
    || Object.prototype.hasOwnProperty.call(response, "participantB")
  ));
  const authoritativeConversation = asObject(response?.conversation) || asObject(response?.conversationInfo) || (rootHasParticipants ? response : null);
  const responseUids = authoritativeConversation
    ? [
      stringValue(authoritativeConversation.participant_a) || stringValue(authoritativeConversation.participantA) || stringValue(authoritativeConversation.participantAUid),
      stringValue(authoritativeConversation.participant_b) || stringValue(authoritativeConversation.participantB) || stringValue(authoritativeConversation.participantBUid),
    ].filter((uid): uid is string => Boolean(uid))
    : [];
  const uids = responseUids.length === 2 ? [...new Set(responseUids)] : connectionUids;
  if (uids.length !== 2 || !uids.includes(identity.uid) || uids.some((uid) => !connectionUids.includes(uid))) {
    fail("audience_unavailable", "The authoritative chat and active connection audiences do not match.", 503);
  }
  const recipientUid = uids.find((uid) => uid !== identity.uid);
  if (!recipientUid) fail("audience_unavailable", "The direct conversation has no authoritative recipient.", 503);
  const parts = conversationId.split("__").map((part) => part.trim()).filter(Boolean);
  const recipientUniqueId = parts.find((part) => part.toUpperCase() !== senderUniqueId.toUpperCase());
  if (!recipientUniqueId || parts.length !== 2 || !parts.some((part) => part.toUpperCase() === senderUniqueId.toUpperCase())) {
    fail("audience_unavailable", "The direct conversation has no authoritative recipient identity.", 503);
  }
  return { uid: recipientUid, uniqueId: recipientUniqueId.toUpperCase() };
}

function sameIdentity(message: CloudMessage, identity: FirebaseIdentity, senderUniqueId: string): void {
  if (stringValue(message.senderUid) !== identity.uid || normalizedUniqueId(message.senderUniqueId) !== senderUniqueId) {
    fail("sender_mismatch", "The committed message is not authored by the authenticated Firebase account.", 403);
  }
}

async function authorizeMessage(
  request: MessagePushRequest,
  identity: FirebaseIdentity,
  bearerToken: string,
  dependencies: MessagePushRelayDependencies,
  now: number,
): Promise<AuthorizedMessage> {
  const ownerProfile = await dependencies.readFirestore(`stutorPrivateProfiles/${identity.uid}`, bearerToken);
  if (!ownerProfile || stringValue(ownerProfile.uid) !== identity.uid) {
    fail("profile_not_owned", "The authenticated account has no owned StuTor private profile; push delivery was not attempted.", 403);
  }
  const senderUniqueId = normalizedUniqueId(ownerProfile.uniqueId);
  if (!senderUniqueId) fail("profile_not_ready", "The owned StuTor profile has no unique ID; push delivery was not attempted.", 503);
  const chatResponse = request.type === "direct"
    ? await dependencies.fetchChat(`/v1/chat/${encodeURIComponent(request.conversationId)}?limit=100`, bearerToken)
    : await dependencies.fetchChat("/v1/groups", bearerToken);

  if (request.type === "direct") {
    const message = findMessage(chatResponse, request.messageId);
    sameIdentity(message, identity, senderUniqueId);
    ensureFreshMessage(message, request.messageId, now);
    const connection = await dependencies.readFirestore(`stutorConnections/${request.connectionId || request.conversationId}`, bearerToken);
    const recipient = directAudienceFromConnection(connection, chatResponse, identity, senderUniqueId, request.conversationId);
    const recipientProfile = await dependencies.readFirestore(`stutorProfiles/${recipient.uniqueId}`, bearerToken);
    if (!recipientProfile || stringValue(recipientProfile.uid) !== recipient.uid || normalizedUniqueId(recipientProfile.uniqueId) !== recipient.uniqueId) {
      fail("audience_unavailable", "The direct conversation recipient could not be authoritatively resolved.", 503);
    }
    return { message, audience: [recipient], title: boundedText(ownerProfile.name, "StuTor user", 80), senderUniqueId };
  }

  const groups = arrayValue(asObject(chatResponse)?.groups).map(asObject).filter((group): group is JsonObject => Boolean(group));
  const group = groups.find((candidate) => stringValue(candidate.id) === request.conversationId);
  if (!group) fail("group_forbidden", "The signed-in account is not an authorized member of this group.", 403);
  const members = groupMembers(group.members);
  const ownMember = members.find((member) => stringValue(member.uid) === identity.uid);
  if (!ownMember || normalizedUniqueId(ownMember.uniqueId) !== senderUniqueId) {
    fail("group_forbidden", "The authenticated sender is not an authoritative member of this group.", 403);
  }
  const messageResponse = await dependencies.fetchChat(
    `/v1/groups/${encodeURIComponent(request.conversationId)}/messages?ids=${encodeURIComponent(request.messageId)}`,
    bearerToken,
  );
  const message = findMessage(messageResponse, request.messageId);
  sameIdentity(message, identity, senderUniqueId);
  ensureFreshMessage(message, request.messageId, now);
  const audience = members
    .map((member) => ({ uid: stringValue(member.uid), uniqueId: normalizedUniqueId(member.uniqueId) }))
    .filter((member): member is { uid: string; uniqueId: string } => Boolean(member.uid && member.uniqueId && member.uid !== identity.uid));
  if (!audience.length) return { message, audience: [], title: boundedText(group.name, "Study group", 80), senderUniqueId };
  return { message, audience, title: boundedText(group.name, "Study group", 80), senderUniqueId };
}

function firestoreDocumentExists(value: JsonObject | null): boolean {
  return value !== null;
}

async function isBlockedRelationship(
  senderUid: string,
  senderUniqueId: string,
  recipient: AuthorizedAudience,
  bearerToken: string,
  dependencies: MessagePushRelayDependencies,
): Promise<boolean> {
  const senderBlock = await dependencies.readFirestore(`stutorBlocks/${senderUid}__${recipient.uniqueId}`, bearerToken);
  if (firestoreDocumentExists(senderBlock)) return true;
  const recipientBlock = await dependencies.readFirestore(`stutorBlocks/${recipient.uid}__${senderUniqueId}`, bearerToken);
  return firestoreDocumentExists(recipientBlock);
}

function deviceEntries(tokenDocument: JsonObject | null, now: number): PushDevice[] {
  if (!tokenDocument) return [];
  const devices: PushDevice[] = [];
  const savedTokens = asObject(tokenDocument.tokens);
  if (savedTokens) {
    for (const value of Object.values(savedTokens)) {
      const device = asObject(value);
      const token = device && isExpoPushToken(device.token) ? device.token : undefined;
      const updatedAt = finiteNumber(device?.updatedAt);
      if (token && updatedAt !== undefined && updatedAt >= now - MESSAGE_PUSH_TOKEN_MAX_AGE_MS) devices.push({ ...device, token, updatedAt });
    }
  }
  const legacyToken = isExpoPushToken(tokenDocument.token) ? tokenDocument.token : undefined;
  const legacyUpdatedAt = finiteNumber(tokenDocument.updatedAt);
  if (legacyToken && legacyUpdatedAt !== undefined && legacyUpdatedAt >= now - MESSAGE_PUSH_TOKEN_MAX_AGE_MS) {
    devices.push({ ...tokenDocument, token: legacyToken, updatedAt: legacyUpdatedAt });
  }
  const byToken = new Map<string, PushDevice>();
  for (const device of devices) byToken.set(device.token, device);
  return [...byToken.values()];
}

function minutesFromClock(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function localMinuteOfDay(device: JsonObject, now: number): number {
  const timezoneOffsetMinutes = finiteNumber(device.timezoneOffsetMinutes);
  if (timezoneOffsetMinutes !== undefined && timezoneOffsetMinutes >= -840 && timezoneOffsetMinutes <= 840) {
    // JavaScript getTimezoneOffset is UTC minus local time. Convert the
    // instant to the recipient's local wall clock without using server TZ.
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

function hasThreadMute(device: JsonObject, threadId: string, type: "direct" | "group", senderUniqueId: string, recipientUniqueId: string, now: number): boolean {
  const globalUntil = finiteNumber(device.mutedUntil);
  if (globalUntil !== undefined && globalUntil > now) return true;
  const authoritativeMuteKey = type === "direct" ? senderUniqueId : threadId;
  for (const key of ["mutedThreads", "mutedConversationIds", "mutedGroupIds", "mutedThreadIds", "mutedUniqueIds"]) {
    const values = arrayValue(device[key]).map(stringValue).filter((value): value is string => Boolean(value));
    if (values.includes(authoritativeMuteKey) || values.includes(threadId) || values.includes(recipientUniqueId)) return true;
  }
  for (const key of ["mutedUntilByThread", "mutedContactsUntil", "mutedThreadsUntil", "mutes"]) {
    const values = asObject(device[key]);
    if (!values) continue;
    for (const candidate of [authoritativeMuteKey, threadId, recipientUniqueId]) {
      const mutedUntil = finiteNumber(values[candidate]);
      if (mutedUntil !== undefined && mutedUntil > now) return true;
    }
  }
  return false;
}

function foregroundThread(presence: JsonObject | null, now: number): string | undefined {
  if (!presence || presence.active !== true) return undefined;
  const expiresAt = finiteNumber(presence.expiresAt);
  const updatedAt = finiteNumber(presence.updatedAt);
  const effectiveExpiry = expiresAt ?? (updatedAt === undefined ? 0 : updatedAt + 120_000);
  if (effectiveExpiry <= now) return undefined;
  // The client explicitly writes null when leaving a thread. Never infer a
  // foreground thread from generic app presence or legacy fields.
  return stringValue(presence.foregroundThreadId);
}

function recipientEligible(
  device: PushDevice,
  recipient: AuthorizedAudience,
  threadId: string,
  type: "direct" | "group",
  senderUniqueId: string,
  presence: JsonObject | null,
  now: number,
): boolean {
  if (device.messageNotificationsEnabled === false) return false;
  if (withinQuietHours(device, now)) return false;
  if (hasThreadMute(device, threadId, type, senderUniqueId, recipient.uniqueId, now)) return false;
  // A general active presence never suppresses delivery. Only an explicitly
  // published exact foreground thread is safe to suppress.
  if (foregroundThread(presence, now) === threadId) return false;
  return true;
}

function payloadForRecipient(title: string, recipient: AuthorizedAudience, conversationId: string, type: "direct" | "group", messageId: string, token: string, soundEnabled: boolean): ExpoPushPayload {
  return {
    to: token,
    title,
    body: "New message",
    sound: soundEnabled ? "message.mp3" : false,
    channelId: soundEnabled ? "messages" : "messages-silent",
    priority: "high",
    data: { recipientUid: recipient.uid, conversationId, type, messageId },
  };
}

function pruneState<T>(map: Map<string, T>, maxEntries: number): void {
  while (map.size > maxEntries) {
    const first = map.keys().next().value as string | undefined;
    if (!first) return;
    map.delete(first);
  }
}

export function createMessagePushRelay(dependencies: MessagePushRelayDependencies) {
  const now = dependencies.now || (() => Date.now());
  const completedDedupe = new Map<string, number>();
  const inFlight = new Map<string, Promise<MessagePushResult>>();
  const rateWindows = new Map<string, { startedAt: number; count: number }>();

  const cleanup = (timestamp: number): void => {
    for (const [key, expiresAt] of completedDedupe) if (expiresAt <= timestamp) completedDedupe.delete(key);
    for (const [uid, window] of rateWindows) if (window.startedAt + MESSAGE_PUSH_RATE_WINDOW_MS <= timestamp) rateWindows.delete(uid);
    pruneState(completedDedupe, MESSAGE_PUSH_MAX_STATE_ENTRIES);
    pruneState(rateWindows, MESSAGE_PUSH_MAX_STATE_ENTRIES);
  };

  const relayAuthenticated = async (
    request: MessagePushRequest,
    bearerToken: string,
    identity: FirebaseIdentity,
  ): Promise<MessagePushResult> => {
    const timestamp = now();
    cleanup(timestamp);
    const dedupeKey = `${identity.uid}:${request.type}:${request.conversationId}:${request.messageId}`;
    if (completedDedupe.has(dedupeKey)) return { ok: true, duplicate: true, dispatched: 0, skipped: 0 };
    const existing = inFlight.get(dedupeKey);
    if (existing) return existing;
    const currentWindow = rateWindows.get(identity.uid);
    if (currentWindow && currentWindow.startedAt + MESSAGE_PUSH_RATE_WINDOW_MS > timestamp && currentWindow.count >= MESSAGE_PUSH_RATE_LIMIT) {
      fail("rate_limited", "Message push relay rate limit exceeded; retry shortly.", 429, true);
    }
    if (!currentWindow || currentWindow.startedAt + MESSAGE_PUSH_RATE_WINDOW_MS <= timestamp) {
      rateWindows.set(identity.uid, { startedAt: timestamp, count: 1 });
    } else {
      currentWindow.count += 1;
    }
    const operation = (async (): Promise<MessagePushResult> => {
      const authorized = await authorizeMessage(request, identity, bearerToken, dependencies, timestamp);
      const deletedFor = authorized.message.deletedFor;
      const payloads: ExpoPushPayload[] = [];
      const registryEvents: PrivatePushEvent[] = [];
      let skipped = 0;
      for (const recipient of authorized.audience) {
        if (recipient.uid === identity.uid || deletedForUid(authorized.message, recipient.uid)) {
          skipped += 1;
          continue;
        }
        if (await isBlockedRelationship(identity.uid, authorized.senderUniqueId, recipient, bearerToken, dependencies)) {
          skipped += 1;
          continue;
        }
        if (dependencies.dispatchRegistry) {
          const payload = payloadForRecipient(authorized.title, recipient, request.conversationId, request.type, request.messageId, "", true);
          const event: PrivatePushEvent = {
            eventId: `message:${request.type}:${request.conversationId}:${request.messageId}:${recipient.uid}`,
            category: "message",
            recipientUid: recipient.uid,
            senderUniqueId: authorized.senderUniqueId,
            threadId: request.conversationId,
            muteKey: request.type === "direct" ? authorized.senderUniqueId : request.conversationId,
            payload: { title: payload.title, body: payload.body, sound: payload.sound, channelId: payload.channelId, priority: payload.priority, data: payload.data },
          };
          registryEvents.push(event);
        } else {
          const presence = await dependencies.readFirestore(`stutorPresence/${recipient.uid}`, bearerToken);
          const tokenDocument = await dependencies.readFirestore(`stutorPushTokens/${recipient.uid}`, bearerToken);
          const devices = deviceEntries(tokenDocument, timestamp);
          const eligible = devices.filter((device) => recipientEligible(device, recipient, request.conversationId, request.type, authorized.senderUniqueId, presence, timestamp));
          if (!eligible.length) { skipped += 1; continue; }
          const tokens = new Set<string>();
          for (const device of eligible) {
            if (tokens.has(device.token)) continue;
            tokens.add(device.token);
            payloads.push(payloadForRecipient(authorized.title, recipient, request.conversationId, request.type, request.messageId, device.token, device.messageSoundEnabled !== false));
          }
        }
      }
      const registryResult = registryEvents.length && dependencies.dispatchRegistry
        ? await dependencies.dispatchRegistry(registryEvents)
        : undefined;
      const dispatchResult = registryResult || (payloads.length ? await dependencies.dispatchExpo(payloads, expoAccessToken()) : { sent: 0 });
      if (registryResult) skipped += registryResult.skipped;
      completedDedupe.set(dedupeKey, timestamp + MESSAGE_PUSH_DEDUPE_TTL_MS);
      pruneState(completedDedupe, MESSAGE_PUSH_MAX_STATE_ENTRIES);
      return { ok: true, duplicate: registryResult?.duplicate ?? false, dispatched: dispatchResult.sent, skipped };
    })();
    inFlight.set(dedupeKey, operation);
    try {
      return await operation;
    } finally {
      inFlight.delete(dedupeKey);
    }
  };

  const handle = async (input: MessagePushRouteInput): Promise<MessagePushResult> => {
    const bearerToken = authorizationToken(input.authorization);
    let identity: FirebaseIdentity;
    try {
      identity = await dependencies.authenticate(bearerToken);
    } catch (error) {
      if (error instanceof MessagePushRelayError && error.status === 401) throw error;
      fail("unauthorized", "The Firebase bearer token is invalid or expired.", 401);
    }
    const request = parseMessagePushRequest(input.body);
    return relayAuthenticated(request, bearerToken, identity);
  };

  return { handle, relayAuthenticated };
}

export function defaultMessagePushDependencies(): MessagePushRelayDependencies {
  return {
    authenticate: verifyFirebaseBearerToken,
    readFirestore: readFirestoreDocument,
    fetchChat: fetchCloudflareChat,
    dispatchExpo: dispatchExpoPush,
    dispatchRegistry: dispatchPrivatePushEvents,
  };
}

export function registerMessagePushRoutes(
  app: Express,
  dependencies: MessagePushRelayDependencies = defaultMessagePushDependencies(),
): void {
  const relay = createMessagePushRelay(dependencies);
  app.post("/api/notifications/message-push", async (req: Request, res: Response) => {
    try {
      const result = await relay.handle({ authorization: req.headers.authorization, body: req.body });
      res.status(200).json(result);
    } catch (error) {
      const relayError = error instanceof MessagePushRelayError
        ? error
        : new MessagePushRelayError("relay_failed", "Message push relay failed without dispatch confirmation.", 500, true);
      res.status(relayError.status).json({ error: relayError.code, message: relayError.message });
    }
  });
}

export async function handleMessagePushRequest(
  input: MessagePushRouteInput,
  dependencies: MessagePushRelayDependencies,
): Promise<MessagePushResult> {
  return createMessagePushRelay(dependencies).handle(input);
}

// The relay uses bounded in-memory idempotence and rate limits only. It does
// not claim dedupe across process restarts because no database write/schema is
// authorized for this source-only implementation.
