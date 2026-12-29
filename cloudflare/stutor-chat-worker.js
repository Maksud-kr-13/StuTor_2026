/* global WebSocketPair */
import { articleText, articleParagraphs, structuredArticleParagraphs, providerReaderParagraphs, publisherDeclaresRestrictedArticle, articleMetaImageUrl, selectArticleFeed, splitArticleTranslationText, parseGoogleTranslationResponse } from "./article-corner-utils.js";
let schemaPromise;
let firebaseJwks = [];
let firebaseJwksExpiresAt = 0;
let firebaseJwksPromise;
const firebaseCryptoKeys = new Map();
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
class FirebaseJwksUnavailable extends Error {}

const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
};

function json(value, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(value), { status, headers: { ...headers, "content-type": "application/json", ...extraHeaders } });
}

function parseJson(value, fallback) {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
}

const ARTICLE_CACHE_TTL_MS = 15 * 60 * 1000;
const articleRefreshes = new Map();
function articleKeys(value) { return String(value || "").split(",").map((key) => key.trim()).filter(Boolean).slice(0, 12); }
function articleCategoryQuery(category) { const map = { education: "education", technology: "technology", science: "science", world: "world", business: "business", health: "health", culture: "culture", entertainment: "entertainment", movie: "entertainment", sports: "sports" }; return map[category] || ""; }
function articleImageUrl(...values) {
  const clean = (value) => {
    const text = String(value || "").trim().replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;/gi, "'");
    return text.startsWith("//") ? `https:${text}` : text;
  };
  const visit = (value) => {
    if (typeof value === "string") { const text = clean(value).replace(/\\\//g, "/"); return /^https?:\/\//i.test(text) ? text : ""; }
    if (Array.isArray(value)) { for (const item of value) { const result = visit(item); if (result) return result; } return ""; }
    if (value && typeof value === "object") return visit(value.url || value.src || value.content || value.href || value.thumbnail || value.thumbnailUrl || value.contentUrl || value.original || value.large || value.image || value.value || value.$ || value.attrs || value["@attributes"]);
    return "";
  };
  return values.map(visit).find(Boolean) || undefined;
}
function safeImageTarget(value) {
  let target;
  try { target = new URL(String(value || "")); } catch { return null; }
  if (!["http:", "https:"].includes(target.protocol)) return null;
  const host = target.hostname.toLowerCase().replace(/\.$/, "");
  const address = host.replace(/^\[|\]$/g, "");
  const ipv4 = address.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)?.slice(1).map(Number);
  const privateIPv4 = ipv4 && ipv4.every((part) => part >= 0 && part <= 255) && (
    ipv4[0] === 0 || ipv4[0] === 10 || ipv4[0] === 127 || ipv4[0] >= 224 ||
    (ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127) ||
    (ipv4[0] === 169 && ipv4[1] === 254) ||
    (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) ||
    (ipv4[0] === 192 && ipv4[1] === 168) ||
    (ipv4[0] === 198 && (ipv4[1] === 18 || ipv4[1] === 19))
  );
  const privateIPv6 = address === "::" || address === "::1" || /^f[cd]/i.test(address) || /^fe[89ab]/i.test(address) || /^::ffff:/i.test(address);
  if (target.username || target.password || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".test") || host === "metadata.google.internal" || privateIPv4 || privateIPv6) return null;
  return target;
}
async function getArticleImage(request) {
  const target = safeImageTarget(new URL(request.url).searchParams.get("url"));
  if (!target) return new Response("Invalid image URL", { status: 400, headers });
  const response = await fetch(target.toString(), { headers: { accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8", "user-agent": "StuTor Image Proxy/1.0" }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) return new Response("Image unavailable", { status: 502, headers });
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("image/")) return new Response("Not an image", { status: 415, headers });
  const length = Number(response.headers.get("content-length") || 0);
  if (length > 8 * 1024 * 1024) return new Response("Image too large", { status: 413, headers });
  return new Response(response.body, { status: 200, headers: { "content-type": contentType, "cache-control": "public, max-age=86400, s-maxage=604800", "access-control-allow-origin": "*" } });
}
function normalizeArticle(provider, item, category = "all") {
  const url = String(item.url || item.webUrl || "").trim(); const title = String(item.title || "").trim();
  if (!url || !title) return null;
  const publishedAt = String(item.publishedAt || item.published_at || item.pubDate || item.published || item.webPublicationDate || new Date().toISOString());
  const readerParagraphs = providerReaderParagraphs(item);
  return {
    id: `${provider}:${url}`.slice(0, 500), title: title.slice(0, 300),
    description: String(item.description || item.trailText || item.summary || item.snippet || item.content || "").replace(/<[^>]+>/g, "").trim().slice(0, 500),
    url, source: String(item.source?.name || item.source_name || item.clean_url || item.sectionName || item.source || provider).slice(0, 120),
    imageUrl: articleImageUrl(item.urlToImage, item.imageUrl, item.fields?.thumbnail, item.image_url, item.image, item.media, item.media_content, item.enclosure, item.thumbnail, item.thumbnail_url, item.cover_image, item.content?.image, item.content?.thumbnail, item.images),
    publishedAt, category: String(item.category || item.sectionName || category || "daily").toLowerCase(), provider,
    ...(readerParagraphs.length ? { readerParagraphs } : {}),
  };
}
async function enrichArticleImages(articles) {
  const candidates = articles.filter((article) => !article.imageUrl);
  await Promise.all(candidates.map(async (article) => {
    try {
      const target = safeImageTarget(article.url);
      if (!target || target.protocol !== "https:") return;
      const response = await fetch(target.toString(), { headers: { accept: "text/html,application/xhtml+xml", "user-agent": "StuTor Article Preview/1.0" }, signal: AbortSignal.timeout(1800) });
      if (!response.ok) return;
      const html = (await response.text()).slice(0, 250_000);
      const imageUrl = articleMetaImageUrl(html, target.toString(), (value) => Boolean(safeImageTarget(value)));
      if (imageUrl) article.imageUrl = articleImageUrl(imageUrl);
    } catch { /* publisher image enrichment is best effort */ }
  }));
  return articles;
}
function articleBodyCandidates(html) {
  const source = String(html || "");
  return [
    source.match(/<section\b[^>]*class=["'][^"']*release-body[^"']*["'][^>]*>([\s\S]*?)(?=<div\b[^>]*class=["'][^"']*releaseList-section)/i)?.[1],
    source.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1],
    source.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1],
    source.match(/<(?:div|section)\b[^>]*(?:itemprop=["']articleBody["']|class=["'][^"']*(?:article-body|article_body|story-body|story__body|entry-content|post-content|article-content|release-body|release-content)[^"']*)[^>]*>([\s\S]*?)<\/(?:div|section)>/i)?.[1],
  ].filter(Boolean);
}

async function getArticleReader(request) {
  const target = String(new URL(request.url).searchParams.get("url") || "").trim();
  const parsed = safeImageTarget(target);
  if (!parsed || parsed.protocol !== "https:") return json({ error: "A public HTTPS article URL is required." }, 400);
  let response;
  try {
    response = await fetch(parsed.toString(), { headers: { accept: "text/html,application/xhtml+xml", "user-agent": "StuTor Reader/1.0" }, signal: AbortSignal.timeout(10_000) });
  } catch {
    return json({ code: "publisher_unavailable", error: "The publisher could not be reached right now." }, 502);
  }
  if (!response.ok) {
    const denied = [401, 402, 403, 404, 410, 451].includes(response.status);
    return json({ code: denied ? "full_text_unavailable" : "publisher_unavailable", error: denied ? "The publisher did not provide readable full text." : "The publisher could not be reached right now." }, denied ? 403 : 502);
  }
  if (Number(response.headers.get("content-length") || 0) > 8 * 1024 * 1024) return json({ error: "The publisher page is too large to extract safely." }, 413);
  const html = (await response.text()).slice(0, 8 * 1024 * 1024);
  const title = articleText(html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)?.[1] || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) || "Article";
  const imageUrl = articleImageUrl(articleMetaImageUrl(html, parsed.toString(), (value) => Boolean(safeImageTarget(value))));
  const readableHtml = html.replace(/<(script|style|noscript|iframe|svg|canvas|template|form|nav|footer|header)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const restricted = publisherDeclaresRestrictedArticle(html);
  const structured = restricted ? [] : structuredArticleParagraphs(html);
  const targetedParagraphs = articleBodyCandidates(readableHtml).flatMap((candidate) => articleParagraphs(candidate));
  const htmlParagraphs = restricted ? [] : (targetedParagraphs.length ? targetedParagraphs : articleParagraphs(readableHtml))
    .filter((paragraph, index, values) => values.indexOf(paragraph) === index);
  const paragraphs = restricted ? [] : structured.length ? structured : htmlParagraphs;
  if (!paragraphs.length) return json({ code: "full_text_unavailable", error: restricted ? "The publisher marks this story as subscriber-only." : "The publisher page has no readable article text." }, 200);
  return json({ title, sourceUrl: parsed.toString(), imageUrl, paragraphs });
}
async function translateArticleChunk(text, language) {
  const endpoints = [
    { endpoint: "https://clients5.google.com/translate_a/t", client: "dict-chrome-ex" },
    { endpoint: "https://translate.googleapis.com/translate_a/single", client: "gtx" },
    { endpoint: "https://translate.google.com/translate_a/single", client: "gtx" },
  ];
  const failures = [];
  for (const provider of endpoints) {
    const url = new URL(provider.endpoint);
    const params = { client: provider.client, sl: "en", tl: language, q: text };
    if (provider.client === "gtx") params.dt = "t";
    url.search = new URLSearchParams(params).toString();
    try {
      const response = await fetch(url.toString(), {
        headers: { accept: "application/json,text/plain,*/*", "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36" },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        failures.push(`${url.hostname}:${response.status}`);
        continue;
      }
      const translated = parseGoogleTranslationResponse(await response.json());
      if (translated) return translated;
      failures.push(`${url.hostname}:no-text`);
    } catch {
      failures.push(`${url.hostname}:network`);
    }
  }
  throw new Error(`Google Translate unavailable (${failures.join(",") || "no-provider-response"}).`);
}
async function getArticleTranslation(request) {
  const url = new URL(request.url);
  let language = ""; let text = "";
  if (request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "A valid JSON translation request is required." }, 400); }
    language = String(body?.language || "").toLowerCase().slice(0, 12);
    text = String(body?.text || "").trim();
  } else {
    language = String(url.searchParams.get("language") || "").toLowerCase().slice(0, 12);
    text = String(url.searchParams.get("text") || "").trim();
  }
  if (!/^[a-z]{2,3}(?:-[a-z]{2,4})?$/.test(language) || !text) return json({ error: "A valid target language and text are required." }, 400);
  if (text.length > 40000) return json({ error: "This story is too long to translate in one request. Try a shorter article." }, 413);
  const chunks = splitArticleTranslationText(text);
  if (!chunks.length) return json({ error: "A valid target language and text are required." }, 400);
  const translated = [];
  for (let index = 0; index < chunks.length; index += 4) {
    const batch = await Promise.all(chunks.slice(index, index + 4).map((chunk) => translateArticleChunk(chunk, language)));
    translated.push(...batch);
  }
  return json({ translated: translated.join("\n\n") });
}
async function fetchGuardian(key, category, query, limit) {
  const params = new URLSearchParams({ "api-key": key, "order-by": "newest", "page-size": String(Math.min(limit, 50)), "show-fields": "trailText,thumbnail,body" });
  const section = articleCategoryQuery(category); if (section) params.set("section", section); if (query) params.set("q", query);
  const response = await fetch(`https://content.guardianapis.com/search?${params}`, { signal: AbortSignal.timeout(8_000) }); if (!response.ok) throw new Error(`Guardian returned ${response.status}`);
  const body = await response.json(); return (body.response?.results || []).map((item) => normalizeArticle("guardian", item, category)).filter(Boolean);
}
async function fetchGNews(key, category, query, limit) {
  const params = new URLSearchParams({ token: key, lang: "en", max: String(Math.min(limit, 10)), sortby: "publishedAt" });
  params.set("q", query || articleCategoryQuery(category) || "latest news");
  const response = await fetch(`https://gnews.io/api/v4/search?${params}`, { signal: AbortSignal.timeout(8_000) }); if (!response.ok) throw new Error(`GNews returned ${response.status}`);
  const body = await response.json(); return (body.articles || []).map((item) => normalizeArticle("gnews", item, category)).filter(Boolean);
}
async function fetchNewsApi(key, category, query, limit) {
  const params = new URLSearchParams({ apiKey: key, language: "en", pageSize: String(Math.min(limit, 20)), sortBy: "publishedAt", q: query || articleCategoryQuery(category) || "latest news" });
  const response = await fetch(`https://newsapi.org/v2/everything?${params}`, { signal: AbortSignal.timeout(8_000) }); if (!response.ok) throw new Error(`NewsAPI returned ${response.status}`);
  const body = await response.json(); return (body.articles || []).map((item) => normalizeArticle("newsapi", item, category)).filter(Boolean);
}
async function fetchNewsData(key, category, query, limit) {
  const params = new URLSearchParams({ apikey: key, language: "en", size: String(Math.min(limit, 10)) });
  if (query) params.set("q", query); else if (articleCategoryQuery(category)) params.set("category", articleCategoryQuery(category));
  const response = await fetch(`https://newsdata.io/api/1/latest?${params}`, { signal: AbortSignal.timeout(8_000) }); if (!response.ok) throw new Error(`NewsData.io returned ${response.status}`);
  const body = await response.json(); return (body.results || []).map((item) => normalizeArticle("newsdata", item, category)).filter(Boolean);
}
async function fetchNewsCatcher(key, category, query, limit) {
  const params = new URLSearchParams({ q: query || `${articleCategoryQuery(category) || "latest"} news`, languages: "en", limit: String(Math.min(limit, 50)), sort_by: "published_at", search_window: "7d", collapse: "diverse" });
  const response = await fetch(`https://api.newscatcherapi.com/news-api/search?${params}`, { headers: { "x-api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(8_000) }); if (!response.ok) throw new Error(`NewsCatcher returned ${response.status}`);
  const body = await response.json(); return (body.results || []).map((item) => normalizeArticle("newscatcher", item, category)).filter(Boolean);
}
async function fetchCurrents(key, category, query, limit) {
  const endpoint = query ? "search" : "latest-news";
  const params = new URLSearchParams({ language: "en", page_size: String(Math.min(limit, 20)) });
  if (query) params.set("keywords", query); else if (articleCategoryQuery(category)) params.set("category", articleCategoryQuery(category));
  const response = await fetch(`https://api.currentsapi.services/v1/${endpoint}?${params}`, { headers: { authorization: `Bearer ${key}`, accept: "application/json" }, signal: AbortSignal.timeout(8_000) }); if (!response.ok) throw new Error(`Currents API returned ${response.status}`);
  const body = await response.json(); return (body.news || body.articles || []).map((item) => normalizeArticle("currents", item, category)).filter(Boolean);
}
function articleCacheHeaders(stale = false) {
  return { "cache-control": stale ? "private, max-age=5, stale-while-revalidate=60" : "private, max-age=30" };
}

function refreshArticleCache(cacheKey, category, providerQuery, limit, env, ctx) {
  const active = articleRefreshes.get(cacheKey);
  if (active) return active;
  const refresh = (async () => {
    const providers = [["guardian", articleKeys(env.GUARDIAN_API_KEYS), fetchGuardian], ["newsdata", articleKeys(env.NEWSDATA_API_KEYS), fetchNewsData], ["newscatcher", articleKeys(env.NEWSCATCHER_API_KEYS), fetchNewsCatcher], ["currents", articleKeys(env.CURRENTS_API_KEYS), fetchCurrents], ["gnews", articleKeys(env.GNEWS_API_KEYS), fetchGNews], ["newsapi", articleKeys(env.NEWSAPI_KEYS), fetchNewsApi]];
    const results = await Promise.all(providers.map(async ([name, keys, fetcher]) => { for (const key of keys) { try { const articles = await fetcher(key, category, providerQuery, Math.max(limit, 10)); if (articles.length) return { name, articles }; } catch { /* try the next key for this provider */ } } return { name, articles: [] }; }));
    const candidateArticles = results.flatMap((result) => result.articles);
    const articles = selectArticleFeed(candidateArticles, limit);
    await enrichArticleImages(articles);
    if (!articles.length) return undefined;
    const payload = { articles, providers: results.filter((result) => result.articles.length).map((result) => result.name) };
    const fetchedAt = Date.now();
    await env.CHAT_DB.prepare("INSERT OR REPLACE INTO article_cache(cache_key,payload_json,fetched_at,expires_at) VALUES(?1,?2,?3,?4)").bind(cacheKey, JSON.stringify(payload), fetchedAt, fetchedAt + ARTICLE_CACHE_TTL_MS).run();
    ctx?.waitUntil?.(env.CHAT_DB.prepare("DELETE FROM article_cache WHERE expires_at<?1").bind(fetchedAt - 24 * 60 * 60 * 1000).run());
    return { payload, fetchedAt };
  })();
  articleRefreshes.set(cacheKey, refresh);
  refresh.then(() => { if (articleRefreshes.get(cacheKey) === refresh) articleRefreshes.delete(cacheKey); }, () => { if (articleRefreshes.get(cacheKey) === refresh) articleRefreshes.delete(cacheKey); });
  return refresh;
}

async function getArticles(request, env, ctx) {
  const url = new URL(request.url); const category = String(url.searchParams.get("category") || "all").toLowerCase(); const interests = [...new Set(String(url.searchParams.get("interests") || "").split(",").map((value) => value.trim().toLowerCase()).filter((value) => articleCategoryQuery(value)))].slice(0, 6); const query = String(url.searchParams.get("q") || "").trim().slice(0, 120); const interestQuery = interests.map(articleCategoryQuery).join(" OR "); const providerQuery = query || interestQuery; const limit = Math.max(1, Math.min(40, Number(url.searchParams.get("limit") || 24))); const cacheKey = `v10:${category}:${interests.join(",")}:${query.toLowerCase()}:${limit}`;
  const cached = await env.CHAT_DB.prepare("SELECT payload_json,fetched_at,expires_at FROM article_cache WHERE cache_key=?1").bind(cacheKey).first();
  const cachedPayload = cached ? parseJson(cached.payload_json, { articles: [], providers: [] }) : undefined;
  if (cached && Number(cached.expires_at) > Date.now()) return json({ ...cachedPayload, cachedAt: new Date(Number(cached.fetched_at)).toISOString() }, 200, articleCacheHeaders());
  if (cached && cachedPayload) {
    ctx?.waitUntil?.(refreshArticleCache(cacheKey, category, providerQuery, limit, env, ctx).catch(() => undefined));
    return json({ ...cachedPayload, cachedAt: new Date(Number(cached.fetched_at)).toISOString(), stale: true }, 200, articleCacheHeaders(true));
  }
  const refreshed = await refreshArticleCache(cacheKey, category, providerQuery, limit, env, ctx);
  if (refreshed) return json({ ...refreshed.payload, cachedAt: new Date(refreshed.fetchedAt).toISOString() }, 200, articleCacheHeaders());
  return json({ error: "No article provider is configured or available. Add licensed provider keys to the Cloudflare Worker secrets." }, 503);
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
    mentions: row.mentions_json ? parseJson(row.mentions_json, []) : undefined,
    reactions: row.reactions_json ? parseJson(row.reactions_json, {}) : undefined,
    readBy,
    deletedFor: row.deletedFor || {},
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
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, participant_a TEXT NOT NULL, participant_b TEXT NOT NULL, updated_at INTEGER NOT NULL, participant_a_unique TEXT, participant_b_unique TEXT)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, sender_uid TEXT NOT NULL, sender_unique_id TEXT NOT NULL, sender_name TEXT NOT NULL, text TEXT NOT NULL, sent_at TEXT NOT NULL, created_at INTEGER NOT NULL, attachment_json TEXT, reply_to TEXT, forwarded INTEGER NOT NULL DEFAULT 0, delivered_at INTEGER, unsent INTEGER NOT NULL DEFAULT 0, reactions_json TEXT, deleted_for_json TEXT NOT NULL DEFAULT '{}', expires_at INTEGER NOT NULL, FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS presence (conversation_id TEXT NOT NULL, uid TEXT NOT NULL, unique_id TEXT NOT NULL, name TEXT NOT NULL, expires_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (conversation_id, uid), FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS idx_messages_conversation_created ON messages(conversation_id, created_at)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS idx_conversations_participant_a ON conversations(participant_a)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS idx_conversations_participant_b ON conversations(participant_b)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS idx_presence_conversation_expiry ON presence(conversation_id, expires_at)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_by_uid TEXT NOT NULL, created_by_unique_id TEXT NOT NULL, members_json TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_group_invites (token TEXT PRIMARY KEY, group_id TEXT NOT NULL, created_by_uid TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS chat_group_invites_group ON chat_group_invites(group_id, expires_at)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS chat_groups_updated_at ON chat_groups(updated_at DESC)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_group_messages (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, sender_uid TEXT NOT NULL, sender_unique_id TEXT NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, sent_at TEXT NOT NULL, created_at INTEGER NOT NULL, attachment_json TEXT, reply_to TEXT, forwarded INTEGER NOT NULL DEFAULT 0, delivered_at INTEGER, unsent INTEGER NOT NULL DEFAULT 0, reactions_json TEXT, expires_at INTEGER NOT NULL, mentions_json TEXT)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS chat_group_messages_group_created ON chat_group_messages(group_id, created_at DESC)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_group_message_reads (group_id TEXT NOT NULL, message_id TEXT NOT NULL, uid TEXT NOT NULL, read_at INTEGER NOT NULL, PRIMARY KEY (message_id, uid))"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS chat_group_message_reads_group ON chat_group_message_reads(group_id, message_id)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_group_typing (group_id TEXT NOT NULL, uid TEXT NOT NULL, unique_id TEXT NOT NULL, name TEXT NOT NULL, expires_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (group_id, uid))"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS chat_socket_tickets (token_hash TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, uid TEXT NOT NULL, expires_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS chat_socket_tickets_expiry ON chat_socket_tickets(expires_at)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS article_cache (cache_key TEXT PRIMARY KEY, payload_json TEXT NOT NULL, fetched_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS article_cache_expiry ON article_cache(expires_at)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS push_subscriptions (device_id TEXT PRIMARY KEY, uid TEXT NOT NULL, token TEXT NOT NULL, article_enabled INTEGER NOT NULL DEFAULT 1, article_sound INTEGER NOT NULL DEFAULT 1, quiet_enabled INTEGER NOT NULL DEFAULT 0, quiet_start TEXT NOT NULL DEFAULT '22:00', quiet_end TEXT NOT NULL DEFAULT '07:00', timezone TEXT, timezone_offset INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, message_enabled INTEGER NOT NULL DEFAULT 1, message_sound INTEGER NOT NULL DEFAULT 1, connection_enabled INTEGER NOT NULL DEFAULT 1, connection_sound INTEGER NOT NULL DEFAULT 1, schedule_enabled INTEGER NOT NULL DEFAULT 1, schedule_sound INTEGER NOT NULL DEFAULT 1, tutor_notice_enabled INTEGER NOT NULL DEFAULT 1, mute_map_json TEXT NOT NULL DEFAULT '{}')"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS push_subscriptions_uid ON push_subscriptions(uid)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS push_presence (uid TEXT PRIMARY KEY, active INTEGER NOT NULL, foreground_thread_id TEXT, expires_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS article_notification_state (state_key TEXT PRIMARY KEY, latest_id TEXT, updated_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS article_notification_sent (device_id TEXT NOT NULL, article_id TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY (device_id, article_id))"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS article_notification_sent_expiry ON article_notification_sent(sent_at)"),
        env.CHAT_DB.prepare("CREATE TABLE IF NOT EXISTS internal_push_deliveries (event_id TEXT PRIMARY KEY, status TEXT NOT NULL, updated_at INTEGER NOT NULL)"),
        env.CHAT_DB.prepare("CREATE INDEX IF NOT EXISTS internal_push_deliveries_expiry ON internal_push_deliveries(updated_at)"),
      ]);
      await env.CHAT_DB.prepare("ALTER TABLE messages ADD COLUMN deleted_for_json TEXT NOT NULL DEFAULT '{}'").run().catch(() => undefined);
      await env.CHAT_DB.prepare("ALTER TABLE messages ADD COLUMN reactions_json TEXT").run().catch(() => undefined);
      await env.CHAT_DB.prepare("ALTER TABLE conversations ADD COLUMN participant_a_unique TEXT").run().catch(() => undefined);
      await env.CHAT_DB.prepare("ALTER TABLE conversations ADD COLUMN participant_b_unique TEXT").run().catch(() => undefined);
      await env.CHAT_DB.prepare("ALTER TABLE chat_groups ADD COLUMN avatar_uri TEXT").run().catch(() => undefined);
      for (const column of [
        "message_enabled INTEGER NOT NULL DEFAULT 1",
        "message_sound INTEGER NOT NULL DEFAULT 1",
        "connection_enabled INTEGER NOT NULL DEFAULT 1",
        "connection_sound INTEGER NOT NULL DEFAULT 1",
        "schedule_enabled INTEGER NOT NULL DEFAULT 1",
        "schedule_sound INTEGER NOT NULL DEFAULT 1",
        "tutor_notice_enabled INTEGER NOT NULL DEFAULT 1",
        "mute_map_json TEXT NOT NULL DEFAULT '{}'",
      ]) await env.CHAT_DB.prepare(`ALTER TABLE push_subscriptions ADD COLUMN ${column}`).run().catch(() => undefined);
      const columns = await env.CHAT_DB.prepare("PRAGMA table_info(chat_group_messages)").all();
      if (!(columns.results || []).some((column) => column.name === "reactions_json")) {
        await env.CHAT_DB.prepare("ALTER TABLE chat_group_messages ADD COLUMN reactions_json TEXT").run();
      }
      if (!(columns.results || []).some((column) => column.name === "mentions_json")) {
        await env.CHAT_DB.prepare("ALTER TABLE chat_group_messages ADD COLUMN mentions_json TEXT").run();
      }
    })().catch((error) => { schemaPromise = undefined; throw error; });
  }
  await schemaPromise;
}

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid JWT encoding.");
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function decodeJwtJson(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function loadFirebaseJwks(forceRefresh = false) {
  if (!forceRefresh && firebaseJwks.length && Date.now() < firebaseJwksExpiresAt) return firebaseJwks;
  if (firebaseJwksPromise) return firebaseJwksPromise;
  firebaseJwksPromise = (async () => {
    let response;
    let payload;
    try {
      response = await fetch(FIREBASE_JWKS_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(3_000) });
      if (!response.ok) throw new FirebaseJwksUnavailable("Firebase signing keys are unavailable.");
      payload = await response.json();
    } catch (error) {
      if (error instanceof FirebaseJwksUnavailable) throw error;
      throw new FirebaseJwksUnavailable("Firebase signing keys could not be reached.");
    }
    const keys = Array.isArray(payload?.keys) ? payload.keys.filter((key) => key?.kty === "RSA" && typeof key.kid === "string" && typeof key.n === "string" && typeof key.e === "string") : [];
    if (!keys.length) throw new FirebaseJwksUnavailable("Firebase signing keys are invalid.");
    const maxAge = Number(response.headers.get("cache-control")?.match(/max-age=(\d+)/i)?.[1] || 300);
    firebaseJwks = keys;
    firebaseJwksExpiresAt = Date.now() + Math.max(60_000, Math.min(maxAge * 1_000, 24 * 60 * 60_000));
    return keys;
  })();
  try { return await firebaseJwksPromise; }
  finally { firebaseJwksPromise = undefined; }
}

async function firebaseSigningKey(kid) {
  let keys = await loadFirebaseJwks();
  let jwk = keys.find((key) => key.kid === kid);
  if (!jwk) {
    keys = await loadFirebaseJwks(true);
    jwk = keys.find((key) => key.kid === kid);
  }
  if (!jwk) throw new Error("Firebase signing key was not found.");
  const cacheKey = `${jwk.kid}:${jwk.n}:${jwk.e}`;
  let key = firebaseCryptoKeys.get(cacheKey);
  if (!key) {
    key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    firebaseCryptoKeys.set(cacheKey, key);
    if (firebaseCryptoKeys.size > 4) firebaseCryptoKeys.delete(firebaseCryptoKeys.keys().next().value);
  }
  return { key, cacheKey };
}

async function verifyFirebaseIdToken(token, projectId) {
  if (token.length > 8_192) throw new Error("Firebase ID token is too long.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Firebase ID token is malformed.");
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeJwtJson(headerPart);
  const claims = decodeJwtJson(payloadPart);
  if (header?.alg !== "RS256" || typeof header.kid !== "string" || !projectId) throw new Error("Firebase ID token header is invalid.");
  const now = Math.floor(Date.now() / 1_000);
  if (claims?.iss !== `https://securetoken.google.com/${projectId}`
    || claims?.aud !== projectId
    || typeof claims.sub !== "string"
    || !claims.sub
    || claims.sub.length > 128
    || !Number.isFinite(claims.exp)
    || !Number.isFinite(claims.iat)
    || claims.exp <= now
    || claims.iat > now + 300
    || (Number.isFinite(claims.nbf) && claims.nbf > now + 300)
    || (Number.isFinite(claims.auth_time) && claims.auth_time > now + 300)
    || (typeof claims.user_id === "string" && claims.user_id !== claims.sub)) throw new Error("Firebase ID token claims are invalid.");
  const { key } = await firebaseSigningKey(header.kid);
  const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decodeBase64Url(signaturePart), signed)) throw new Error("Firebase ID token signature is invalid.");
  return typeof claims.user_id === "string" ? claims.user_id : claims.sub;
}

async function firebaseUid(request, env) {
  const authorization = request.headers.get("authorization") || (new URL(request.url).searchParams.get("token") ? `Bearer ${new URL(request.url).searchParams.get("token")}` : "");
  if (!authorization.startsWith("Bearer ")) return null;
  const token = authorization.slice(7);
  const projectId = env.FIREBASE_PROJECT_ID || "stutor26-d6ae0";
  try { return await verifyFirebaseIdToken(token, projectId); }
  catch (error) {
    if (!(error instanceof FirebaseJwksUnavailable)) return null;
    // Keep Firebase's authoritative verifier as a bounded recovery path if
    // Google's signing keys are temporarily unreachable or rotating.
    try {
      const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY || "")}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken: token }),
        signal: AbortSignal.timeout(3_000),
      });
      if (!response.ok) return null;
      const payload = await response.json();
      return payload.users?.[0]?.localId || null;
    } catch { return null; }
  }
}

function firebaseAuthorization(request) {
  const authorization = request.headers.get("authorization") || (new URL(request.url).searchParams.get("token") ? `Bearer ${new URL(request.url).searchParams.get("token")}` : "");
  return authorization.startsWith("Bearer ") ? authorization : "";
}

async function hasFirestoreBlock(request, env, ownerUid, blockedUid, blockedUniqueId) {
  if (!ownerUid || !blockedUid || !blockedUniqueId) throw new Error("Block-check identity is incomplete.");
  const projectId = env.FIREBASE_PROJECT_ID || "stutor26-d6ae0";
  const response = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`, {
    method: "POST",
    headers: { authorization: firebaseAuthorization(request), "content-type": "application/json" },
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: "stutorBlocks" }],
      where: { compositeFilter: { op: "AND", filters: [
        { fieldFilter: { field: { fieldPath: "ownerUid" }, op: "EQUAL", value: { stringValue: ownerUid } } },
        { fieldFilter: { field: { fieldPath: "blockedUid" }, op: "EQUAL", value: { stringValue: blockedUid } } },
        { fieldFilter: { field: { fieldPath: "blockedUniqueId" }, op: "EQUAL", value: { stringValue: String(blockedUniqueId).trim().toUpperCase() } } },
      ] } },
      limit: 1,
    } }),
    signal: AbortSignal.timeout(3_000),
  });
  if (!response.ok) throw new Error(`Block status could not be verified (${response.status}).`);
  const rows = await response.json();
  return Array.isArray(rows) && rows.some((row) => Boolean(row?.document));
}

async function isBlockedRelationship(request, env, conversation) {
  if (!conversation?.participant_a || !conversation?.participant_b || !conversation?.participant_a_unique || !conversation?.participant_b_unique) return null;
  try {
    const [first, second] = await Promise.all([
      hasFirestoreBlock(request, env, conversation.participant_a, conversation.participant_b, conversation.participant_b_unique),
      hasFirestoreBlock(request, env, conversation.participant_b, conversation.participant_a, conversation.participant_a_unique),
    ]);
    return first || second;
  } catch {
    return null;
  }
}

const CHAT_SOCKET_TICKET_TTL_MS = 60_000;
function randomTicket() {
  const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function digestTicket(ticket) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function broadcastChatRoom(env, conversationId, event) {
  if (!env.CHAT_ROOMS) return;
  try {
    const room = env.CHAT_ROOMS.get(env.CHAT_ROOMS.idFromName(conversationId));
    await room.fetch(new Request("https://chat-room.internal/broadcast", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(event) }));
  } catch { /* HTTP/D1 remains the source of truth when realtime is unavailable. */ }
}
function inboxObjectName(uid) { return `inbox:${uid}`; }
async function broadcastInboxEvent(env, recipientUids, event) {
  if (!env.CHAT_ROOMS) return;
  const recipients = [...new Set(recipientUids.filter((uid) => typeof uid === "string" && uid))];
  await Promise.all(recipients.map(async (uid) => {
    try {
      const room = env.CHAT_ROOMS.get(env.CHAT_ROOMS.idFromName(inboxObjectName(uid)));
      await room.fetch(new Request("https://chat-room.internal/broadcast", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(event) }));
    } catch { /* D1 remains authoritative when an inbox socket is unavailable. */ }
  }));
}
function messagePushApiUrl(env) {
  return String(env.MESSAGE_PUSH_API_URL || env.STUTOR_API_BASE_URL || "https://stutor-3aup6e5u.manus.space").replace(/\/$/, "") + "/api/notifications/message-push";
}
async function relayCommittedMessagePush(request, env, conversationId, messageId, type, connectionId) {
  const authorization = firebaseAuthorization(request);
  if (!authorization) return;
  const body = { conversationId, messageId, type, ...(type === "direct" && connectionId ? { connectionId } : {}) };
  await fetch(messagePushApiUrl(env), {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => undefined);
}
async function fanoutAfterCommit(ctx, task) {
  const safeTask = Promise.resolve(task).catch(() => undefined);
  if (ctx && typeof ctx.waitUntil === "function") { ctx.waitUntil(safeTask); return; }
  await safeTask;
}
async function issueInboxSocketTicket(env, uid) {
  if (!env.CHAT_ROOMS) return json({ error: "realtime unavailable" }, 503);
  const ticket = randomTicket();
  const expiresAt = Date.now() + CHAT_SOCKET_TICKET_TTL_MS;
  await env.CHAT_DB.prepare("INSERT INTO chat_socket_tickets(token_hash,conversation_id,uid,expires_at) VALUES(?1,?2,?3,?4)").bind(await digestTicket(ticket), inboxObjectName(uid), uid, expiresAt).run();
  return json({ ticket, expiresAt });
}
async function handleInboxSocket(request, env, url) {
  if (request.method !== "GET" || request.headers.get("Upgrade") !== "websocket") return json({ error: "websocket upgrade required" }, 426);
  if (!env.CHAT_ROOMS) return json({ error: "realtime unavailable" }, 503);
  const ticket = url.searchParams.get("ticket") || "";
  if (!/^[a-f0-9]{64}$/.test(ticket)) return json({ error: "invalid or expired socket ticket" }, 403);
  await ensureSchema(env);
  const tokenHash = await digestTicket(ticket);
  const row = await env.CHAT_DB.prepare("SELECT uid,conversation_id AS conversationId FROM chat_socket_tickets WHERE token_hash=?1 AND expires_at>?2").bind(tokenHash, Date.now()).first();
  if (!row?.uid || row.conversationId !== inboxObjectName(row.uid)) return json({ error: "invalid or expired socket ticket" }, 403);
  const consumed = await env.CHAT_DB.prepare("DELETE FROM chat_socket_tickets WHERE token_hash=?1 AND conversation_id=?2 AND uid=?3 AND expires_at>?4 RETURNING uid,conversation_id AS conversationId").bind(tokenHash, row.conversationId, row.uid, Date.now()).first();
  if (!consumed?.uid || consumed.conversationId !== inboxObjectName(consumed.uid)) return json({ error: "socket ticket already used or expired" }, 403);
  const room = env.CHAT_ROOMS.get(env.CHAT_ROOMS.idFromName(inboxObjectName(consumed.uid)));
  const roomUrl = new URL("https://chat-room.internal/socket"); roomUrl.searchParams.set("uid", consumed.uid);
  return room.fetch(new Request(roomUrl, request));
}
async function handleChatSocket(request, env, conversationId, url) {
  if (request.method !== "GET" || request.headers.get("Upgrade") !== "websocket") return json({ error: "websocket upgrade required" }, 426);
  if (!env.CHAT_ROOMS) return json({ error: "realtime unavailable" }, 503);
  const ticket = url.searchParams.get("ticket") || "";
  if (!/^[a-f0-9]{64}$/.test(ticket)) return json({ error: "invalid or expired socket ticket" }, 403);
  await ensureSchema(env);
  const tokenHash = await digestTicket(ticket); const now = Date.now();
  const row = await env.CHAT_DB.prepare("SELECT uid FROM chat_socket_tickets WHERE token_hash=?1 AND conversation_id=?2 AND expires_at>?3").bind(tokenHash, conversationId, now).first();
  if (!row?.uid) return json({ error: "invalid or expired socket ticket" }, 403);
  const conversation = await env.CHAT_DB.prepare("SELECT * FROM conversations WHERE id=?1").bind(conversationId).first();
  if (!conversation || (conversation.participant_a !== row.uid && conversation.participant_b !== row.uid)) {
    await env.CHAT_DB.prepare("DELETE FROM chat_socket_tickets WHERE token_hash=?1").bind(tokenHash).run();
    return json({ error: "forbidden" }, 403);
  }
  const consumed = await env.CHAT_DB.prepare("DELETE FROM chat_socket_tickets WHERE token_hash=?1 AND conversation_id=?2 AND uid=?3 AND expires_at>?4 RETURNING uid").bind(tokenHash, conversationId, row.uid, now).first();
  if (!consumed?.uid) return json({ error: "socket ticket already used or expired" }, 403);
  const room = env.CHAT_ROOMS.get(env.CHAT_ROOMS.idFromName(conversationId));
  const roomUrl = new URL("https://chat-room.internal/socket"); roomUrl.searchParams.set("uid", row.uid);
  return room.fetch(new Request(roomUrl, request));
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

async function revokeGroupTypingPresence(env, groupId, memberUid) {
  if (memberUid) {
    await env.CHAT_DB.prepare("DELETE FROM chat_group_typing WHERE group_id=?1 AND uid=?2").bind(groupId, memberUid).run();
  } else {
    await env.CHAT_DB.prepare("DELETE FROM chat_group_typing WHERE group_id=?1").bind(groupId).run();
  }
  if (!env.GROUP_PRESENCE) return;
  const presence = env.GROUP_PRESENCE.get(env.GROUP_PRESENCE.idFromName(groupId));
  const path = memberUid ? "/revoke" : "/revoke-all";
  const response = await presence.fetch(new Request(`https://presence.internal${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(memberUid ? { uid: memberUid } : {}),
  }));
  if (!response.ok) throw new Error("Group typing presence could not be cleared.");
}

async function handleGroups(request, env, uid, pathname, url, ctx) {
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
    if (members.some((item) => item.uniqueId === member.uniqueId)) return json({ error: "This unique ID already belongs to another group member." }, 409);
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
    const creatorMember = members.find((member) => member.uid === uid);
    if (members.length !== incoming.length || uniqueUids.size !== members.length || uniqueIds.size !== members.length || !creatorMember || creatorMember.uniqueId !== String(creator.uniqueId).toUpperCase()) return json({ error: "Group members must be unique and the creator identity must match the authenticated member." }, 400);
    const now = Date.now();
    const group = { id: `g_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`, name, createdByUid: uid, createdByUniqueId: creatorMember.uniqueId, members, createdAt: now, updatedAt: now, lastMessageAt: now };
    await env.CHAT_DB.prepare("INSERT INTO chat_groups(id,name,created_by_uid,created_by_unique_id,members_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7)").bind(group.id, group.name, group.createdByUid, group.createdByUniqueId, JSON.stringify(group.members), group.createdAt, group.updatedAt).run();
    return json({ group });
  }
  const membersMatch = pathname.match(/^\/v1\/groups\/([^/]+)\/members$/);
  const detailsMatch = pathname.match(/^\/v1\/groups\/([^/]+)$/);
  const messagesMatch = pathname.match(/^\/v1\/groups\/([^/]+)\/messages(?:\/([^/]+))?$/);
  const readMatch = pathname.match(/^\/v1\/groups\/([^/]+)\/read$/);
  const typingMatch = pathname.match(/^\/v1\/groups\/([^/]+)\/typing$/);
  const presenceMatch = pathname.match(/^\/v1\/groups\/([^/]+)\/presence$/);
  const groupId = decodeURIComponent((membersMatch || detailsMatch || messagesMatch || readMatch || typingMatch || presenceMatch || [])[1] || "");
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
        await revokeGroupTypingPresence(env, groupId);
        await env.CHAT_DB.batch([
          env.CHAT_DB.prepare("DELETE FROM chat_group_message_reads WHERE group_id=?1").bind(groupId),
          env.CHAT_DB.prepare("DELETE FROM chat_group_messages WHERE group_id=?1").bind(groupId),
          env.CHAT_DB.prepare("DELETE FROM chat_groups WHERE id=?1").bind(groupId),
        ]);
        return json({ left: true });
      }
      await revokeGroupTypingPresence(env, groupId, uid);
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
      if (!members.some((member) => member.uid === memberUid)) return json({ error: "Member not found." }, 404);
      const remaining = members.filter((member) => member.uid !== memberUid);
      if (remaining.length < 2) return json({ error: "A group needs at least two members." }, 400);
      await revokeGroupTypingPresence(env, groupId, memberUid);
      const now = Date.now();
      await env.CHAT_DB.prepare("UPDATE chat_groups SET members_json=?1, updated_at=?2 WHERE id=?3").bind(JSON.stringify(remaining), now, groupId).run();
      return json({ group: groupFromRow({ ...group, members_json: JSON.stringify(remaining), updated_at: now }) });
    }
    return json({ error: "unsupported member action" }, 400);
  }

  if (presenceMatch && request.headers.get("Upgrade") === "websocket" && env.GROUP_PRESENCE) {
    const member = members.find((item) => item.uid === uid);
    if (!member) return json({ error: "forbidden" }, 403);
    const id = env.GROUP_PRESENCE.idFromName(groupId);
    const stub = env.GROUP_PRESENCE.get(id);
    const presenceUrl = new URL("https://presence.internal/ws");
    presenceUrl.searchParams.set("uid", uid);
    presenceUrl.searchParams.set("uniqueId", member.uniqueId);
    presenceUrl.searchParams.set("name", member.name);
    return stub.fetch(new Request(presenceUrl, request));
  }

  if (typingMatch && request.method === "GET") {
    const now = Date.now();
    await env.CHAT_DB.prepare("DELETE FROM chat_group_typing WHERE expires_at<=?1").bind(now).run();
    const result = await env.CHAT_DB.prepare("SELECT uid,unique_id AS uniqueId,name,expires_at AS expiresAt FROM chat_group_typing WHERE group_id=?1 AND expires_at>?2").bind(groupId, now).all();
    const memberUids = new Set(members.map((member) => member.uid));
    const typing = (result.results || []).filter((person) => memberUids.has(person.uid) && person.uid !== uid);
    const staleUids = [...new Set((result.results || []).filter((person) => !memberUids.has(person.uid)).map((person) => String(person.uid || "")).filter(Boolean))];
    if (staleUids.length) await env.CHAT_DB.batch(staleUids.map((memberUid) => env.CHAT_DB.prepare("DELETE FROM chat_group_typing WHERE group_id=?1 AND uid=?2").bind(groupId, memberUid)));
    return json({ typing });
  }
  if (typingMatch && request.method === "POST") {
    let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const member = members.find((item) => item.uid === uid);
    if (!member) return json({ error: "forbidden" }, 403);
    if (body.typing) await env.CHAT_DB.prepare("INSERT OR REPLACE INTO chat_group_typing(group_id,uid,unique_id,name,expires_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6)").bind(groupId, uid, member.uniqueId, member.name, Date.now() + GROUP_TYPING_LEASE_MS, Date.now()).run();
    else await env.CHAT_DB.prepare("DELETE FROM chat_group_typing WHERE group_id=?1 AND uid=?2").bind(groupId, uid).run();
    return json({ ok: true });
  }

  if (readMatch && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    const messageIds = Array.isArray(body.messageIds) ? [...new Set(body.messageIds.map(String))].slice(-100) : [];
    const now = Date.now();
    if (messageIds.length) await env.CHAT_DB.batch(messageIds.map((messageId) => env.CHAT_DB.prepare("INSERT OR REPLACE INTO chat_group_message_reads(group_id,message_id,uid,read_at) SELECT group_id,id,?3,?4 FROM chat_group_messages WHERE group_id=?1 AND id=?2 AND sender_uid<>?3").bind(groupId, messageId, uid, now)));
    if (messageIds.length) await fanoutAfterCommit(ctx, broadcastInboxEvent(env, members.filter((member) => member.uid !== uid).map((member) => member.uid), { type: "read", scope: "group", conversationId: groupId, messageId: messageIds[messageIds.length - 1] }));
    return json({ ok: true, marked: messageIds.length });
  }

  if (messagesMatch && !messagesMatch[2] && request.method === "GET") {
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") || 100)));
    const now = Date.now();
    const ids = [...new Set((url.searchParams.get("ids") || "").split(",").map((id) => id.trim()).filter(Boolean))].slice(0, 100);
    let result;
    if (ids.length) {
      const placeholders = ids.map((_, index) => `?${index + 3}`).join(",");
      result = await env.CHAT_DB.prepare(`SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 AND id IN (${placeholders}) ORDER BY created_at ASC,id ASC`).bind(groupId, now, ...ids).all();
    } else {
      const before = Math.max(0, Number(url.searchParams.get("beforeCreatedAt") || 0));
      const beforeId = String(url.searchParams.get("beforeId") || "");
      const after = Math.max(0, Number(url.searchParams.get("afterCreatedAt") || 0));
      const afterId = String(url.searchParams.get("afterId") || "");
      if (before > 0 && beforeId) {
        result = await env.CHAT_DB.prepare("SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 AND (created_at<?3 OR (created_at=?3 AND id<?4)) ORDER BY created_at DESC,id DESC LIMIT ?5").bind(groupId, now, before, beforeId, limit).all();
        result.results = (result.results || []).reverse();
      } else if (after > 0 && afterId) {
        result = await env.CHAT_DB.prepare("SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 AND (created_at>?3 OR (created_at=?3 AND id>?4)) ORDER BY created_at ASC,id ASC LIMIT ?5").bind(groupId, now, after, afterId, limit).all();
      } else if (after > 0) {
        result = await env.CHAT_DB.prepare("SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 AND created_at>=?3 ORDER BY created_at ASC,id ASC LIMIT ?4").bind(groupId, now, after, limit).all();
      } else {
        result = await env.CHAT_DB.prepare("SELECT * FROM chat_group_messages WHERE group_id=?1 AND expires_at>?2 ORDER BY created_at DESC,id DESC LIMIT ?3").bind(groupId, now, limit).all();
        result.results = (result.results || []).reverse();
      }
    }
    return json({ messages: await withGroupReadReceipts(env, result.results || [], groupId) });
  }
  if (messagesMatch && messagesMatch[2] && request.method === "PATCH") {
    const messageId = decodeURIComponent(messagesMatch[2]);
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
    if (typeof body.text === "string") {
      const existing = await env.CHAT_DB.prepare("SELECT sender_uid FROM chat_group_messages WHERE id=?1 AND group_id=?2").bind(messageId, groupId).first();
      if (!existing || existing.sender_uid !== uid) return json({ error: "Only the sender can edit this message." }, 403);
      await env.CHAT_DB.prepare("UPDATE chat_group_messages SET text=?1 WHERE id=?2 AND group_id=?3").bind(body.text.trim().slice(0, 10000), messageId, groupId).run();
      await fanoutAfterCommit(ctx, broadcastInboxEvent(env, members.filter((member) => member.uid !== uid).map((member) => member.uid), { type: "message", scope: "group", conversationId: groupId, messageId }));
      return json({ ok: true });
    }
    const reactions = body.reactions && typeof body.reactions === "object" ? body.reactions : {};
    const sanitized = Object.fromEntries(Object.entries(reactions).slice(0, 8).map(([emoji, ids]) => [String(emoji).slice(0, 8), Array.isArray(ids) ? [...new Set(ids.map(String))].slice(0, 100) : []]));
    await env.CHAT_DB.prepare("UPDATE chat_group_messages SET reactions_json=?1 WHERE id=?2 AND group_id=?3").bind(JSON.stringify(sanitized), messageId, groupId).run();
    await fanoutAfterCommit(ctx, broadcastInboxEvent(env, members.filter((member) => member.uid !== uid).map((member) => member.uid), { type: "message", scope: "group", conversationId: groupId, messageId }));
    return json({ ok: true });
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
    await env.CHAT_DB.prepare("INSERT OR IGNORE INTO chat_group_messages(id,group_id,sender_uid,sender_unique_id,sender,text,sent_at,created_at,attachment_json,reply_to,forwarded,delivered_at,unsent,expires_at,mentions_json) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,NULL,?12,?13,?14)").bind(String(body.messageId), groupId, uid, sender.uniqueId, sender.name, String(body.text || "").slice(0, 10000), String(body.sentAt || new Date(now).toISOString()), now, body.attachment ? JSON.stringify(body.attachment) : null, replyTo, body.forwarded ? 1 : 0, body.unsent ? 1 : 0, now + 2592000000, mentions.length ? JSON.stringify(mentions) : null).run();
    await env.CHAT_DB.prepare("UPDATE chat_groups SET updated_at=?1 WHERE id=?2").bind(now, groupId).run();
    await fanoutAfterCommit(ctx, Promise.all([
      broadcastInboxEvent(env, members.filter((member) => member.uid !== uid).map((member) => member.uid), { type: "message", scope: "group", conversationId: groupId, messageId: String(body.messageId) }),
      relayCommittedMessagePush(request, env, groupId, String(body.messageId), "group"),
    ]));
    return json({ ok: true });
  }
  return json({ error: "method not allowed" }, 405);
}

export class InboxEventsRoomDurableObject {
  constructor(state) { this.state = state; }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/broadcast" && request.method === "POST") {
      const payload = await request.json().catch(() => null);
      if (!payload || !["message", "delivered"].includes(payload.type)) return json({ error: "invalid room event" }, 400);
      const frame = JSON.stringify(payload);
      for (const socket of this.state.getWebSockets()) { try { socket.send(frame); } catch { /* hibernating sockets close independently */ } }
      return json({ ok: true });
    }
    if (url.pathname !== "/socket" || request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const uid = url.searchParams.get("uid") || "";
    if (!uid) return json({ error: "forbidden" }, 403);
    const pair = new WebSocketPair(); const client = pair[0]; const server = pair[1];
    this.state.acceptWebSocket(server); server.serializeAttachment({ uid, connectedAt: Date.now() });
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(socket, message) {
    try { if (String(message) === "ping") socket.send(JSON.stringify({ type: "pong" })); } catch { /* ignore invalid or closed socket */ }
  }
  webSocketClose() {}
  webSocketError() {}
}

const GROUP_TYPING_LEASE_MS = 5_000;

export class GroupPresenceDurableObject {
  state; sockets = new Map();
  constructor(state) { this.state = state; }
  scheduleExpiryAlarm() {
    const nextExpiry = [...this.sockets.values()].map((item) => item.expiresAt).filter((expiresAt) => expiresAt > Date.now()).sort((a, b) => a - b)[0];
    if (nextExpiry && typeof this.state.storage?.setAlarm === "function") void this.state.storage.setAlarm(nextExpiry).catch(() => undefined);
  }
  broadcast() { const now = Date.now(); const typing = [...this.sockets.values()].filter((item) => item.expiresAt > now).map(({ socket, ...person }) => person); const payload = JSON.stringify({ typing }); for (const item of this.sockets.values()) { try { item.socket.send(payload); } catch {} } this.scheduleExpiryAlarm(); }
  async alarm() { const now = Date.now(); let changed = false; for (const [, item] of this.sockets) { if (item.expiresAt > 0 && item.expiresAt <= now) { item.expiresAt = 0; changed = true; } } if (changed) this.broadcast(); else this.scheduleExpiryAlarm(); }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/revoke-all" && request.method === "POST") {
      const sockets = [...this.sockets.values()];
      this.sockets.clear();
      for (const item of sockets) { try { item.socket.close(4003, "group membership changed"); } catch {} }
      this.broadcast();
      return json({ ok: true, revoked: sockets.length });
    }
    if (url.pathname === "/revoke" && request.method === "POST") {
      let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
      const uid = String(body.uid || "");
      if (!uid) return json({ error: "uid required" }, 400);
      const item = this.sockets.get(uid);
      if (item) {
        this.sockets.delete(uid);
        try { item.socket.close(4003, "group membership changed"); } catch {}
        this.broadcast();
      }
      return json({ ok: true, revoked: Boolean(item) });
    }
    if (url.pathname !== "/ws" || request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const pair = new WebSocketPair(); const client = pair[0]; const server = pair[1];
    const uid = url.searchParams.get("uid") || ""; const uniqueId = url.searchParams.get("uniqueId") || ""; const name = url.searchParams.get("name") || "StuTor user";
    server.accept(); const record = { socket: server, uid, uniqueId, name, expiresAt: 0 }; this.sockets.set(uid, record);
    server.addEventListener("message", (event) => { try { const body = JSON.parse(String(event.data)); record.expiresAt = body.typing ? Date.now() + GROUP_TYPING_LEASE_MS : 0; this.broadcast(); } catch {} });
    server.addEventListener("close", () => { if (this.sockets.get(uid)?.socket === server) { this.sockets.delete(uid); this.broadcast(); } });
    this.broadcast(); return new Response(null, { status: 101, webSocket: client });
  }
}

function validExpoToken(value) { return typeof value === "string" && /^ExponentPushToken\[[^\]\r\n]{1,220}\]$/.test(value) && value.length <= 256; }
function validClock(value) { return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
function validDeviceId(value) { return typeof value === "string" && /^[a-z0-9-]{12,80}$/i.test(value); }
function quietNow(row, now = new Date()) {
  if (!row.quiet_enabled) return false;
  const local = new Date(now.getTime() - (Number(row.timezone_offset) || 0) * 60000);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const [sh, sm] = String(row.quiet_start).split(":").map(Number); const [eh, em] = String(row.quiet_end).split(":").map(Number);
  const start = sh * 60 + sm; const end = eh * 60 + em;
  return start !== end && (start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end);
}
async function handlePushSubscription(request, env, uid) {
  let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
  if (!validDeviceId(body?.deviceId)) return json({ error: "valid deviceId required" }, 400);
  if (request.method === "DELETE") { await env.CHAT_DB.prepare("DELETE FROM push_subscriptions WHERE device_id=?1 AND uid=?2").bind(body.deviceId, uid).run(); return json({ ok: true }); }
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405);
  const token = body?.token; const start = body?.quietHoursStart || "22:00"; const end = body?.quietHoursEnd || "07:00"; const offset = Number(body?.timezoneOffsetMinutes);
  if (!validExpoToken(token) || !validClock(start) || !validClock(end) || !Number.isInteger(offset) || offset < -840 || offset > 840) return json({ error: "invalid push subscription" }, 400);
  const timezone = typeof body?.timeZone === "string" ? body.timeZone.slice(0, 80) : null;
  const muteMap = body.mutedContactsUntil && typeof body.mutedContactsUntil === "object" && !Array.isArray(body.mutedContactsUntil) ? body.mutedContactsUntil : {};
  const safeMutes = Object.fromEntries(Object.entries(muteMap).filter(([key, value]) => /^[A-Z0-9_-]{1,80}$/i.test(key) && Number.isFinite(value)).slice(0, 100));
  await env.CHAT_DB.prepare("INSERT OR REPLACE INTO push_subscriptions(device_id,uid,token,article_enabled,article_sound,quiet_enabled,quiet_start,quiet_end,timezone,timezone_offset,updated_at,message_enabled,message_sound,connection_enabled,connection_sound,schedule_enabled,schedule_sound,tutor_notice_enabled,mute_map_json) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)").bind(
    body.deviceId, uid, token, body.articleNotificationsEnabled === false ? 0 : 1, body.articleSoundEnabled === false ? 0 : 1,
    body.quietHoursEnabled === true ? 1 : 0, start, end, timezone, offset, Date.now(),
    body.messageNotificationsEnabled === false ? 0 : 1, body.messageSoundEnabled === false ? 0 : 1,
    body.connectionRequestNotificationsEnabled === false ? 0 : 1, body.connectionRequestSoundEnabled === false ? 0 : 1,
    body.scheduleNotificationsEnabled === false ? 0 : 1,
    body.scheduleSoundEnabled === false ? 0 : 1, body.tutorNoticeNotificationsEnabled === false ? 0 : 1, JSON.stringify(safeMutes),
  ).run();
  return json({ ok: true });
}
async function handlePushPresence(request, env, uid) {
  let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
  if (typeof body?.active !== "boolean") return json({ error: "active must be boolean" }, 400);
  const now = Date.now();
  const requestedExpiry = Number(body.expiresAt);
  const expiresAt = body.active ? requestedExpiry : now;
  const thread = body.active && typeof body.foregroundThreadId === "string" && body.foregroundThreadId.length <= 240 ? body.foregroundThreadId : null;
  if (body.active && (!Number.isFinite(expiresAt) || expiresAt < now || expiresAt > now + 180_000)) return json({ error: "invalid presence lease" }, 400);
  await env.CHAT_DB.prepare("INSERT OR REPLACE INTO push_presence(uid,active,foreground_thread_id,expires_at,updated_at) VALUES(?1,?2,?3,?4,?5)").bind(uid, body.active ? 1 : 0, thread, expiresAt, now).run();
  return json({ ok: true });
}
const PRIVATE_PUSH_MAX_SKEW_MS = 5 * 60_000;
function hexBytes(value) {
  if (!/^[a-f0-9]{64}$/.test(value || "")) return null;
  return Uint8Array.from(value.match(/.{2}/g), (byte) => parseInt(byte, 16));
}
async function validPrivatePushSignature(request, rawBody, env) {
  const secret = String(env.STUTOR_PUSH_REGISTRY_SECRET || "");
  const timestamp = request.headers.get("x-stutor-timestamp") || "";
  const signature = request.headers.get("x-stutor-signature") || "";
  const supplied = hexBytes(signature);
  if (secret.length < 32 || !/^\d{10,13}$/.test(timestamp) || !supplied || Math.abs(Date.now() - Number(timestamp)) > PRIVATE_PUSH_MAX_SKEW_MS) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, supplied, new TextEncoder().encode(`${timestamp}.${rawBody}`));
}
export function validPrivatePushEvent(event) {
  if (!event || typeof event !== "object" || Array.isArray(event)) return false;
  if (typeof event.eventId !== "string" || event.eventId.length > 800 || !/^[A-Za-z0-9:_-]{1,800}$/.test(event.eventId)) return false;
  if (!["message", "connection", "tutor_notice", "schedule", "unlock"].includes(event.category)) return false;
  if (typeof event.recipientUid !== "string" || !event.recipientUid || event.recipientUid.length > 128) return false;
  if (event.senderUniqueId !== undefined && (typeof event.senderUniqueId !== "string" || !/^[A-Z0-9_-]{1,80}$/i.test(event.senderUniqueId))) return false;
  if (event.threadId !== undefined && (typeof event.threadId !== "string" || event.threadId.length > 240)) return false;
  if (event.muteKey !== undefined && (typeof event.muteKey !== "string" || event.muteKey.length > 240)) return false;
  const payload = event.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.prototype.hasOwnProperty.call(payload, "to")) return false;
  if (typeof payload.title !== "string" || payload.title.length > 160 || typeof payload.body !== "string" || payload.body.length > 240) return false;
  if (payload.priority !== "high" || typeof payload.channelId !== "string" || payload.channelId.length > 80) return false;
  if (!(payload.sound === false || payload.sound === "message.mp3" || payload.sound === "alert.mp3")) return false;
  if (!payload.data || typeof payload.data !== "object" || Array.isArray(payload.data) || payload.data.recipientUid !== event.recipientUid) return false;
  return true;
}
export function privatePushMuted(row, event, now) {
  const mutes = parseJson(row.mute_map_json, {});
  if (!mutes || typeof mutes !== "object" || Array.isArray(mutes)) return false;
  for (const key of [event.muteKey, event.senderUniqueId, event.threadId].filter(Boolean)) {
    const until = Number(mutes[key]);
    if (Number.isFinite(until) && until > now) return true;
  }
  return false;
}
export function privatePushCategoryEnabled(row, category) {
  if (category === "message" || category === "unlock") return Number(row.message_enabled) === 1;
  if (category === "connection") return Number(row.connection_enabled) === 1;
  if (category === "schedule") return Number(row.schedule_enabled) === 1;
  return Number(row.tutor_notice_enabled) === 1;
}
export function privatePushSoundEnabled(row, category) {
  if (category === "message" || category === "unlock") return Number(row.message_sound) === 1;
  if (category === "connection") return Number(row.connection_sound) === 1;
  if (category === "schedule") return Number(row.schedule_sound) === 1;
  return Number(row.message_sound) === 1;
}
export function selectPrivatePushPayloads(subscriptions, presence, event, now = Date.now()) {
  const payloads = [];
  for (const row of subscriptions || []) {
    if (!validExpoToken(row.token) || Number(row.updated_at) <= now - 60 * 24 * 60 * 60 * 1000) continue;
    if (!privatePushCategoryEnabled(row, event.category) || quietNow(row, new Date(now))) continue;
    if (event.category !== "connection" && privatePushMuted(row, event, now)) continue;
    if (event.category === "message" && presence && Number(presence.active) === 1 && Number(presence.expires_at) > now && presence.foreground_thread_id === event.threadId) continue;
    const soundEnabled = privatePushSoundEnabled(row, event.category) && event.payload.sound !== false;
    const soundFile = event.payload.sound === "alert.mp3" ? "alert.mp3" : "message.mp3";
    const silentChannel = event.category === "message" ? "messages-silent" : event.category === "connection" ? "connection-requests-silent" : "tutor-notices-silent";
    const audibleChannel = event.category === "message" ? "messages" : event.category === "connection" ? "connection-requests" : "tutor-notices";
    payloads.push({ ...event.payload, to: row.token, sound: soundEnabled ? soundFile : false, channelId: soundEnabled ? audibleChannel : silentChannel });
  }
  return payloads;
}
async function handlePrivatePushDelivery(request, env) {
  const rawBody = await request.text();
  if (rawBody.length > 128_000) return json({ error: "request too large" }, 413);
  if (!await validPrivatePushSignature(request, rawBody, env)) return json({ error: "unauthorized" }, 401);
  let body;
  try { body = JSON.parse(rawBody); } catch { return json({ error: "invalid json" }, 400); }
  if (!body || !Array.isArray(body.events) || body.events.length < 1 || body.events.length > 100 || !body.events.every(validPrivatePushEvent)) return json({ error: "invalid private push events" }, 400);
  await ensureSchema(env);
  const now = Date.now();
  const result = { ok: true, sent: 0, skipped: 0, duplicate: false };
  let newEventCount = 0;
  for (const event of body.events) {
    const claim = await env.CHAT_DB.prepare("INSERT OR IGNORE INTO internal_push_deliveries(event_id,status,updated_at) VALUES(?1,'pending',?2)").bind(event.eventId, now).run();
    if (!claim.meta?.changes) {
      const existing = await env.CHAT_DB.prepare("SELECT status,updated_at FROM internal_push_deliveries WHERE event_id=?1").bind(event.eventId).first();
      if (existing?.status === "sent" || (existing?.status === "pending" && Number(existing.updated_at) > now - 2 * 60_000)) {
        result.duplicate = true;
        result.skipped += 1;
        continue;
      }
      await env.CHAT_DB.prepare("UPDATE internal_push_deliveries SET status='pending',updated_at=?1 WHERE event_id=?2").bind(now, event.eventId).run();
    }
    newEventCount += 1;
    try {
      const subscriptions = await env.CHAT_DB.prepare("SELECT * FROM push_subscriptions WHERE uid=?1 AND updated_at>?2 ORDER BY updated_at DESC LIMIT 20").bind(event.recipientUid, now - 60 * 24 * 60 * 60 * 1000).all();
      const presence = event.category === "message" ? await env.CHAT_DB.prepare("SELECT active,foreground_thread_id,expires_at FROM push_presence WHERE uid=?1").bind(event.recipientUid).first() : null;
      const pushPayloads = selectPrivatePushPayloads(subscriptions.results || [], presence, event, now);
      if (!pushPayloads.length) {
        await env.CHAT_DB.prepare("UPDATE internal_push_deliveries SET status='sent',updated_at=?1 WHERE event_id=?2").bind(now, event.eventId).run();
        result.skipped += 1;
        continue;
      }
      const accepted = await dispatchArticleNotifications(env, pushPayloads);
      result.sent += accepted.length;
      result.skipped += pushPayloads.length - accepted.length;
      if (accepted.length !== pushPayloads.length) {
        await env.CHAT_DB.prepare("DELETE FROM internal_push_deliveries WHERE event_id=?1 AND status='pending'").bind(event.eventId).run();
        return json({ error: "push provider did not accept every device notification" }, 502);
      }
      if (accepted.length === pushPayloads.length) {
        await env.CHAT_DB.prepare("UPDATE internal_push_deliveries SET status='sent',updated_at=?1 WHERE event_id=?2").bind(now, event.eventId).run();
      } else {
        await env.CHAT_DB.prepare("DELETE FROM internal_push_deliveries WHERE event_id=?1 AND status='pending'").bind(event.eventId).run();
      }
    } catch {
      await env.CHAT_DB.prepare("DELETE FROM internal_push_deliveries WHERE event_id=?1 AND status='pending'").bind(event.eventId).run().catch(() => undefined);
      return json({ error: "private push delivery failed" }, 503);
    }
  }
  await env.CHAT_DB.prepare("DELETE FROM internal_push_deliveries WHERE updated_at<?1").bind(now - 90 * 24 * 60 * 60 * 1000).run();
  result.duplicate = result.duplicate && newEventCount === 0;
  return json(result);
}
function articleExpoPayload(token, article, sound) { return { to: token, title: "New in Article Corner", body: String(article.title || "A new story is available").slice(0, 120), sound: sound ? "alert.mp3" : undefined, channelId: sound ? "tutor-notices" : "tutor-notices-silent", priority: "high", data: { route: "/articles", senderUniqueId: "ARTICLE_CORNER", articleId: String(article.id), kind: "article-update" } }; }
export async function dispatchArticleNotifications(env, payloads) {
  const acceptedIndices = [];
  for (let i = 0; i < payloads.length; i += 100) {
    const batch = payloads.slice(i, i + 100);
    let response;
    try {
      response = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "content-type": "application/json", ...(env.EXPO_ACCESS_TOKEN ? { authorization: "Bearer " + env.EXPO_ACCESS_TOKEN } : {}) },
        body: JSON.stringify(batch),
      });
      if (!response.ok) continue;
      const body = await response.json();
      if (!Array.isArray(body?.data)) continue;
      for (let ticketIndex = 0; ticketIndex < Math.min(body.data.length, batch.length); ticketIndex += 1) {
        if (body.data[ticketIndex]?.status === "ok") acceptedIndices.push(i + ticketIndex);
      }
    } catch {
      // Failed or malformed batches remain eligible for retry on the next poll.
    }
  }
  return acceptedIndices;
}
async function pollArticleNotifications(env, ctx) {
  await ensureSchema(env); const response = await getArticles(new Request("https://stutor.internal/v1/articles?category=all&limit=20"), env, ctx); if (!response.ok) return;
  const articles = (await response.json()).articles || []; if (!articles.length) return; const newest = String(articles[0].id || "");
  const state = await env.CHAT_DB.prepare("SELECT latest_id FROM article_notification_state WHERE state_key='all'").first();
  if (!state) { await env.CHAT_DB.prepare("INSERT INTO article_notification_state(state_key,latest_id,updated_at) VALUES('all',?1,?2)").bind(newest, Date.now()).run(); return; }
  const unseen = articles.slice(0, 5).filter((article) => String(article.id) !== String(state.latest_id || "")); if (!unseen.length) return;
  const subscriptions = await env.CHAT_DB.prepare("SELECT * FROM push_subscriptions WHERE article_enabled=1 AND updated_at>?1").bind(Date.now() - 60 * 24 * 60 * 60 * 1000).all(); const payloads = []; const payloadRecords = []; const now = Date.now();
  for (const sub of subscriptions.results || []) for (const article of unseen) { const id = String(article.id || ""); if (!id || quietNow(sub)) continue; const sent = await env.CHAT_DB.prepare("SELECT 1 FROM article_notification_sent WHERE device_id=?1 AND article_id=?2").bind(sub.device_id, id).first(); if (sent) continue; payloads.push(articleExpoPayload(sub.token, article, Boolean(sub.article_sound))); payloadRecords.push({ deviceId: sub.device_id, articleId: id }); }
  const accepted = await dispatchArticleNotifications(env, payloads); for (const index of accepted) { const record = payloadRecords[index]; if (record) await env.CHAT_DB.prepare("INSERT OR IGNORE INTO article_notification_sent(device_id,article_id,sent_at) VALUES(?1,?2,?3)").bind(record.deviceId, record.articleId, now).run(); }
  if (accepted.length === payloads.length) await env.CHAT_DB.prepare("INSERT OR REPLACE INTO article_notification_state(state_key,latest_id,updated_at) VALUES('all',?1,?2)").bind(newest, now).run();
  await env.CHAT_DB.prepare("DELETE FROM article_notification_sent WHERE sent_at<?1").bind(now - 90 * 24 * 60 * 60 * 1000).run();
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ ok: true, backend: "cloudflare-d1" });
    if (url.pathname === "/v1/internal/push/deliver" && request.method === "POST") return handlePrivatePushDelivery(request, env);
    if (url.pathname === "/v1/articles/image" && request.method === "GET") {
      try { return await getArticleImage(request); } catch { return new Response("Image unavailable", { status: 502, headers }); }
    }
    if (url.pathname === "/v1/inbox/socket" && request.method === "GET") return handleInboxSocket(request, env, url);
    const directPath = url.pathname.split("/");
    const directConversationId = directPath[3] && decodeURIComponent(directPath[3]);
    if (directConversationId && directPath[4] === "socket") return handleChatSocket(request, env, directConversationId, url);
    const uid = await firebaseUid(request, env);
    if (!uid) return json({ error: "unauthenticated" }, 403);
    await ensureSchema(env);
    if (url.pathname === "/v1/articles/read" && request.method === "GET") {
      try { return await getArticleReader(request); } catch { return json({ error: "The publisher article could not be read right now." }, 502); }
    }
    if (url.pathname === "/v1/articles/translate" && (request.method === "GET" || request.method === "POST")) {
      try { return await getArticleTranslation(request); } catch (error) {
        const detail = error instanceof Error && error.message.startsWith("Google Translate unavailable (") ? error.message : "Google Translate request failed.";
        return json({ error: `Translation is temporarily unavailable. ${detail}`, code: "translation_upstream_unavailable" }, 502);
      }
    }
    if (url.pathname === "/v1/articles" && request.method === "GET") return getArticles(request, env, ctx);
    if (url.pathname === "/v1/push/subscription" && (request.method === "POST" || request.method === "DELETE")) return handlePushSubscription(request, env, uid);
    if (url.pathname === "/v1/push/presence" && request.method === "POST") return handlePushPresence(request, env, uid);
    if (url.pathname === "/v1/inbox/socket-ticket" && request.method === "POST") return issueInboxSocketTicket(env, uid);
    if (url.pathname === "/v1/groups" || url.pathname.startsWith("/v1/groups/") || url.pathname === "/v1/group-invites" || url.pathname.startsWith("/v1/group-invites/")) return handleGroups(request, env, uid, url.pathname, url, ctx);
    const path = url.pathname.split("/");
    const conversationId = path[3] && decodeURIComponent(path[3]);
    const action = path[4] || "messages";
    if (!conversationId) return json({ error: "conversation required" }, 400);
    if (action === "bootstrap") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
      const localUniqueId = String(body.localUniqueId || "").trim();
      const peerUniqueId = String(body.peerUniqueId || "").trim();
      if (body.localUid !== uid || !body.peerUid || body.peerUid === uid || !localUniqueId || !peerUniqueId || localUniqueId === peerUniqueId) return json({ error: "invalid participants" }, 400);
      if ([localUniqueId, peerUniqueId].sort().join("__") !== conversationId) return json({ error: "conversation does not match the supplied participants" }, 400);
      const participants = [uid, String(body.peerUid)].sort();
      await env.CHAT_DB.prepare("INSERT OR IGNORE INTO conversations(id,participant_a,participant_b,updated_at) VALUES(?1,?2,?3,?4)").bind(conversationId, participants[0], participants[1], Date.now()).run();
      const existing = await env.CHAT_DB.prepare("SELECT participant_a,participant_b FROM conversations WHERE id=?1").bind(conversationId).first();
      if (!existing || (existing.participant_a !== uid && existing.participant_b !== uid)) return json({ error: "forbidden" }, 403);
      const participantAUnique = existing.participant_a === uid ? localUniqueId : peerUniqueId;
      const participantBUnique = existing.participant_b === uid ? localUniqueId : peerUniqueId;
      await env.CHAT_DB.prepare("UPDATE conversations SET participant_a_unique=?1,participant_b_unique=?2 WHERE id=?3").bind(participantAUnique, participantBUnique, conversationId).run();
      const hydrated = { ...existing, participant_a_unique: participantAUnique, participant_b_unique: participantBUnique };
      const blocked = await isBlockedRelationship(request, env, hydrated);
      if (blocked === null) return json({ error: "Unable to verify messaging permissions. Try again shortly.", code: "block_check_unavailable" }, 503);
      if (blocked) return json({ error: "Messaging is unavailable while this account is blocked.", code: "blocked" }, 403);
      return json({ ok: true });
    }
    const conversation = await env.CHAT_DB.prepare("SELECT * FROM conversations WHERE id=?1").bind(conversationId).first();
    if (!conversation || (conversation.participant_a !== uid && conversation.participant_b !== uid)) return json({ error: "forbidden" }, 403);
    const blocked = await isBlockedRelationship(request, env, conversation);
    if (blocked === null) return json({ error: "Unable to verify messaging permissions. Try again shortly.", code: "block_check_unavailable" }, 503);
    if (blocked) return json({ error: "Messaging is unavailable while this account is blocked.", code: "blocked" }, 403);
    if (action === "socket-ticket" && request.method === "POST") {
      if (!env.CHAT_ROOMS) return json({ error: "realtime unavailable" }, 503);
      const ticket = randomTicket(); const expiresAt = Date.now() + CHAT_SOCKET_TICKET_TTL_MS;
      await env.CHAT_DB.prepare("INSERT INTO chat_socket_tickets(token_hash,conversation_id,uid,expires_at) VALUES(?1,?2,?3,?4)").bind(await digestTicket(ticket), conversationId, uid, expiresAt).run();
      return json({ ticket, expiresAt });
    }
    if (action === "messages" && request.method === "GET") {
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") || 100)));
      const after = Math.max(0, Number(url.searchParams.get("afterCreatedAt") || 0)); const afterId = String(url.searchParams.get("afterId") || "");
      const before = Math.max(0, Number(url.searchParams.get("beforeCreatedAt") || 0)); const beforeId = String(url.searchParams.get("beforeId") || "");
      const select = "SELECT id,sender_uid AS senderUid,sender_unique_id AS senderUniqueId,sender_name AS sender,text,sent_at AS sentAt,created_at AS createdAt,attachment_json AS attachmentJson,reply_to AS replyTo,forwarded,delivered_at AS deliveredAt,unsent,reactions_json AS reactionsJson,deleted_for_json AS deletedForJson FROM messages WHERE conversation_id=?1 AND expires_at>?2";
      let result;
      if (after > 0 && afterId) result = await env.CHAT_DB.prepare(`${select} AND (created_at>?3 OR (created_at=?3 AND id>?4)) ORDER BY created_at ASC,id ASC LIMIT ?5`).bind(conversationId, Date.now(), after, afterId, limit).all();
      else if (before > 0 && beforeId) { result = await env.CHAT_DB.prepare(`${select} AND (created_at<?3 OR (created_at=?3 AND id<?4)) ORDER BY created_at DESC,id DESC LIMIT ?5`).bind(conversationId, Date.now(), before, beforeId, limit).all(); result.results = (result.results || []).reverse(); }
      else if (after > 0) result = await env.CHAT_DB.prepare(`${select} AND created_at>=?3 ORDER BY created_at ASC,id ASC LIMIT ?4`).bind(conversationId, Date.now(), after, limit).all();
      else { result = await env.CHAT_DB.prepare(`${select} ORDER BY created_at DESC,id DESC LIMIT ?3`).bind(conversationId, Date.now(), limit).all(); result.results = (result.results || []).reverse(); }
      const messages = (result.results || []).map((row) => {
        return messageFromRow({
          id: row.id,
          sender_uid: row.senderUid,
          sender_unique_id: row.senderUniqueId,
          sender: row.sender,
          text: row.text,
          sent_at: row.sentAt,
          created_at: row.createdAt,
          attachment_json: row.attachmentJson,
          reply_to: row.replyTo,
          forwarded: row.forwarded,
          delivered_at: row.deliveredAt,
          unsent: row.unsent,
          reactions_json: row.reactionsJson,
          deletedFor: row.deletedForJson ? parseJson(row.deletedForJson, {}) : {},
        });
      }).filter((message) => !message.deletedFor?.[uid]);
      return json({ messages });
    }
    if (action === "messages" && path[5] && path[6] === "delivered" && request.method === "POST") {
      const messageId = decodeURIComponent(path[5]);
      const message = await env.CHAT_DB.prepare("SELECT sender_uid FROM messages WHERE id=?1 AND conversation_id=?2").bind(messageId, conversationId).first();
      if (!message) return json({ error: "Message not found" }, 404);
      if (message.sender_uid === uid) return json({ error: "Only a recipient device can acknowledge delivery." }, 403);
      const deliveredAt = Date.now();
      await env.CHAT_DB.prepare("UPDATE messages SET delivered_at=COALESCE(delivered_at,?1) WHERE id=?2 AND conversation_id=?3 AND sender_uid<>?4").bind(deliveredAt, messageId, conversationId, uid).run();
      await broadcastChatRoom(env, conversationId, { type: "delivered", messageId });
      return json({ ok: true, deliveredAt });
    }
    if (action === "messages" && path[5] && path[6] === "delete-for-me" && request.method === "POST") {
      const row = await env.CHAT_DB.prepare("SELECT deleted_for_json AS deletedForJson FROM messages WHERE id=?1 AND conversation_id=?2").bind(decodeURIComponent(path[5]), conversationId).first();
      if (!row) return json({ error: "Message not found" }, 404);
      const deletedFor = row.deletedForJson ? parseJson(row.deletedForJson, {}) : {};
      deletedFor[uid] = Date.now();
      await env.CHAT_DB.prepare("UPDATE messages SET deleted_for_json=?1 WHERE id=?2 AND conversation_id=?3").bind(JSON.stringify(deletedFor), decodeURIComponent(path[5]), conversationId).run();
      return json({ ok: true });
    }
    if (action === "messages" && path[5] && request.method === "PATCH") {
      const messageId = decodeURIComponent(path[5]);
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
      const existing = await env.CHAT_DB.prepare("SELECT sender_uid AS senderUid FROM messages WHERE id=?1 AND conversation_id=?2").bind(messageId, conversationId).first();
      if (!existing) return json({ error: "Message not found" }, 404);
      const hasReactionUpdate = Object.prototype.hasOwnProperty.call(body, "reactions");
      const hasSenderUpdate = body.text !== undefined || body.unsent !== undefined || Object.prototype.hasOwnProperty.call(body, "attachment");
      if (hasSenderUpdate && existing.senderUid !== uid) return json({ error: "Only the sender can update this message." }, 403);
      if (body.text !== undefined) await env.CHAT_DB.prepare("UPDATE messages SET text=?1 WHERE id=?2 AND conversation_id=?3").bind(String(body.text), messageId, conversationId).run();
      if (body.unsent !== undefined) await env.CHAT_DB.prepare("UPDATE messages SET unsent=?1 WHERE id=?2 AND conversation_id=?3").bind(body.unsent ? 1 : 0, messageId, conversationId).run();
      if (Object.prototype.hasOwnProperty.call(body, "attachment")) await env.CHAT_DB.prepare("UPDATE messages SET attachment_json=?1 WHERE id=?2 AND conversation_id=?3").bind(body.attachment ? JSON.stringify(body.attachment) : null, messageId, conversationId).run();
      if (hasReactionUpdate) {
        const reactions = body.reactions && typeof body.reactions === "object" ? body.reactions : {};
        const sanitized = Object.fromEntries(Object.entries(reactions).slice(0, 8).map(([emoji, ids]) => [String(emoji).slice(0, 8), Array.isArray(ids) ? [...new Set(ids.map(String))].slice(0, 100) : []]));
        await env.CHAT_DB.prepare("UPDATE messages SET reactions_json=?1 WHERE id=?2 AND conversation_id=?3").bind(JSON.stringify(sanitized), messageId, conversationId).run();
      }
      if (hasSenderUpdate || hasReactionUpdate) {
        const recipientUid = conversation.participant_a === uid ? conversation.participant_b : conversation.participant_a;
        await fanoutAfterCommit(ctx, Promise.all([
          broadcastChatRoom(env, conversationId, { type: "message", messageId }),
          broadcastInboxEvent(env, [recipientUid], { type: "message", scope: "direct", conversationId, messageId }),
        ]));
      }
      return json({ ok: true });
    }
    if (action === "messages" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, 400); }
      if (body.senderUid !== uid || !body.messageId) return json({ error: "invalid message" }, 400);
      const senderUniqueId = conversation.participant_a === uid ? conversation.participant_a_unique : conversation.participant_b_unique;
      if (typeof senderUniqueId !== "string" || !senderUniqueId.trim()) return json({ error: "sender identity unavailable" }, 503);
      const replyTo = typeof body.replyTo === "string" && body.replyTo.trim() ? body.replyTo.trim().slice(0, 160) : null;
      if (replyTo) {
        const quoted = await env.CHAT_DB.prepare("SELECT id FROM messages WHERE id=?1 AND conversation_id=?2").bind(replyTo, conversationId).first();
        if (!quoted) return json({ error: "Reply target not found." }, 400);
      }
      const now = Date.now();
      await env.CHAT_DB.prepare("INSERT OR IGNORE INTO messages(id,conversation_id,sender_uid,sender_unique_id,sender_name,text,sent_at,created_at,attachment_json,reply_to,forwarded,delivered_at,unsent,expires_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,NULL,?12,?13)").bind(String(body.messageId), conversationId, uid, senderUniqueId.trim(), "", String(body.text || ""), String(body.sentAt || new Date(now).toISOString()), now, body.attachment ? JSON.stringify(body.attachment) : null, replyTo, body.forwarded ? 1 : 0, body.unsent ? 1 : 0, now + 2592000000).run();
      const accepted = await env.CHAT_DB.prepare("SELECT conversation_id,sender_uid FROM messages WHERE id=?1").bind(String(body.messageId)).first();
      if (!accepted || accepted.conversation_id !== conversationId || accepted.sender_uid !== uid) return json({ error: "message ID conflicts with an existing message" }, 409);
      await env.CHAT_DB.prepare("UPDATE conversations SET updated_at=?1 WHERE id=?2").bind(now, conversationId).run();
      const recipientUid = conversation.participant_a === uid ? conversation.participant_b : conversation.participant_a;
      await fanoutAfterCommit(ctx, Promise.all([
        broadcastChatRoom(env, conversationId, { type: "message", messageId: String(body.messageId) }),
        broadcastInboxEvent(env, [recipientUid], { type: "message", scope: "direct", conversationId, messageId: String(body.messageId) }),
        relayCommittedMessagePush(request, env, conversationId, String(body.messageId), "direct", typeof body.connectionId === "string" ? body.connectionId : undefined),
      ]));
      return json({ ok: true });
    }
    return json({ error: "not found" }, 404);
  },
  async scheduled(controller, env, ctx) { await pollArticleNotifications(env, ctx); },
};
