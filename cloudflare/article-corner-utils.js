export function articleText(value) {
  return String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
}

export function articleParagraphs(html) {
  const cleaned = String(html || "").replace(/<br\b[^>]*>/gi, "\n");
  const boilerplate = /share (this|on)|whatsapp|twitter|facebook|linkedin|copy link|email this|follow us|subscribe|newsletter|sign up|advertisement|advertising|related (stories|articles)|read more|comments?|all rights reserved|terms of use|privacy policy|download our app|podcast|cookie|function\s*\(|document\.|window\.|querySelector|addEventListener|search-panel/i;
  const collect = (pattern) => [...cleaned.matchAll(pattern)]
    .map((match) => articleText(match[2]))
    .filter((value) => value.length >= 45 && !/[{}]/.test(value) && !boilerplate.test(value));
  const semantic = collect(/<(p|h2|h3|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi);
  const blocks = semantic.length ? semantic : collect(/<(div|li)[^>]*>([\s\S]*?)<\/\1>/gi);
  const result = [];
  for (const block of blocks) {
    const sentences = block.split(/(?<=[.!?])\s+(?=[A-ZА-ЯÀ-ÖØ-Þ])/u);
    if (block.length <= 720 || sentences.length < 3) result.push(block);
    else {
      let chunk = "";
      for (const sentence of sentences) {
        if (chunk && `${chunk} ${sentence}`.length > 720) { result.push(chunk); chunk = sentence; }
        else chunk = chunk ? `${chunk} ${sentence}` : sentence;
      }
      if (chunk) result.push(chunk);
    }
  }
  return [...new Set(result.map((value) => value.trim()).filter(Boolean))].slice(0, 160);
}

export function structuredArticleParagraphs(html) {
  const values = [];
  for (const match of String(html || "").matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const visit = (node) => {
        if (!node || typeof node !== "object") return;
        if (typeof node.articleBody === "string") values.push(node.articleBody);
        if (Array.isArray(node)) node.forEach(visit);
        else Object.values(node).forEach((value) => { if (value && typeof value === "object") visit(value); });
      };
      visit(parsed);
    } catch { /* malformed JSON-LD is ignored */ }
  }
  return values.flatMap((value) => value.split(/\n{2,}|(?<=[.!?])\s+(?=[A-ZА-ЯÀ-ÖØ-Þ])/u).map((part) => articleText(part)).filter((part) => part.length >= 45)).slice(0, 160);
}

export function publisherDeclaresRestrictedArticle(html) {
  const source = String(html || "");
  if (/\b(?:data-paywall|data-subscription-required)\b|class\s*=\s*["'][^"']*\b(?:paywall|subscription-wall|subscriber-only)\b/i.test(source)) return true;
  if (/\b(?:subscribe to continue reading|subscribe to unlock (?:this|the) article|unlock the full article|subscriber-only content)\b/i.test(articleText(source))) return true;
  for (const match of source.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const visit = (node) => {
        if (!node || typeof node !== "object") return false;
        if (node.isAccessibleForFree === false || String(node.isAccessibleForFree).toLowerCase() === "false") return true;
        if (Array.isArray(node)) return node.some(visit);
        return Object.values(node).some((value) => value && typeof value === "object" && visit(value));
      };
      if (visit(parsed)) return true;
    } catch { /* malformed structured data is ignored */ }
  }
  return false;
}

const truncatedProviderText = /\[\s*\+\s*[\d,]+\s*(?:chars?|characters?)\s*\]|\[\s*\.\.\.\s*\]|(?:…|\.{3})\s*(?:read\s+more)?\s*$/i;

export function providerReaderParagraphs(item) {
  const candidates = [
    item?.fields?.body,
    item?.full_content,
    item?.fullContent,
    item?.fullText,
    item?.full_text,
    item?.articleBody,
    item?.article_body,
    item?.body,
    item?.content,
  ];
  for (const candidate of candidates) {
    const body = typeof candidate === "string" ? candidate.trim() : "";
    if (body.length < 600 || truncatedProviderText.test(body)) continue;
    const extracted = articleParagraphs(body);
    if (extracted.length && extracted.join("\n\n").length >= 600) return extracted;
    const plain = articleText(body);
    if (plain.length < 600 || truncatedProviderText.test(plain)) continue;
    const paragraphs = [];
    let remaining = plain;
    while (remaining.length > 720) {
      let cut = remaining.lastIndexOf(" ", 720);
      if (cut < 430) cut = 720;
      paragraphs.push(remaining.slice(0, cut).trim());
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) paragraphs.push(remaining);
    if (paragraphs.join("\n\n").length >= 600) return paragraphs.slice(0, 160);
  }
  return [];
}

/** @param {(url: string) => boolean} [isAllowed] */
export function articleMetaImageUrl(html, baseUrl, isAllowed = () => true) {
  const names = new Set(["og:image", "twitter:image", "twitter:image:src"]);
  for (const match of String(html || "").matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = {};
    for (const attribute of match[0].matchAll(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? "";
      attributes[attribute[1].toLowerCase()] = value
        .replace(/&amp;/gi, "&")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .trim();
    }
    const name = String(attributes.property || attributes.name || "").toLowerCase();
    const candidate = attributes.content;
    if (!names.has(name) || !candidate) continue;
    try {
      const image = new URL(candidate, baseUrl);
      if (["http:", "https:"].includes(image.protocol) && !image.username && !image.password && isAllowed(image.toString())) return image.toString();
    } catch { /* ignore malformed or non-web image URLs */ }
  }
  const resolveCandidate = (candidate) => {
    if (!candidate || typeof candidate !== "string" || !candidate.trim()) return undefined;
    try {
      const image = new URL(String(candidate || ""), baseUrl);
      return ["http:", "https:"].includes(image.protocol) && !image.username && !image.password && isAllowed(image.toString()) ? image.toString() : undefined;
    } catch { return undefined; }
  };
  const visitImage = (value) => {
    if (typeof value === "string") return resolveCandidate(value);
    if (Array.isArray(value)) return value.map(visitImage).find(Boolean);
    if (value && typeof value === "object") return visitImage(value.url || value.contentUrl || value.content || value.src || value.thumbnailUrl);
    return undefined;
  };
  for (const match of String(html || "").matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const visit = (node) => {
        if (!node || typeof node !== "object") return undefined;
        const image = visitImage(node.image || node.images || node.thumbnailUrl);
        if (image) return image;
        if (Array.isArray(node)) return node.map(visit).find(Boolean);
        return Object.values(node).map((value) => value && typeof value === "object" ? visit(value) : undefined).find(Boolean);
      };
      const image = visit(parsed);
      if (image) return image;
    } catch { /* malformed JSON-LD is ignored */ }
  }
  for (const match of String(html || "").matchAll(/<link\b[^>]*>/gi)) {
    const rel = match[0].match(/\brel\s*=\s*["']([^"']*)["']/i)?.[1] || "";
    const href = match[0].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    const resolvedLinkImage = /\bimage_src\b/i.test(rel) ? resolveCandidate(href) : undefined;
    if (resolvedLinkImage) return resolvedLinkImage;
  }
  return undefined;
}

export function selectArticleFeed(articles, limit = 24) {
  const seen = new Set();
  const unique = articles.filter((article) => {
    const canonical = String(article.url || "").toLowerCase().replace(/[?#].*$/, "").replace(/^https?:\/\/(www\.)?/, "");
    const title = String(article.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const keys = [canonical, title].filter(Boolean);
    if (!keys.length || keys.some((key) => seen.has(key))) return false;
    keys.forEach((key) => seen.add(key));
    return true;
  });
  unique.sort((left, right) => {
    const leftTime = Date.parse(left.publishedAt || "");
    const rightTime = Date.parse(right.publishedAt || "");
    return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0);
  });
  const safeLimit = Math.max(1, Math.min(40, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 24));
  return unique.slice(0, safeLimit);
}

export function splitArticleTranslationText(text, maxChars = 2600) {
  const chunks = [];
  let current = "";
  const flush = () => {
    if (!current) return;
    chunks.push(current);
    current = "";
  };
  for (const paragraph of String(text || "").split(/\n\s*\n/).map((value) => value.trim()).filter(Boolean)) {
    let remaining = paragraph;
    if (remaining.length > maxChars) {
      flush();
      while (remaining.length > maxChars) {
        let cut = remaining.lastIndexOf(" ", maxChars);
        if (cut < Math.floor(maxChars * 0.6)) cut = maxChars;
        chunks.push(remaining.slice(0, cut).trim());
        remaining = remaining.slice(cut).trim();
      }
      current = remaining;
      continue;
    }
    const combined = current ? `${current}\n\n${remaining}` : remaining;
    if (combined.length > maxChars) {
      flush();
      current = remaining;
    } else {
      current = combined;
    }
  }
  flush();
  return chunks;
}

export function parseGoogleTranslationResponse(body) {
  const pieces = [];
  const visit = (node) => {
    if (typeof node === "string") return;
    if (Array.isArray(node)) {
      // Chrome Translate returns [translatedText, detectedSource]; the public
      // Translate endpoint may nest sentence segments such as [text, source].
      if (typeof node[0] === "string") { pieces.push(node[0]); return; }
      node.forEach(visit);
      return;
    }
    if (node && typeof node === "object") {
      if (typeof node.translatedText === "string") pieces.push(node.translatedText);
      else if (Array.isArray(node.sentences)) node.sentences.forEach((sentence) => visit(sentence));
      else Object.values(node).forEach(visit);
    }
  };
  visit(body);
  return pieces.join("").trim();
}
