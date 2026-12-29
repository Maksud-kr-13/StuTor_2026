import { jwtVerify, createRemoteJWKSet, importPKCS8, SignJWT } from "jose";

export interface Env {
  R2_BUCKET: R2BucketLike;
  CHAT_DB?: D1DatabaseLike;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_STORAGE_BUCKET?: string;
  FIREBASE_WEB_API_KEY?: string;
  MAX_ATTACHMENT_BYTES?: string;
  UPLOAD_URL_TTL_SECONDS?: string;
  DOWNLOAD_URL_TTL_SECONDS?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
  R2_SIGNING_SECRET?: string;
}

interface R2BucketLike {
  put(key: string, value: ReadableStream | ArrayBuffer | ArrayBufferView | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string }; httpEtag?: string } | null>;
  delete(key: string): Promise<void>;
}

interface D1DatabaseLike {
  prepare(query: string): { bind(...values: unknown[]): { first<T = Record<string, unknown>>(): Promise<T | null> } };
}

const ALLOWED_TYPES = new Set(["application/pdf", "video/mp4", "video/webm", "video/quicktime"]);
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_PROFILE_MEDIA_BYTES = 8 * 1024 * 1024;
const jwks = (projectId: string) => createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));

function json(data: unknown, status = 200): Response {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
  };
  // A 204 response must not contain a body. Cloudflare Workers throws when
  // Response is constructed with JSON content and status 204, which turns the
  // browser's CORS preflight into a 500 and blocks every attachment upload.
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers });
}

async function readProfileMediaBody(request: Request): Promise<{ ok: true; body: Uint8Array } | { ok: false; status: 400 | 413 }> {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PROFILE_MEDIA_BYTES) return { ok: false, status: 413 };
  if (!request.body) return { ok: false, status: 400 };
  const reader = request.body.getReader();
  // One fixed-capacity buffer bounds Worker memory independently of untrusted
  // metadata or the request's claimed Content-Length.
  const buffer = new Uint8Array(MAX_PROFILE_MEDIA_BYTES);
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (value.byteLength > MAX_PROFILE_MEDIA_BYTES - total) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413 };
      }
      buffer.set(value, total);
      total += value.byteLength;
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return { ok: false, status: 400 };
  }
  if (total === 0) return { ok: false, status: 400 };
  return { ok: true, body: buffer.subarray(0, total) };
}

function maxAttachmentBytes(env: Env): number {
  const configured = Number(env.MAX_ATTACHMENT_BYTES);
  if (!Number.isSafeInteger(configured) || configured <= 0) return MAX_BYTES;
  return Math.min(configured, MAX_BYTES);
}

async function readAttachmentBody(request: Request, maxBytes: number): Promise<{ ok: true; body: Uint8Array } | { ok: false; status: 400 | 413 }> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declaredLength = Number(contentLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) return { ok: false, status: 400 };
    if (declaredLength > maxBytes) return { ok: false, status: 413 };
  }
  if (!request.body) return { ok: false, status: 400 };
  const reader = request.body.getReader();
  const buffer = new Uint8Array(maxBytes);
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (value.byteLength > maxBytes - total) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413 };
      }
      buffer.set(value, total);
      total += value.byteLength;
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return { ok: false, status: 400 };
  }
  if (total === 0) return { ok: false, status: 400 };
  return { ok: true, body: buffer.subarray(0, total) };
}

function conversationIdFromParticipants(a: string, b: string): string { return [a, b].sort().join("__"); }
function validType(type: string): boolean { return type.startsWith("image/") || type.startsWith("audio/") || ALLOWED_TYPES.has(type); }
function safeName(name: string): string { return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "attachment"; }
function base64Url(bytes: ArrayBuffer): string { return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
async function signature(path: string, expiry: number, env: Env): Promise<string> {
  if (!env.R2_SIGNING_SECRET) throw new Error("R2 signing secret is not configured.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.R2_SIGNING_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64Url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${path}:${expiry}`)));
}
async function verifySignature(path: string, expiry: number, supplied: string, env: Env): Promise<boolean> { return expiry > Math.floor(Date.now() / 1000) && supplied === await signature(path, expiry, env); }
async function signedWorkerUrl(request: Request, route: string, path: string, env: Env): Promise<string> {
  const expiry = Math.floor(Date.now() / 1000) + Number(env.UPLOAD_URL_TTL_SECONDS || 900);
  const sig = await signature(path, expiry, env);
  return `${new URL(request.url).origin}${route}?path=${encodeURIComponent(path)}&exp=${expiry}&sig=${encodeURIComponent(sig)}`;
}

async function firebaseUid(request: Request, env: Env): Promise<string | null> {
  const value = request.headers.get("authorization") || "";
  const token = value.startsWith("Bearer ") ? value.slice(7) : "";
  if (!token) return null;
  // Match the deployed chat Worker: Firebase's Identity Toolkit endpoint is
  // reliable for browser-issued ID tokens and avoids production JWKS failures.
  if (env.FIREBASE_WEB_API_KEY) {
    try {
      const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken: token }),
      });
      if (response.ok) {
        const data = await response.json() as { users?: { localId?: string }[] };
        const localId = data.users?.[0]?.localId;
        if (localId) return localId;
      }
    } catch {
      // Fall through to the JWT verifier for environments without a working
      // Identity Toolkit request.
    }
  }
  try {
    const verified = await jwtVerify(token, jwks(env.FIREBASE_PROJECT_ID), { issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`, audience: env.FIREBASE_PROJECT_ID });
    return typeof verified.payload.user_id === "string" ? verified.payload.user_id : typeof verified.payload.sub === "string" ? verified.payload.sub : null;
  } catch { return null; }
}

/**
 * Participant authorization boundary. The production Worker should use this
 * function with a Firebase Admin/Firestore REST lookup. It intentionally does
 * not trust conversationId, messageId, or storagePath supplied by the client.
 */
async function firestoreAccessToken(env: Env): Promise<string | null> {
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) return null;
  try {
    const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON) as { client_email: string; private_key: string; token_uri?: string };
    const key = await importPKCS8(account.private_key, "RS256");
    const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/devstorage.read_write" })
      .setProtectedHeader({ alg: "RS256", typ: "JWT" }).setIssuer(account.client_email)
      .setSubject(account.client_email).setAudience(account.token_uri || "https://oauth2.googleapis.com/token")
      .setIssuedAt().setExpirationTime("1h").sign(key);
    const response = await fetch(account.token_uri || "https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
    if (!response.ok) return null;
    return (await response.json() as { access_token?: string }).access_token || null;
  } catch { return null; }
}

async function firestoreDocument(path: string, env: Env): Promise<Record<string, unknown> | null> {
  const token = await firestoreAccessToken(env);
  if (!token) return null;
  const response = await fetch(`https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) return null;
  return (await response.json() as { fields?: Record<string, { arrayValue?: { values?: { stringValue?: string }[] } }> }).fields || null;
}

type FirestoreDocument = { name: string; fields?: Record<string, FirestoreField> };
type FirestoreListResponse = { documents?: FirestoreDocument[]; nextPageToken?: string };

async function firestoreList(collectionPath: string, env: Env): Promise<FirestoreDocument[]> {
  const token = await firestoreAccessToken(env);
  if (!token) return [];
  const documents: FirestoreDocument[] = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ pageSize: "100" });
    if (pageToken) query.set("pageToken", pageToken);
    const response = await fetch(`https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/${collectionPath}?${query}`, { headers: { authorization: `Bearer ${token}` } });
    if (!response.ok) break;
    const page = await response.json() as FirestoreListResponse;
    documents.push(...(page.documents || []));
    pageToken = page.nextPageToken || "";
  } while (pageToken);
  return documents;
}

function timestampMillis(field?: FirestoreField): number | undefined {
  const value = (field as FirestoreField & { timestampValue?: string } | undefined)?.timestampValue;
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

function nestedString(field?: FirestoreField, key?: string): string | undefined {
  return key ? field?.mapValue?.fields?.[key]?.stringValue : field?.stringValue;
}

async function firestoreDelete(documentName: string, token: string): Promise<void> {
  await fetch(`https://firestore.googleapis.com/v1/${documentName}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
}

async function firebaseStorageDelete(path: string, token: string, env: Env): Promise<void> {
  if (!env.FIREBASE_STORAGE_BUCKET || !path.startsWith("stutorAttachments/")) return;
  await fetch(`https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(env.FIREBASE_STORAGE_BUCKET)}/o/${encodeURIComponent(path)}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
}

async function runRetentionCleanup(env: Env): Promise<void> {
  const token = await firestoreAccessToken(env);
  if (!token) return;
  const now = Date.now();
  for (const conversation of await firestoreList("stutorConversations", env)) {
    const conversationId = conversation.name.split("/").pop() || "";
    if (!conversationId) continue;
    const messages = await firestoreList(`stutorConversations/${conversationId}/messages`, env);
    const typing = await firestoreList(`stutorConversations/${conversationId}/typing`, env);
    for (const item of [...messages, ...typing]) {
      const expiry = timestampMillis(item.fields?.expireAt);
      if (!expiry || expiry > now) continue;
      const attachmentPath = nestedString(item.fields?.attachment, "storagePath");
      if (attachmentPath?.startsWith("stutor/")) await env.R2_BUCKET.delete(attachmentPath).catch(() => undefined);
      if (attachmentPath?.startsWith("stutorAttachments/")) await firebaseStorageDelete(attachmentPath, token, env).catch(() => undefined);
      await firestoreDelete(item.name, token);
    }
  }
  for (const collection of ["stutorStudentNotices", "stutorGameUnlockRequests", "stutorCalendarEvents"]) {
    for (const item of await firestoreList(collection, env)) {
      const expiry = timestampMillis(item.fields?.expireAt);
      if (expiry && expiry <= now) await firestoreDelete(item.name, token);
    }
  }
}

type FirestoreField = { stringValue?: string; arrayValue?: { values?: { stringValue?: string }[] }; mapValue?: { fields?: Record<string, FirestoreField> } };
function stringArray(fields: Record<string, FirestoreField>, name: string): string[] {
  return (fields[name]?.arrayValue?.values || []).map((item) => item.stringValue || "").filter(Boolean);
}

export function groupContainsUid(membersJson: string | undefined, uid: string): boolean {
  if (!membersJson || !uid) return false;
  try {
    const members = JSON.parse(membersJson) as unknown;
    return Array.isArray(members) && members.some((member) => typeof member === "object" && member !== null && "uid" in member && (member as { uid?: unknown }).uid === uid);
  } catch {
    return false;
  }
}

export function attachmentStoragePathFromJson(attachmentJson: string | undefined): string | undefined {
  if (!attachmentJson) return undefined;
  try {
    const attachment = JSON.parse(attachmentJson) as { storagePath?: unknown } | null;
    return typeof attachment?.storagePath === "string" && attachment.storagePath ? attachment.storagePath : undefined;
  } catch {
    return undefined;
  }
}

export async function authorizeParticipant(uid: string, conversationId: string, env: Env): Promise<boolean> {
  if (conversationId.startsWith("g_")) {
    if (!/^g_[a-f0-9]{24}$/.test(conversationId) || !env.CHAT_DB) return false;
    const group = await env.CHAT_DB.prepare("SELECT members_json FROM chat_groups WHERE id = ?1").bind(conversationId).first<{ members_json?: string }>();
    return Boolean(group && groupContainsUid(group.members_json, uid));
  }
  const [first, second] = conversationId.split("__");
  if (!first || !second || first === second) return false;
  if (env.CHAT_DB) {
    const row = await env.CHAT_DB.prepare("SELECT participant_a, participant_b FROM conversations WHERE id = ?1").bind(conversationId).first<{ participant_a?: string; participant_b?: string }>();
    return Boolean(row && (row.participant_a === uid || row.participant_b === uid));
  }
  // Replace this lookup with the deployed Worker's authenticated Firestore
  // participant lookup. A deny-by-default stub prevents accidental public R2 access.
  // The deployment must return only when uid belongs to the connection document.
  const authorized = await lookupConnectionParticipants(uid, first, second, env);
  return Boolean(authorized);
}

async function lookupConnectionParticipants(uid: string, first: string, second: string, env: Env): Promise<{ uniqueId: string; otherUniqueId: string } | null> {
  const fields = await firestoreDocument(`stutorConversations/${conversationIdFromParticipants(first, second)}`, env) as Record<string, FirestoreField> | null;
  const participantUids = stringArray(fields || {}, "participantUids");
  const participants = stringArray(fields || {}, "participants");
  if (participantUids.includes(uid) && participants.includes(first) && participants.includes(second)) {
    const uniqueId = participants.find((item) => item === first || item === second) || first;
    return { uniqueId, otherUniqueId: uniqueId === first ? second : first };
  }
  // Cloudflare D1 can bootstrap a conversation before the legacy Firestore
  // conversation document exists. Authorize that case by resolving the two
  // profile records instead of accepting an arbitrary conversation ID.
  const [firstProfile, secondProfile] = await Promise.all([
    firestoreDocument(`stutorProfiles/${first}`, env) as Promise<Record<string, FirestoreField> | null>,
    firestoreDocument(`stutorProfiles/${second}`, env) as Promise<Record<string, FirestoreField> | null>,
  ]);
  const firstUid = firstProfile?.uid?.stringValue || "";
  const secondUid = secondProfile?.uid?.stringValue || "";
  if (![firstUid, secondUid].includes(uid) || !firstUid || !secondUid) return null;
  const uniqueId = firstUid === uid ? first : second;
  return { uniqueId, otherUniqueId: uniqueId === first ? second : first };
}

export default {
  async scheduled(_event: { cron?: string }, env: Env, ctx: { waitUntil: (promise: Promise<unknown>) => void }): Promise<void> {
    ctx.waitUntil(runRetentionCleanup(env));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") return json({}, 204);
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ ok: true, projectId: env.FIREBASE_PROJECT_ID, bucket: "private", authorization: "participant-checked" });
    if (url.pathname.startsWith("/invite/") && request.method === "GET") {
      const uniqueId = decodeURIComponent(url.pathname.slice("/invite/".length)).trim().toUpperCase();
      return new Response(`<!doctype html><meta charset="utf-8"><title>StuTor invite</title><main><h1>Join StuTor</h1><p>Connect with profile ${uniqueId}</p></main>`, { headers: { "content-type": "text/html; charset=utf-8", "access-control-allow-origin": "*" } });
    }

    // Signed media URLs authenticate with the HMAC query signature. They do not
    // carry the Firebase bearer token used to authorize URL issuance.
    if ((url.pathname === "/profile-media/put" || url.pathname === "/profile-media/get") && (request.method === "PUT" || request.method === "GET")) {
      const path = url.searchParams.get("path") || "";
      const expiry = Number(url.searchParams.get("exp") || 0);
      const sig = url.searchParams.get("sig") || "";
      if (!path.startsWith("stutor-profiles/") || !(await verifySignature(path, expiry, sig, env))) return json({ error: "Invalid or expired signed URL." }, 403);
      if (url.pathname === "/profile-media/put") {
        const upload = await readProfileMediaBody(request);
        if (!upload.ok) return json({ error: upload.status === 413 ? "Profile media must be 8 MiB or smaller." : "Profile media upload body is empty or unreadable." }, upload.status);
        await env.R2_BUCKET.put(path, upload.body, { httpMetadata: { contentType: request.headers.get("content-type") || "image/jpeg" } });
        return json({ ok: true });
      }
      const object = await env.R2_BUCKET.get(path);
      if (!object) return json({ error: "Profile media not found." }, 404);
      return new Response(object.body, { headers: { "content-type": object.httpMetadata?.contentType || "image/jpeg", "cache-control": "private, max-age=300", "access-control-allow-origin": "*", ...(object.httpEtag ? { etag: object.httpEtag } : {}) } });
    }
    if ((url.pathname === "/attachments/put" || url.pathname === "/attachments/get") && (request.method === "PUT" || request.method === "GET")) {
      const path = url.searchParams.get("path") || "";
      const expiry = Number(url.searchParams.get("exp") || 0);
      const sig = url.searchParams.get("sig") || "";
      if (!path.startsWith("stutor/") || !(await verifySignature(path, expiry, sig, env))) return json({ error: "Invalid or expired signed URL." }, 403);
      if (url.pathname === "/attachments/put") {
        const upload = await readAttachmentBody(request, maxAttachmentBytes(env));
        if (!upload.ok) return json({ error: upload.status === 413 ? "Attachment exceeds the allowed upload size." : "Attachment upload body is empty or unreadable." }, upload.status);
        const contentType = (request.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
        if (!validType(contentType)) return json({ error: "Attachment content type is not allowed." }, 415);
        await env.R2_BUCKET.put(path, upload.body, { httpMetadata: { contentType } });
        return json({ ok: true });
      }
      const object = await env.R2_BUCKET.get(path);
      if (!object) return json({ error: "Attachment not found." }, 404);
      return new Response(object.body, { headers: { "content-type": object.httpMetadata?.contentType || "application/octet-stream", "cache-control": "private, max-age=300", "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PUT, OPTIONS", ...(object.httpEtag ? { etag: object.httpEtag } : {}) } });
    }

    const uid = await firebaseUid(request, env);
    if (!uid) return json({ error: "Missing or invalid Firebase bearer token." }, 403);

    if (url.pathname === "/profile-media/upload-url" && request.method === "POST") {
      const body = await request.json() as { profileUniqueId?: string; kind?: string; mimeType?: string; sizeBytes?: number };
      const uniqueId = body.profileUniqueId?.trim().toUpperCase() || "";
      if (!/^[A-Z0-9]{6}$/.test(uniqueId) || (body.kind !== "avatar" && body.kind !== "banner") || !body.mimeType?.startsWith("image/") || !Number.isFinite(body.sizeBytes) || body.sizeBytes! <= 0 || body.sizeBytes! > 8 * 1024 * 1024) return json({ error: "Invalid profile media metadata." }, 400);
      const profile = await firestoreDocument(`stutorProfiles/${uniqueId}`, env) as Record<string, FirestoreField> | null;
      if (profile?.uid?.stringValue !== uid) return json({ error: "You can only upload media for your own profile." }, 403);
      const storagePath = `stutor-profiles/${uniqueId}/${body.kind}`;
      return json({ signedUploadUrl: await signedWorkerUrl(request, "/profile-media/put", storagePath, env), storagePath });
    }

    if (url.pathname === "/profile-media/download-url" && request.method === "POST") {
      const body = await request.json() as { profileUniqueId?: string; storagePath?: string };
      const uniqueId = body.profileUniqueId?.trim().toUpperCase() || "";
      const storagePath = body.storagePath || "";
      if (!/^[A-Z0-9]{6}$/.test(uniqueId) || !storagePath.startsWith(`stutor-profiles/${uniqueId}/`)) return json({ error: "Invalid profile media path." }, 400);
      const profile = await firestoreDocument(`stutorProfiles/${uniqueId}`, env) as Record<string, FirestoreField> | null;
      if (!profile) return json({ error: "Profile not found." }, 404);
      return json({ signedDownloadUrl: await signedWorkerUrl(request, "/profile-media/get", storagePath, env) });
    }

    if (url.pathname === "/attachments/upload-url" && request.method === "POST") {
      const body = await request.json() as { conversationId?: string; messageId?: string; fileName?: string; mimeType?: string; sizeBytes?: number };
      if (!body.conversationId || !body.messageId || !body.fileName || !body.mimeType || !Number.isFinite(body.sizeBytes)) return json({ error: "Invalid upload metadata." }, 400);
      if (!validType(body.mimeType) || body.sizeBytes! <= 0 || body.sizeBytes! > maxAttachmentBytes(env)) return json({ error: "Attachment type or size is not allowed." }, 400);
      const participant = await authorizeParticipant(uid, body.conversationId, env);
      if (!participant) return json({ error: "You are not a participant in this conversation." }, 403);
      const storagePath = `stutor/${body.conversationId}/${body.messageId}/${safeName(body.fileName)}`;
      const signedUploadUrl = await signedWorkerUrl(request, "/attachments/put", storagePath, env);
      return json({ signedUploadUrl, storagePath, expiresAt: Date.now() + Number(env.UPLOAD_URL_TTL_SECONDS || 900) * 1000, mimeType: body.mimeType, sizeBytes: body.sizeBytes });
    }

    if (url.pathname === "/attachments/download-url" && request.method === "POST") {
      const body = await request.json() as { conversationId?: string; messageId?: string; storagePath?: string };
      if (!body.conversationId || !body.messageId) return json({ error: "Invalid download metadata." }, 400);
      const participant = await authorizeParticipant(uid, body.conversationId, env);
      if (!participant) return json({ error: "You are not a participant in this conversation." }, 403);
      let storagePath = body.storagePath || "";
      if (body.conversationId.startsWith("g_")) {
        if (!env.CHAT_DB) return json({ error: "Group attachment metadata is unavailable." }, 404);
        const groupMessage = await env.CHAT_DB.prepare("SELECT attachment_json FROM chat_group_messages WHERE id=?1 AND group_id=?2").bind(body.messageId, body.conversationId).first<{ attachment_json?: string }>();
        const groupPath = attachmentStoragePathFromJson(groupMessage?.attachment_json);
        if (!groupPath || (storagePath && storagePath !== groupPath)) return json({ error: "Attachment metadata is missing or invalid." }, 404);
        storagePath = groupPath;
      } else {
        const fields = await firestoreDocument(`stutorConversations/${body.conversationId}/messages/${body.messageId}`, env) as Record<string, FirestoreField> | null;
        const messagePath = fields?.attachment?.mapValue?.fields?.storagePath?.stringValue || "";
        if (!messagePath || (storagePath && storagePath !== messagePath)) return json({ error: "Attachment metadata is missing or invalid." }, 404);
        storagePath = messagePath;
      }
      if (!storagePath || !storagePath.startsWith(`stutor/${body.conversationId}/${body.messageId}/`)) return json({ error: "Attachment metadata is missing or invalid." }, 404);
      return json({ signedDownloadUrl: await signedWorkerUrl(request, "/attachments/get", storagePath, env) });
    }

    if (url.pathname === "/attachments/delete" && request.method === "POST") {
      const body = await request.json() as { conversationId?: string; messageId?: string; storagePath?: string };
      if (!body.conversationId || !body.messageId) return json({ error: "Invalid delete metadata." }, 400);
      const participant = await authorizeParticipant(uid, body.conversationId, env);
      if (!participant) return json({ error: "You are not a participant in this conversation." }, 403);
      let storagePath = body.storagePath || "";
      let senderUid = "";
      if (body.conversationId.startsWith("g_")) {
        if (!env.CHAT_DB) return json({ error: "Group attachment metadata is unavailable." }, 404);
        const groupMessage = await env.CHAT_DB.prepare("SELECT sender_uid, attachment_json FROM chat_group_messages WHERE id=?1 AND group_id=?2").bind(body.messageId, body.conversationId).first<{ sender_uid?: string; attachment_json?: string }>();
        if (!groupMessage) return json({ error: "Group message not found." }, 404);
        if (groupMessage.sender_uid !== uid) return json({ error: "Only the sender can delete this attachment." }, 403);
        const groupPath = attachmentStoragePathFromJson(groupMessage.attachment_json);
        if (!groupPath || (storagePath && storagePath !== groupPath)) return json({ error: "Attachment metadata is missing or invalid." }, 404);
        storagePath = groupPath;
        senderUid = uid;
      } else {
        const fields = await firestoreDocument(`stutorConversations/${body.conversationId}/messages/${body.messageId}`, env) as Record<string, FirestoreField> | null;
        if (!fields) return json({ error: "Direct message not found." }, 404);
        const attachmentFields = fields?.attachment?.mapValue?.fields;
        const messagePath = attachmentFields?.storagePath?.stringValue || "";
        senderUid = fields.senderUid?.stringValue || "";
        if (senderUid !== uid) return json({ error: "Only the sender can delete this attachment." }, 403);
        if (!messagePath || (storagePath && storagePath !== messagePath)) return json({ error: "Attachment metadata is missing or invalid." }, 404);
        storagePath = messagePath;
      }
      if (!storagePath.startsWith(`stutor/${body.conversationId}/${body.messageId}/`)) return json({ error: "Attachment metadata is missing or invalid." }, 404);
      if (senderUid && senderUid !== uid) return json({ error: "Only the sender can delete this attachment." }, 403);
      await env.R2_BUCKET.delete(storagePath);
      return json({ ok: true });
    }

    return json({ error: "Not found" }, 404);
  },
};
