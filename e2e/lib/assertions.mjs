/**
 * Strict assertion helpers and HTML/JSON-LD/XML/robots.txt/llms.txt parsers
 * for opaque-box E2E verification (zero external dependencies).
 */

import nodeAssert from "node:assert/strict";

export class AssertionError extends Error {
  constructor(message) {
    super(message);
    this.name = "AssertionError";
  }
}

export function assert(condition, message) {
  if (!condition) {
    throw new AssertionError(message || "Assertion failed");
  }
}

export function assertEqual(actual, expected, message) {
  if (!Object.is(actual, expected)) {
    throw new AssertionError(
      `${message ? `${message}: ` : ""}Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

export function assertDeepEqual(actual, expected, message) {
  try {
    nodeAssert.deepStrictEqual(actual, expected);
  } catch (err) {
    throw new AssertionError(`${message ? `${message}: ` : ""}${err.message}`);
  }
}

export function assertIncludes(haystack, needle, message) {
  if (typeof haystack === "string") {
    if (!haystack.includes(needle)) {
      throw new AssertionError(
        `${message ? `${message}: ` : ""}Expected string to include ${JSON.stringify(needle)}; sample=${JSON.stringify(haystack.slice(0, 300))}`,
      );
    }
    return;
  }
  if (Array.isArray(haystack)) {
    if (!haystack.includes(needle)) {
      throw new AssertionError(
        `${message ? `${message}: ` : ""}Expected array ${JSON.stringify(haystack)} to include ${JSON.stringify(needle)}`,
      );
    }
    return;
  }
  throw new AssertionError(`assertIncludes unsupported haystack type: ${typeof haystack}`);
}

export function assertNotIncludes(haystack, needle, message) {
  if (typeof haystack === "string") {
    if (haystack.includes(needle)) {
      throw new AssertionError(
        `${message ? `${message}: ` : ""}Expected string NOT to include ${JSON.stringify(needle)}`,
      );
    }
    return;
  }
  if (Array.isArray(haystack)) {
    if (haystack.includes(needle)) {
      throw new AssertionError(
        `${message ? `${message}: ` : ""}Expected array NOT to include ${JSON.stringify(needle)}`,
      );
    }
    return;
  }
  throw new AssertionError(`assertNotIncludes unsupported haystack type: ${typeof haystack}`);
}

export function assertMatches(str, regex, message) {
  assert(typeof str === "string", `${message ? `${message}: ` : ""}Expected string, got ${typeof str}`);
  if (!regex.test(str)) {
    throw new AssertionError(
      `${message ? `${message}: ` : ""}Expected ${JSON.stringify(str.slice(0, 200))} to match ${regex}`,
    );
  }
}

export function assertNotMatches(str, regex, message) {
  assert(typeof str === "string", `${message ? `${message}: ` : ""}Expected string, got ${typeof str}`);
  if (regex.test(str)) {
    throw new AssertionError(
      `${message ? `${message}: ` : ""}Expected string NOT to match ${regex}`,
    );
  }
}

export function assertStatusIn(status, allowed, context = "") {
  if (!allowed.includes(status)) {
    throw new AssertionError(
      `${context ? `${context}: ` : ""}Expected HTTP status in [${allowed.join(", ")}], got ${status}`,
    );
  }
}

export function isValidIsoTimestamp(val) {
  if (typeof val !== "string" || !val) return false;
  const parsed = Date.parse(val);
  return !Number.isNaN(parsed);
}

export function decodeHtmlEntities(str) {
  if (!str) return "";
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

export function stripHtmlTags(html) {
  return decodeHtmlTagsText(
    String(html || "")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  );
}

function decodeHtmlTagsText(str) {
  return decodeHtmlEntities(str).replace(/\s+/g, " ").trim();
}

/**
 * Parse HTML tag attributes into lowercase key -> decoded value map.
 * @param {string} attrText
 * @returns {Record<string, string>}
 */
function parseHtmlAttributes(attrText) {
  const attrs = {};
  const re = /([a-zA-Z_:.-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = re.exec(attrText)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

/**
 * Extract and parse all <script type="application/ld+json"> blocks from HTML.
 * Throws AssertionError if none exist or any block has invalid JSON.
 * @param {string} html
 * @returns {Array<Record<string, unknown>>}
 */
export function extractJsonLd(html) {
  assert(typeof html === "string", "extractJsonLd expects HTML string");
  const blocks = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    const attrs = parseHtmlAttributes(match[1]);
    if (attrs.type && attrs.type.toLowerCase().includes("application/ld+json")) {
      const rawJson = match[2].trim();
      assert(rawJson.length > 0, "Empty application/ld+json script block");
      let parsed;
      try {
        parsed = JSON.parse(rawJson);
      } catch (err) {
        throw new AssertionError(`Invalid JSON-LD syntax: ${err.message}\nRaw: ${rawJson.slice(0, 400)}`);
      }
      if (Array.isArray(parsed)) {
        blocks.push(...parsed);
      } else if (parsed && Array.isArray(parsed["@graph"])) {
        const rootCtx = parsed["@context"];
        for (const item of parsed["@graph"]) {
          if (item && typeof item === "object") {
            blocks.push(item["@context"] || !rootCtx ? item : { "@context": rootCtx, ...item });
          }
        }
      } else if (parsed && typeof parsed === "object") {
        blocks.push(parsed);
      }
    }
  }
  return blocks;
}

/**
 * Validate Schema.org Person JSON-LD object(s).
 * @param {Array<Record<string, unknown>>} jsonLdBlocks
 * @param {{ expectedName?: string, expectedSlug?: string, expectedLinks?: string[], forbiddenStrings?: string[] }} [opts]
 */
export function validatePersonJsonLd(jsonLdBlocks, opts = {}) {
  assert(Array.isArray(jsonLdBlocks) && jsonLdBlocks.length > 0, "No JSON-LD blocks found");
  const person = jsonLdBlocks.find((b) => b && (b["@type"] === "Person" || (Array.isArray(b["@type"]) && b["@type"].includes("Person"))));
  assert(person, `Expected Schema.org Person JSON-LD, found types: ${jsonLdBlocks.map((b) => b?.["@type"]).join(", ")}`);

  const ctx = String(person["@context"] || "");
  assert(ctx.includes("schema.org"), `JSON-LD @context must reference schema.org, got: ${ctx}`);
  assert(typeof person.name === "string" && person.name.trim().length > 0, "JSON-LD Person missing name");
  if (opts.expectedName) {
    assertEqual(person.name, opts.expectedName, "JSON-LD Person name mismatch");
  }
  assert(typeof person.description === "string" && person.description.trim().length > 0, "JSON-LD Person missing description");
  assert(typeof person.url === "string" && person.url.trim().length > 0, "JSON-LD Person missing url");
  if (opts.expectedSlug) {
    assert(
      person.url.endsWith(`/students/${opts.expectedSlug}`) || person.url.endsWith(`/students/${opts.expectedSlug}/`),
      `JSON-LD Person url "${person.url}" must end with /students/${opts.expectedSlug}`,
    );
  }
  if (opts.expectedLinks && opts.expectedLinks.length > 0) {
    const sameAs = Array.isArray(person.sameAs) ? person.sameAs : (person.sameAs ? [person.sameAs] : []);
    for (const link of opts.expectedLinks) {
      assertIncludes(sameAs, link, "JSON-LD sameAs missing approved public link");
    }
  }
  if (opts.forbiddenStrings && opts.forbiddenStrings.length > 0) {
    assertNoLeak(person, opts.forbiddenStrings, "JSON-LD Person");
  }
  return person;
}

/**
 * Extract <title>, <meta>, <link rel="canonical"> from HTML.
 * @param {string} html
 */
export function extractMetaTags(html) {
  assert(typeof html === "string", "extractMetaTags expects HTML string");
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).trim() : null;

  const meta = {};
  const og = {};
  const metaRe = /<meta\b([^>]*)\/?>/gi;
  let m;
  while ((m = metaRe.exec(html)) !== null) {
    const attrs = parseHtmlAttributes(m[1]);
    if (attrs.name && attrs.content !== undefined) {
      meta[attrs.name.toLowerCase()] = attrs.content;
    }
    if (attrs.property && attrs.content !== undefined) {
      const prop = attrs.property.toLowerCase();
      meta[prop] = attrs.content;
      if (prop.startsWith("og:")) {
        og[prop] = attrs.content;
      }
    }
  }

  let canonical = null;
  const linkRe = /<link\b([^>]*)\/?>/gi;
  while ((m = linkRe.exec(html)) !== null) {
    const attrs = parseHtmlAttributes(m[1]);
    if (attrs.rel && attrs.rel.toLowerCase().split(/\s+/).includes("canonical") && attrs.href) {
      canonical = attrs.href;
    }
  }

  return {
    title,
    description: meta.description || null,
    canonical,
    ogTitle: og["og:title"] || null,
    ogDescription: og["og:description"] || null,
    ogImage: og["og:image"] || null,
    ogUrl: og["og:url"] || null,
    og,
    meta,
  };
}

/**
 * Parse /sitemap.xml and return all <loc> URLs.
 * @param {string} xml
 * @returns {string[]}
 */
export function extractSitemapUrls(xml) {
  assert(typeof xml === "string" && xml.trim().length > 0, "Empty sitemap.xml");
  assert(xml.includes("<urlset") && xml.includes("</urlset>"), "sitemap.xml missing <urlset> root element");
  const urls = [];
  const re = /<loc>\s*([\s\S]*?)\s*<\/loc>/gi;
  let match;
  while ((match = re.exec(xml)) !== null) {
    urls.push(decodeHtmlEntities(match[1].trim()));
  }
  assert(urls.length > 0, "sitemap.xml contains zero <loc> URLs");
  return urls;
}

/**
 * Parse /robots.txt into structured rules + path allowance check.
 * @param {string} text
 */
export function parseRobotsTxt(text) {
  assert(typeof text === "string" && text.trim().length > 0, "Empty robots.txt");
  const lines = text.split(/\r?\n/).map((l) => l.replace(/#.*$/, "").trim()).filter(Boolean);
  const groups = [];
  let current = null;
  const sitemaps = [];

  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === "user-agent") {
      current = { userAgent: value.toLowerCase(), allow: [], disallow: [] };
      groups.push(current);
    } else if (key === "allow" && current) {
      current.allow.push(value);
    } else if (key === "disallow" && current) {
      current.disallow.push(value);
    } else if (key === "sitemap") {
      sitemaps.push(value);
    }
  }

  function isAllowed(targetPath, agent = "*") {
    const targetGroups = groups.filter((g) => g.userAgent === agent.toLowerCase() || g.userAgent === "*");
    if (targetGroups.length === 0) return true;
    let bestRule = { type: "allow", len: 0 };
    for (const grp of targetGroups) {
      for (const a of grp.allow) {
        if (a && targetPath.startsWith(a) && a.length >= bestRule.len) {
          bestRule = { type: "allow", len: a.length };
        }
      }
      for (const d of grp.disallow) {
        if (d && targetPath.startsWith(d) && d.length > bestRule.len) {
          bestRule = { type: "disallow", len: d.length };
        }
      }
    }
    return bestRule.type === "allow";
  }

  return { groups, sitemaps, isAllowed, raw: text };
}

/**
 * Parse /llms.txt markdown/text resource.
 * @param {string} text
 */
export function parseLlmsTxt(text) {
  assert(typeof text === "string" && text.trim().length > 0, "Empty llms.txt");
  const lines = text.split(/\r?\n/);
  const markdownLinks = [];
  const mdRe = /\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g;
  let m;
  while ((m = mdRe.exec(text)) !== null) {
    markdownLinks.push({ label: m[1], url: m[2] });
  }
  const urlMatches = text.match(/https?:\/\/[^\s)>"']+|\/students\/[a-z0-9-]+|\/directory/gi) || [];
  return {
    raw: text,
    lines,
    markdownLinks,
    urls: [...new Set(urlMatches)],
  };
}

/**
 * Extract internal hrefs from <nav> and <footer> (or full HTML).
 * @param {string} html
 * @param {string} baseUrl
 * @returns {string[]}
 */
export function extractInternalLinks(html, baseUrl, { navAndFooterOnly = false } = {}) {
  let targetHtml = html;
  if (navAndFooterOnly) {
    const navMatches = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi) || [];
    const footerMatches = html.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi) || [];
    targetHtml = [...navMatches, ...footerMatches].join("\n");
  }
  const base = new URL(baseUrl);
  const hrefs = new Set();
  const re = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m;
  while ((m = re.exec(targetHtml)) !== null) {
    const rawHref = decodeHtmlEntities((m[1] ?? m[2] ?? "").trim());
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) {
      continue;
    }
    if (rawHref.toLowerCase().startsWith("javascript:")) {
      throw new AssertionError(`Dangerous javascript: href detected: ${rawHref}`);
    }
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.origin === base.origin) {
        hrefs.add(resolved.pathname + resolved.search);
      }
    } catch {
      // ignore invalid relative
    }
  }
  return [...hrefs];
}

const DEFAULT_SECRET_PATTERNS = [
  /DATABASE_URL\s*=/i,
  /JWT_SECRET\s*=/i,
  /GEMINI_API_KEY\s*=/i,
  /OPENAI_API_KEY\s*=/i,
  /ANTHROPIC_API_KEY\s*=/i,
  /NVIDIA_API_KEY\s*=/i,
  /SUPABASE_SERVICE_ROLE_KEY/i,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{25,}\b/,
  /\bnvapi-[A-Za-z0-9_-]{20,}\b/,
  /<untrusted_student_document>/i,
  /You are an accurate academic profile extraction assistant/i,
  /PrismaClientKnownRequestError/,
  /PrismaClientValidationError/,
];

/**
 * Ensure payload (string or JSON-serializable object) does not leak private strings or secrets.
 * @param {unknown} payload
 * @param {string[]} [forbiddenStrings=[]]
 * @param {string} [context="payload"]
 */
export function assertNoLeak(payload, forbiddenStrings = [], context = "payload") {
  const serialized = typeof payload === "string" ? payload : JSON.stringify(payload || "");
  for (const s of forbiddenStrings) {
    if (!s) continue;
    if (serialized.toLowerCase().includes(String(s).toLowerCase())) {
      throw new AssertionError(`${context} leaked forbidden string: ${JSON.stringify(s)}`);
    }
  }
  for (const pattern of DEFAULT_SECRET_PATTERNS) {
    if (pattern.test(serialized)) {
      throw new AssertionError(`${context} matched secret/internal leak pattern: ${pattern}`);
    }
  }
}
