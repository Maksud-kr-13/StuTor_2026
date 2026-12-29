const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
function json(body, status) { return new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({}, CORS, { "content-type": "application/json" }) }); }
async function authUid(request, env) {
  const header = request.headers.get("authorization") || "";
  if (header.indexOf("Bearer ") !== 0) return null;
  const token = header.slice(7);
  try {
    const result = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + env.FIREBASE_WEB_API_KEY, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken: token }) });
    if (!result.ok) return null;
    const data = await result.json();
    return data.users && data.users[0] && data.users[0].localId ? data.users[0].localId : null;
  } catch (_) { return null; }
}
function conversationId(value) { return typeof value === "string" && /^[A-Za-z0-9_:-]{1,160}$/.test(value) ? value : null; }
function participantIds(body) {
  const local = typeof body.localUniqueId === "string" ? body.localUniqueId.trim() : "";
  const peer = typeof body.peerUniqueId === "string" ? body.peerUniqueId.trim() : "";
  return local && peer && local !== peer ? [local, peer].sort() : null;
}
async function getConversation(db, id, uid, body, allowBootstrap) {
  let row = await db.prepare("SELECT * FROM conversations WHERE id = ?1").bind(id).first();
  if (!row && allowBootstrap && body && body.localUid === uid && body.peerUid && participantIds(body)?.join("__") === id) {
    const now = Date.now();
    await db.prepare("INSERT OR IGNORE INTO conversations (id, participant_a, participant_b, updated_at) VALUES (?1, ?2, ?3, ?4)").bind(id, uid, String(body.peerUid), now).run();
    row = await db.prepare("SELECT * FROM conversations WHERE id = ?1").bind(id).first();
  }
  return row && (row.participant_a === uid || row.participant_b === uid) ? row : null;
}
async function handle(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(request.url);
  if (url.pathname === "/health") return json({ ok: true, backend: "cloudflare-d1" });
  const uid = await authUid(request, env);
  if (!uid) return json({ error: "Missing or invalid Firebase bearer token." }, 403);
  const match = url.pathname.match(/^\/v1\/chat\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?(?:\/([^/]+))?$/);
  if (!match) return json({ error: "Not found" }, 404);
  const id = conversationId(decodeURIComponent(match[1]));
  if (!id) return json({ error: "Invalid conversation id" }, 400);
  const action = match[2] || "messages";
  const messageId = match[3] ? decodeURIComponent(match[3]) : "";
  const messageCommand = match[4] || "";
  let body = {};
  if (request.method === "POST" || request.method === "PATCH") { try { body = await request.json(); } catch (_) { return json({ error: "Invalid JSON" }, 400); } }
  const conversation = await getConversation(env.CHAT_DB, id, uid, body, action === "bootstrap");
  if (!conversation) return json({ error: "Conversation not found or access denied." }, 403);
  if (action === "bootstrap" && request.method === "POST") return json({ ok: true, conversationId: id });
  if (action === "messages" && request.method === "GET") {
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 50), 1), 100);
    const afterCreatedAt = Math.max(Number(url.searchParams.get("afterCreatedAt") || 0), 0);
    const result = await env.CHAT_DB.prepare("SELECT id, sender_uid AS senderUid, sender_unique_id AS senderUniqueId, sender_name AS sender, text, sent_at AS sentAt, created_at AS createdAt, attachment_json AS attachmentJson, reply_to AS replyTo, forwarded, delivered_at AS deliveredAt, unsent, deleted_for_json AS deletedForJson FROM messages WHERE conversation_id = ?1 AND expires_at > ?2 AND created_at > ?3 ORDER BY created_at ASC LIMIT ?4").bind(id, Date.now(), afterCreatedAt, limit).all();
    return json({ messages: (result.results || []).map(function (row) { return Object.assign({}, row, { attachment: row.attachmentJson ? JSON.parse(row.attachmentJson) : undefined, deletedFor: row.deletedForJson ? JSON.parse(row.deletedForJson) : {}, forwarded: Boolean(row.forwarded), unsent: Boolean(row.unsent) }); }) });
  }
  if (action === "messages" && request.method === "POST") {
    if (body.senderUid && body.senderUid !== uid || !conversationId(body.messageId)) return json({ error: "Invalid sender or message id." }, 400);
    const senderUniqueId = conversation.participant_a === uid ? conversation.participant_a_unique : conversation.participant_b_unique;
    if (typeof senderUniqueId !== "string" || !senderUniqueId.trim()) return json({ error: "Sender identity unavailable." }, 503);
    const replyTo = typeof body.replyTo === "string" && body.replyTo.trim() ? body.replyTo.trim().slice(0, 160) : null;
    if (replyTo) {
      const quoted = await env.CHAT_DB.prepare("SELECT id FROM messages WHERE id=?1 AND conversation_id=?2").bind(replyTo, id).first();
      if (!quoted) return json({ error: "Reply target not found." }, 400);
    }
    const now = Date.now();
    await env.CHAT_DB.prepare("INSERT OR IGNORE INTO messages (id, conversation_id, sender_uid, sender_unique_id, sender_name, text, sent_at, created_at, attachment_json, reply_to, forwarded, delivered_at, unsent, expires_at, deleted_for_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, COALESCE((SELECT deleted_for_json FROM messages WHERE id = ?1 AND conversation_id = ?2), ?15))").bind(String(body.messageId), id, uid, senderUniqueId.trim(), "", String(body.text || ""), String(body.sentAt || new Date(now).toISOString()), now, body.attachment ? JSON.stringify(body.attachment) : null, replyTo, body.forwarded ? 1 : 0, Number(body.deliveredAt || now), body.unsent ? 1 : 0, now + 2592000000, body.deletedFor ? JSON.stringify(body.deletedFor) : "{}").run();
    const accepted = await env.CHAT_DB.prepare("SELECT conversation_id, sender_uid FROM messages WHERE id = ?1").bind(String(body.messageId)).first();
    if (!accepted || accepted.conversation_id !== id || accepted.sender_uid !== uid) return json({ error: "Message ID conflicts with an existing message." }, 409);
    await env.CHAT_DB.prepare("UPDATE conversations SET updated_at = ?1 WHERE id = ?2").bind(now, id).run();
    return json({ ok: true });
  }
  if (action === "messages" && messageId && messageCommand === "delete-for-me" && request.method === "POST") {
    const row = await env.CHAT_DB.prepare("SELECT deleted_for_json AS deletedForJson FROM messages WHERE id = ?1 AND conversation_id = ?2").bind(messageId, id).first();
    if (!row) return json({ error: "Message not found" }, 404);
    const deletedFor = row.deletedForJson ? JSON.parse(row.deletedForJson) : {};
    deletedFor[uid] = Date.now();
    await env.CHAT_DB.prepare("UPDATE messages SET deleted_for_json = ?1 WHERE id = ?2 AND conversation_id = ?3").bind(JSON.stringify(deletedFor), messageId, id).run();
    return json({ ok: true });
  }
  if (action === "messages" && messageId && request.method === "PATCH") {
    const existing = await env.CHAT_DB.prepare("SELECT sender_uid AS senderUid FROM messages WHERE id = ?1 AND conversation_id = ?2").bind(messageId, id).first();
    if (!existing) return json({ error: "Message not found" }, 404);
    if ((body.text !== undefined || body.unsent !== undefined || body.attachment !== undefined) && existing.senderUid !== uid) return json({ error: "Only the sender can update this message." }, 403);
    if (body.text !== undefined) await env.CHAT_DB.prepare("UPDATE messages SET text = ?1 WHERE id = ?2 AND conversation_id = ?3").bind(String(body.text), messageId, id).run();
    if (body.unsent !== undefined) await env.CHAT_DB.prepare("UPDATE messages SET unsent = ?1 WHERE id = ?2 AND conversation_id = ?3").bind(body.unsent ? 1 : 0, messageId, id).run();
    if (body.attachment !== undefined) await env.CHAT_DB.prepare("UPDATE messages SET attachment_json = ?1 WHERE id = ?2 AND conversation_id = ?3").bind(body.attachment ? JSON.stringify(body.attachment) : null, messageId, id).run();
    return json({ ok: true });
  }
  if (action === "presence" && request.method === "POST") {
    await env.CHAT_DB.prepare("INSERT INTO presence (conversation_id, uid, unique_id, name, expires_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(conversation_id, uid) DO UPDATE SET unique_id=excluded.unique_id, name=excluded.name, expires_at=excluded.expires_at, updated_at=excluded.updated_at").bind(id, uid, String(body.uniqueId || ""), String(body.name || ""), Number(body.expiresAt || 0), Date.now()).run();
    return json({ ok: true });
  }
  if (action === "presence" && request.method === "GET") {
    const result = await env.CHAT_DB.prepare("SELECT uid, unique_id AS uniqueId, name, expires_at AS expiresAt FROM presence WHERE conversation_id = ?1 AND expires_at > ?2").bind(id, Date.now()).all();
    return json({ people: result.results || [] });
  }
  return json({ error: "Not found" }, 404);
}
export default { fetch: handle };
