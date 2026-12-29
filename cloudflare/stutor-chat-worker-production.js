let schemaPromise;

const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
};

function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { ...headers, "content-type": "application/json" } });
}

function parseJson(value, fallback) {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
}

function messageFromRow(row, readBy = undefined) {
  return {
    id: row.id,
    senderUid: row.sender_uid,
    senderUniqueId: row.sender_unique_id,
    sender: row.sender,
    text: row.text || "",
    sentAt: row.sent_at,
    createdAt: row.created_at,
    attachment: row.attachment_json ? parseJson(row.attachment_json, undefined) : undefined,
    replyTo: row.reply_to || undefined,
    forwarded: Boolean(row.forwarded),
    deliveredAt: row.delivered_at || undefined,
    unsent: Boolean(row.unsent),
    reactions: row.reactions_json ? parseJson(row.reactions_json, {}) : {},
    deletedFor: row.deleted_for_json ? parseJson(row.deleted_for_json, {}) : row.deletedFor || {},
    mentions: row.mentions_json ? parseJson(row.mentions_json, []) : undefined,
    readBy,
  };
}

function groupFromRow(row) {
  const members = parseJson(row.members_json, []);
  return { id: row.id, name: row.name, createdByUid: row.created_by_uid, createdByUniqueId: row.created_by_unique_id, members, createdAt: row.created_at, updatedAt: row.updated_at, lastMessageAt: row.last_message_at || row.updated_at, avatarUri: row.avatar_uri || undefined };
}

async function ensureSchema(env) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await env.CHAT_DB.batch([
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_by_uid TEXT NOT NULL, created_by_unique_id TEXT NOT NULL, members_json TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_group_invites (token TEXT PRIMARY KEY, group_id TEXT NOT NULL, created_by_uid TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS chat_group_invites_group ON chat_group_invites(group_id, expires_at)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS chat_groups_updated_at ON chat_groups(updated_at DESC)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_group_messages (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, sender_uid TEXT NOT NULL, sender_unique_id TEXT NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, sent_at TEXT NOT NULL, created_at INTEGER NOT NULL, attachment_json TEXT, reply_to TEXT, forwarded INTEGER NOT NULL DEFAULT 0, delivered_at INTEGER, unsent INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS chat_group_messages_group_created ON chat_group_messages(group_id, created_at DESC)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_group_message_reads (group_id TEXT NOT NULL, message_id TEXT NOT NULL, uid TEXT NOT NULL, read_at INTEGER NOT NULL, PRIMARY KEY (message_id, uid))"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS chat_group_message_reads_group ON chat_group_message_reads(group_id, message_id)"),
      ]);
      await env.CHAT_DB.prepare("ALTER TABLE chat_groups ADD COLUMN avatar_uri TEXT").run().catch(() => undefined);
      const columns = await env.CHAT_DB.prepare("PRAGMA table_info(chat_group_messages)").all();
      if (!(columns.results || []).some((column) => column.name === "mentions_json")) {
        await env.CHAT_DB.prepare("ALTER TABLE chat_group_messages ADD COLUMN mentions_json TEXT").run();
      }
    })().catch((error) => { schemaPromise = undefined; throw error; });
  }
  await schemaPromise;
}

async function firebaseUid(request, env) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  try {
    const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + env.FIREBASE_WEB_API_KEY, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken: authorization.slice(7) }) });
    const payload = await response.json();
    return payload.users?.[0]?.localId || null;
  } catch { return null; }
}

async function readGroup(env, groupId) {
  return env.CHAT_DB.prepare("SELECT * FROM chat_groups WHERE id = ?1").bind(groupId).first();
}

function parseMembers(row) {
  return parseJson(row?.members_json, []);
}

function isGroupMember(row, uid) {
  return parseMembers(row).some((member) => member.uid === uid);
}

async function withGroupReadReceipts(env, rows, groupId) {
  const messages = rows || [];
  if (!messages.length) return messages.map((row) => messageFromRow(row, {}));
  const placeholders = messages.map(() => "?").join(",");
  const reads = await env.CHAT_DB.prepare(`SELECT message_id, uid, read_at FROM chat_group_message_reads WHERE group_id = ? AND message_id IN (${placeholders})`).bind(groupId, ...messages.map((row) => row.id)).all();
  const byMessage = new Map();
  for (const read of reads.results || []) {
    const receipt = byMessage.get(read.message_id) || {};
    receipt[read.uid] = read.read_at;
    byMessage.set(read.message_id, receipt);
  }
  return messages.map((row) => messageFromRow(row, byMessage.get(row.id) || {}));
}

function normalizedMember(member) {
  return { uid: String(member.uid || ""), uniqueId: String(member.uniqueId || "").toUpperCase(), name: String(member.name || "StuTor user").trim().slice(0, 80), role: member.role === "tutor" ? "tutor" : "student", tint: member.tint, avatarUri: member.avatarUri, stockAvatarId: member.stockAvatarId };
}

async function handleGroups(request, env, uid, pathname, url) {
  await ensureSchema(env);
  if (pathname === "/v1/group-invites" && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const groupId = String(body.groupId || "");
    const group = await readGroup(env, groupId);
    if (!group || !isGroupMember(group, uid)) return json({ error: "Only current group members can create invite links." }, 403);
    if (parseMembers(group).length >= 10) return json({ error: "This group is full. Remove a member before creating a join link." }, 400);
    const now = Date.now();
    const expiresAt = now + 86400000;
    const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    await env.CHAT_DB.prepare("INSERT INTO chat_group_invites(token,group_id,created_by_uid,created_at,expires_at) VALUES(?1,?2,?3,?4,?5)").bind(token, groupId, uid, now, expiresAt).run();
    return json({ token, expiresAt });
  }
  const inviteMatch = pathname.match(/^\/v1\/group-invites\/([^/]+)$/);
  if (inviteMatch && request.method === "POST") {
    const token = decodeURIComponent(inviteMatch[1]);
    const invite = await env.CHAT_DB.prepare("SELECT * FROM chat_group_invites WHERE token=?1").bind(token).first();
    if (!invite || Number(invite.expires_at) <= Date.now()) {
      if (invite) await env.CHAT_DB.prepare("DELETE FROM chat_group_invites WHERE token=?1").bind(token).run();
      return json({ error: "This invite link has expired." }, 410);
    }
    const group = await readGroup(env, invite.group_id);
    if (!group) return json({ error: "This group is no longer available." }, 404);
    const members = parseMembers(group);
    if (members.some((member) => member.uid === uid)) return json({ group: groupFromRow(group) });
    if (members.length >= 10) return json({ error: "This group is full. No more members can join." }, 409);
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const member = normalizedMember(body.member || {});
    if (member.uid !== uid || !member.uniqueId) return json({ error: "Invalid member identity." }, 400);
    if (members.some((item) => item.uniqueId === member.uniqueId)) return json({ group: groupFromRow(group) });
    const merged = [...members, member];
    const now = Date.now();
    const updated = await env.CHAT_DB.prepare("UPDATE chat_groups SET members_json=?1, updated_at=?2 WHERE id=?3 AND members_json=?4").bind(JSON.stringify(merged), now, group.id, group.members_json).run();
    if (!updated.meta?.changes) return json({ error: "The group changed while you were joining. Please open the link again." }, 409);
    return json({ group: groupFromRow({ ...group, members_json: JSON.stringify(merged), updated_at: now }) });
  }
  if (pathname === "/v1/groups" && request.method === "GET") {
    const result = await env.CHAT_DB.prepare("SELECT * FROM chat_groups ORDER BY updated_at DESC LIMIT 100").all();
    return json({ groups: (result.results || []).filter((row) => isGroupMember(row, uid)).map(groupFromRow) });
  }
  if (pathname === "/v1/groups" && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const name = String(body.name || "").trim().slice(0, 80);
    const creator = body.creator || {};
    const incoming = Array.isArray(body.members) ? body.members : [];
    if (!name || !creator.uid || creator.uid !== uid || !creator.uniqueId || incoming.length < 2 || incoming.length > 10) return json({ error: "A group needs 2 to 10 members." }, 400);
    const members = incoming.map(normalizedMember).filter((member) => member.uid && member.uniqueId);
    const uniqueUids = new Set(members.map((member) => member.uid));
    const uniqueIds = new Set(members.map((member) => member.uniqueId));
    if (members.length !== incoming.length || uniqueUids.size !== members.length || uniqueIds.size !== members.length || !members.some((member) => member.uid === uid)) return json({ error: "Group members must be unique signed-in users." }, 400);
    const now = Date.now();
    const group = { id: `g_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`, name, createdByUid: uid, createdByUniqueId: String(creator.uniqueId).toUpperCase(), members, createdAt: now, updatedAt: now, lastMessageAt: now };
    await env.CHAT_DB.prepare("INSERT INTO chat_groups(id,name,created_by_uid,created_by_unique_id,members_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7)").bind(group.id, group.name, group.createdByUid, group.createdByUniqueId, JSON.stringify(group.members), group.createdAt, group.updatedAt).run();
    return json({ group });
  }
  const membersMatch = pathname.match(/^\/v1\/groups\/([^/]+)\/members$/);
  const detailsMatch = pathname.match(/^\/v1\/groups\/([^/]+)$/);
  const messagesMatch = pathname.match(/^\/v1\/groups\/([^/]+)\/messages(?:\/([^/]+))?$/);
  const readMatch = pathname.match(/^\/v1\/groups\/([^/]+)\/read$/);
  const groupId = decodeURIComponent((membersMatch || messagesMatch || readMatch || [])[1] || "");
  if (!groupId) return json({ error: "not found" }, 404);
  const group = await readGroup(env, groupId);
  if (!group || !isGroupMember(group, uid)) return json({ error: "forbidden" }, 403);
  const members = parseMembers(group);

  if (detailsMatch && request.method === "PATCH") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const name = String(body.name || group.name).trim().slice(0, 80);
    const avatarUri = typeof body.avatarUri === "string" ? body.avatarUri.slice(0, 200000) : null;
    if (name.length < 2) return json({ error: "Use a group name with at least two characters." }, 400);
    const now = Date.now();
    await env.CHAT_DB.prepare("UPDATE chat_groups SET name=?1, avatar_uri=?2, updated_at=?3 WHERE id=?4").bind(name, avatarUri, now, groupId).run();
    return json({ group: groupFromRow({ ...group, name, avatar_uri: avatarUri, updated_at: now }) });
  }
  if (membersMatch && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const action = body.action;
    if (action === "leave") {
      const remaining = members.filter((member) => member.uid !== uid);
      if (remaining.length < 2) {
        await env.CHAT_DB.batch([
          env.CHAT_DB.prepare("DELETE FROM chat_group_message_reads WHERE group_id=?1").bind(groupId),
          env.CHAT_DB.prepare("DELETE FROM chat_group_messages WHERE group_id=?1").bind(groupId),
          env.CHAT_DB.prepare("DELETE FROM chat_groups WHERE id=?1").bind(groupId),
        ]);
        return json({ left: true });
      }
      const now = Date.now();
      await env.CHAT_DB.prepare("UPDATE chat_groups SET members_json=?1, updated_at=?2 WHERE id=?3").bind(JSON.stringify(remaining), now, groupId).run();
      return json({ group: groupFromRow({ ...group, members_json: JSON.stringify(remaining), updated_at: now }) });
    }
    if (action === "add") {
      const incoming = Array.isArray(body.members) ? body.members.map(normalizedMember).filter((member) => member.uid && member.uniqueId) : [];
      const merged = [...members];
      for (const member of incoming) if (!merged.some((existing) => existing.uid === member.uid || existing.uniqueId === member.uniqueId)) merged.push(member);
      if (merged.length > 10) return json({ error: "A study group can have at most 10 members." }, 400);
      if (merged.length !== members.length + incoming.filter((member) => !members.some((existing) => existing.uid === member.uid || existing.uniqueId === member.uniqueId)).length) return json({ error: "Group members must be unique signed-in users." }, 400);
      const now = Date.now();
      await env.CHAT_DB.prepare("UPDATE chat_groups SET members_json=?1, updated_at=?2 WHERE id=?3").bind(JSON.stringify(merged), now, groupId).run();
      return json({ group: groupFromRow({ ...group, members_json: JSON.stringify(merged), updated_at: now }) });
    }
    if (action === "remove") {
      if (group.created_by_uid !== uid) return json({ error: "Only the group creator can remove members." }, 403);
      const memberUid = String(body.members?.[0]?.uid || "");
      if (!memberUid || memberUid === group.created_by_uid) return json({ error: "The group creator cannot be removed." }, 400);
      const remaining = members.filter((member) => member.uid !== memberUid);
      if (remaining.length < 2) return json({ error: "A group needs at least two members." }, 400);
      const now = Date.now();
      await env.CHAT_DB.prepare("UPDATE chat_groups SET members_json=?1, updated_at=?2 WHERE id=?3").bind(JSON.stringify(remaining), now, groupId).run();
      return json({ group: groupFromRow({ ...group, members_json: JSON.stringify(remaining), updated_at: now }) });
    }
    return json({ error: "unsupported member action" }, 400);
  }

  if (readMatch && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const messageIds = Array.isArray(body.messageIds) ? [...new Set(body.messageIds.map(String))].slice(-100) : [];
    const now = Date.now();
    if (messageIds.length) await env.CHAT_DB.batch(messageIds.map((messageId) => env.CHAT_DB.prepare("INSERT OR REPLACE INTO chat_group_message_reads(group_id,message_id,uid,read_at) VALUES(?1,?2,?3,?4)").bind(groupId, messageId, uid, now)));
    return json({ ok: true, marked: messageIds.length });
  }

  if (messagesMatch && messagesMatch[2] && request.method === "PATCH") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const messageId = decodeURIComponent(messagesMatch[2]);
    const existing = await env.CHAT_DB.prepare("SELECT sender_uid FROM chat_group_messages WHERE id=?1 AND group_id=?2").bind(messageId, groupId).first();
    if (!existing) return json({ error: "Message not found" }, 404);
    if (existing.sender_uid !== uid) return json({ error: "Only the sender can update this message." }, 403);
    if (body.text !== undefined) await env.CHAT_DB.prepare("UPDATE chat_group_messages SET text=?1 WHERE id=?2 AND group_id=?3").bind(String(body.text).trim().slice(0, 10000), messageId, groupId).run();
    return json({ ok: true });
  }

  if (messagesMatch && request.method === "GET") {
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") || 100)));
    const ids = [...new Set((url.searchParams.get("ids") || "").split(",").map((id) => id.trim()).filter(Boolean))].slice(0, 100);
    const after = Math.max(0, Number(url.searchParams.get("afterCreatedAt") || 0));
    const before = Math.max(0, Number(url.searchParams.get("beforeCreatedAt") || 0));
    const beforeId = String(url.searchParams.get("beforeId") || "");
    const afterId = String(url.searchParams.get("afterId") || "");
    let result;
    if (ids.length) {
      const placeholders = ids.map((_, index) => `?${index + 3}`).join(",");
      result = await env.CHAT_DB.prepare(`SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 AND id IN (${placeholders}) ORDER BY created_at ASC,id ASC`).bind(groupId, Date.now(), ...ids).all();
    } else if (before > 0 && beforeId) {
      result = await env.CHAT_DB.prepare("SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 AND (created_at<?3 OR (created_at=?3 AND id<?4)) ORDER BY created_at DESC,id DESC LIMIT ?5").bind(groupId, Date.now(), before, beforeId, limit).all();
      result.results = (result.results || []).reverse();
    } else if (after > 0 && afterId) {
      result = await env.CHAT_DB.prepare("SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 AND (created_at>?3 OR (created_at=?3 AND id>?4)) ORDER BY created_at ASC,id ASC LIMIT ?5").bind(groupId, Date.now(), after, afterId, limit).all();
    } else if (after > 0) {
      result = await env.CHAT_DB.prepare("SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 AND created_at>=?3 ORDER BY created_at ASC,id ASC LIMIT ?4").bind(groupId, Date.now(), after, limit).all();
    } else {
      result = await env.CHAT_DB.prepare("SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 ORDER BY created_at DESC,id DESC LIMIT ?3").bind(groupId, Date.now(), limit).all();
      result.results = (result.results || []).reverse();
    }
    return json({ messages: await withGroupReadReceipts(env, result.results || [], groupId) });
  }
  if (messagesMatch && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const sender = members.find((member) => member.uid === uid);
    if (!body.messageId || body.senderUid !== uid || !sender || String(body.senderUniqueId || "").toUpperCase() !== sender.uniqueId) return json({ error: "invalid message" }, 400);
    const replyTo = typeof body.replyTo === "string" && body.replyTo.trim() ? body.replyTo.trim().slice(0, 160) : null;
    if (replyTo) {
      const quoted = await env.CHAT_DB.prepare("SELECT id FROM chat_group_messages WHERE id=?1 AND group_id=?2").bind(replyTo, groupId).first();
      if (!quoted) return json({ error: "Reply target not found." }, 400);
    }
    const mentions = Array.isArray(body.mentions) ? [...new Set(body.mentions.map((value) => String(value).toUpperCase()))].filter((value) => members.some((member) => member.uniqueId === value && value !== sender.uniqueId)).slice(0, 9) : [];
    const now = Date.now();
    await env.CHAT_DB.prepare("INSERT OR IGNORE INTO chat_group_messages(id,group_id,sender_uid,sender_unique_id,sender,text,sent_at,created_at,attachment_json,reply_to,forwarded,delivered_at,unsent,expires_at,mentions_json) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)").bind(String(body.messageId), groupId, uid, sender.uniqueId, sender.name, String(body.text || "").slice(0, 10000), String(body.sentAt || new Date(now).toISOString()), now, body.attachment ? JSON.stringify(body.attachment) : null, replyTo, body.forwarded ? 1 : 0, now, body.unsent ? 1 : 0, now + 2592000000, mentions.length ? JSON.stringify(mentions) : null).run();
    await env.CHAT_DB.prepare("UPDATE chat_groups SET updated_at=?1 WHERE id=?2").bind(now, groupId).run();
    return json({ ok: true });
  }
  return json({ error: "method not allowed" }, 405);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ ok: true, backend: "cloudflare-d1" });
    const uid = await firebaseUid(request, env);
    if (!uid) return json({ error: "unauthenticated" }, 403);
    if (url.pathname === "/v1/groups" || url.pathname.startsWith("/v1/groups/") || url.pathname === "/v1/group-invites" || url.pathname.startsWith("/v1/group-invites/")) return handleGroups(request, env, uid, url.pathname, url);
    const path = url.pathname.split("/");
    const conversationId = path[3] && decodeURIComponent(path[3]);
    const action = path[4] || "messages";
    if (!conversationId) return json({ error: "conversation required" }, 400);
    if (action === "bootstrap") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
      if (body.localUid !== uid || !body.peerUid) return json({ error: "invalid participants" }, 400);
      const participants = [uid, String(body.peerUid)].sort();
      await env.CHAT_DB.prepare("INSERT OR IGNORE INTO conversations(id,participant_a,participant_b,updated_at) VALUES(?1,?2,?3,?4)").bind(conversationId, participants[0], participants[1], Date.now()).run();
      return json({ ok: true });
    }
    const conversation = await env.CHAT_DB.prepare("SELECT * FROM conversations WHERE id=?1").bind(conversationId).first();
    if (!conversation || (conversation.participant_a !== uid && conversation.participant_b !== uid)) return json({ error: "forbidden" }, 403);
    if (action === "messages" && request.method === "GET") {
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") || 100)));
      const after = Math.max(0, Number(url.searchParams.get("afterCreatedAt") || 0));
      const afterId = String(url.searchParams.get("afterId") || "");
      const before = Math.max(0, Number(url.searchParams.get("beforeCreatedAt") || 0));
      const beforeId = String(url.searchParams.get("beforeId") || "");
      const select = "SELECT id,sender_uid AS senderUid,sender_unique_id AS senderUniqueId,sender_name AS sender,text,sent_at AS sentAt,created_at AS createdAt,attachment_json AS attachmentJson,reply_to AS replyTo,forwarded,delivered_at AS deliveredAt,unsent,reactions_json AS reactionsJson,deleted_for_json AS deletedForJson FROM messages WHERE conversation_id=?1 AND expires_at>?2";
      let result;
      if (after > 0 && afterId) result = await env.CHAT_DB.prepare(`${select} AND (created_at>?3 OR (created_at=?3 AND id>?4)) ORDER BY created_at ASC,id ASC LIMIT ?5`).bind(conversationId, Date.now(), after, afterId, limit).all();
      else if (before > 0 && beforeId) { result = await env.CHAT_DB.prepare(`${select} AND (created_at<?3 OR (created_at=?3 AND id<?4)) ORDER BY created_at DESC,id DESC LIMIT ?5`).bind(conversationId, Date.now(), before, beforeId, limit).all(); result.results = (result.results || []).reverse(); }
      else if (after > 0) result = await env.CHAT_DB.prepare(`${select} AND created_at>=?3 ORDER BY created_at ASC,id ASC LIMIT ?4`).bind(conversationId, Date.now(), after, limit).all();
      else { result = await env.CHAT_DB.prepare(`${select} ORDER BY created_at DESC,id DESC LIMIT ?3`).bind(conversationId, Date.now(), limit).all(); result.results = (result.results || []).reverse(); }
      const messages = (result.results || []).map((row) => messageFromRow({ id: row.id, sender_uid: row.senderUid, sender_unique_id: row.senderUniqueId, sender: row.sender, text: row.text, sent_at: row.sentAt, created_at: row.createdAt, attachment_json: row.attachmentJson, reply_to: row.replyTo, forwarded: row.forwarded, delivered_at: row.deliveredAt, unsent: row.unsent, reactions_json: row.reactionsJson, deleted_for_json: row.deletedForJson })).filter((message) => !message.deletedFor?.[uid]);
      return json({ messages });
    }
    if (action === "messages" && path[5] && request.method === "PATCH") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
      const messageId = decodeURIComponent(path[5]);
      const existing = await env.CHAT_DB.prepare("SELECT sender_uid FROM messages WHERE id=?1 AND conversation_id=?2").bind(messageId, conversationId).first();
      if (!existing) return json({ error: "Message not found" }, 404);
      if (existing.sender_uid !== uid) return json({ error: "Only the sender can update this message." }, 403);
      if (body.text !== undefined) await env.CHAT_DB.prepare("UPDATE messages SET text=?1 WHERE id=?2 AND conversation_id=?3").bind(String(body.text), messageId, conversationId).run();
      if (body.unsent !== undefined) await env.CHAT_DB.prepare("UPDATE messages SET unsent=?1 WHERE id=?2 AND conversation_id=?3").bind(body.unsent ? 1 : 0, messageId, conversationId).run();
      if (body.attachment !== undefined) await env.CHAT_DB.prepare("UPDATE messages SET attachment_json=?1 WHERE id=?2 AND conversation_id=?3").bind(body.attachment ? JSON.stringify(body.attachment) : null, messageId, conversationId).run();
      return json({ ok: true });
    }
    if (action === "messages" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
      if (body.senderUid !== uid || !body.messageId) return json({ error: "invalid message" }, 400);
      const replyTo = typeof body.replyTo === "string" && body.replyTo.trim() ? body.replyTo.trim().slice(0, 160) : null;
      if (replyTo) {
        const quoted = await env.CHAT_DB.prepare("SELECT id FROM messages WHERE id=?1 AND conversation_id=?2").bind(replyTo, conversationId).first();
        if (!quoted) return json({ error: "Reply target not found." }, 400);
      }
      const now = Date.now();
      await env.CHAT_DB.prepare("INSERT OR REPLACE INTO messages(id,conversation_id,sender_uid,sender_unique_id,sender_name,text,sent_at,created_at,attachment_json,reply_to,forwarded,delivered_at,unsent,expires_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)").bind(String(body.messageId), conversationId, uid, String(body.senderUniqueId || ""), String(body.sender || ""), String(body.text || ""), String(body.sentAt || new Date(now).toISOString()), now, body.attachment ? JSON.stringify(body.attachment) : null, replyTo, body.forwarded ? 1 : 0, now, body.unsent ? 1 : 0, now + 2592000000).run();
      await env.CHAT_DB.prepare("UPDATE conversations SET updated_at=?1 WHERE id=?2").bind(now, conversationId).run();
      return json({ ok: true });
    }
    return json({ error: "not found" }, 404);
  },
};
