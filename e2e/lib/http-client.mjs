/**
 * Zero-dependency Node 20 HTTP client & CookieJar for opaque-box E2E tests.
 * Uses native fetch, FormData, Blob, and Headers.prototype.getSetCookie().
 */

export class CookieJar {
  constructor() {
    /** @type {Map<string, { name: string, value: string, path: string, httpOnly: boolean, sameSite: string | null, secure: boolean, expiresAt: number | null, raw: string }>} */
    this.cookies = new Map();
  }

  /**
   * @param {Headers} headers
   * @param {string} [requestPath="/"]
   */
  capture(headers, requestPath = "/") {
    let setCookies = [];
    if (headers && typeof headers.getSetCookie === "function") {
      setCookies = headers.getSetCookie();
    } else if (headers && typeof headers.get === "function") {
      const single = headers.get("set-cookie");
      if (single) setCookies = [single];
    }

    for (const raw of setCookies) {
      this.#parseAndStore(raw, requestPath);
    }
  }

  /**
   * @param {string} raw
   * @param {string} requestPath
   */
  #parseAndStore(raw, requestPath) {
    if (!raw || typeof raw !== "string") return;
    const parts = raw.split(";").map((p) => p.trim());
    const [nameVal, ...attrs] = parts;
    if (!nameVal) return;

    const eqIdx = nameVal.indexOf("=");
    if (eqIdx <= 0) return;

    const name = nameVal.slice(0, eqIdx).trim();
    const value = nameVal.slice(eqIdx + 1).trim();

    let cookiePath = "/";
    if (requestPath && requestPath.startsWith("/")) {
      const lastSlash = requestPath.lastIndexOf("/");
      cookiePath = lastSlash > 0 ? requestPath.slice(0, lastSlash) : "/";
    }

    let hasExplicitPath = false;
    let httpOnly = false;
    let secure = false;
    let sameSite = null;
    let expiresAt = null;
    let shouldDelete = value === "" || value === '""';

    for (const attr of attrs) {
      const attrEq = attr.indexOf("=");
      const k = (attrEq === -1 ? attr : attr.slice(0, attrEq)).trim().toLowerCase();
      const v = attrEq === -1 ? "" : attr.slice(attrEq + 1).trim();

      if (k === "path" && v) {
        cookiePath = v;
        hasExplicitPath = true;
      } else if (k === "httponly") {
        httpOnly = true;
      } else if (k === "secure") {
        secure = true;
      } else if (k === "samesite") {
        sameSite = v || null;
      } else if (k === "max-age") {
        const seconds = Number(v);
        if (!Number.isNaN(seconds)) {
          if (seconds <= 0) {
            shouldDelete = true;
          } else {
            expiresAt = Date.now() + seconds * 1000;
          }
        }
      } else if (k === "expires") {
        const ts = Date.parse(v);
        if (!Number.isNaN(ts)) {
          if (ts <= Date.now()) {
            shouldDelete = true;
          } else if (expiresAt === null) {
            expiresAt = ts;
          }
        }
      }
    }

    const key = `${name}@@${cookiePath}`;
    if (shouldDelete) {
      // Delete matching cookie by name+path, or any cookie with same name if path is "/" or Path= was omitted
      this.cookies.delete(key);
      if (cookiePath === "/" || !hasExplicitPath) {
        for (const existingKey of [...this.cookies.keys()]) {
          if (existingKey.startsWith(`${name}@@`)) {
            this.cookies.delete(existingKey);
          }
        }
      }
      return;
    }

    this.cookies.set(key, {
      name,
      value,
      path: cookiePath,
      httpOnly,
      sameSite,
      secure,
      expiresAt,
      raw,
    });
  }

  /**
   * @param {string} [requestPath="/"]
   * @returns {string}
   */
  getHeader(requestPath = "/") {
    const cleanPath = requestPath.split("?")[0] || "/";
    const now = Date.now();
    const pairs = [];

    for (const [key, cookie] of this.cookies.entries()) {
      if (cookie.expiresAt !== null && cookie.expiresAt <= now) {
        this.cookies.delete(key);
        continue;
      }
      if (this.#pathMatches(cleanPath, cookie.path)) {
        pairs.push(`${cookie.name}=${cookie.value}`);
      }
    }
    return pairs.join("; ");
  }

  /**
   * @param {string} reqPath
   * @param {string} cookiePath
   */
  #pathMatches(reqPath, cookiePath) {
    if (!cookiePath || cookiePath === "/") return true;
    if (reqPath === cookiePath) return true;
    const prefix = cookiePath.endsWith("/") ? cookiePath : `${cookiePath}/`;
    return reqPath.startsWith(prefix);
  }

  /**
   * @param {string} name
   * @param {string} value
   * @param {string} [path="/"]
   */
  setRawCookie(name, value, path = "/") {
    this.cookies.set(`${name}@@${path}`, {
      name,
      value,
      path,
      httpOnly: false,
      sameSite: null,
      secure: false,
      expiresAt: null,
      raw: `${name}=${value}; Path=${path}`,
    });
  }

  /** @param {string} name */
  getCookie(name) {
    for (const cookie of this.cookies.values()) {
      if (cookie.name === name) return cookie;
    }
    return null;
  }

  /** @returns {Array<{ name: string, value: string, path: string, httpOnly: boolean, sameSite: string | null, secure: boolean }>} */
  getAll() {
    const now = Date.now();
    const out = [];
    for (const [key, c] of this.cookies.entries()) {
      if (c.expiresAt !== null && c.expiresAt <= now) {
        this.cookies.delete(key);
        continue;
      }
      out.push({ ...c });
    }
    return out;
  }

  clear() {
    this.cookies.clear();
  }
}

/**
 * @param {string} baseUrl
 * @param {{ jar?: CookieJar, defaultTimeoutMs?: number }} [options]
 */
export function createHttpClient(baseUrl, options = {}) {
  const cleanBaseUrl = baseUrl.replace(/\/+$/, "");
  const jar = options.jar || new CookieJar();
  const defaultTimeoutMs = options.defaultTimeoutMs || 30000;

  /**
   * @param {string} pathOrUrl
   */
  function resolveUrl(pathOrUrl) {
    if (/^https?:\/\//i.test(pathOrUrl)) {
      return pathOrUrl;
    }
    const p = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
    return `${cleanBaseUrl}${p}`;
  }

  /**
   * @param {string} pathOrUrl
   * @param {{
   *   method?: string,
   *   headers?: Record<string, string>,
   *   body?: BodyInit | null,
   *   redirect?: "follow" | "manual",
   *   timeoutMs?: number,
   *   captureCookies?: boolean,
   *   omitJarCookies?: boolean
   * }} [reqOpts]
   */
  async function request(pathOrUrl, reqOpts = {}) {
    const {
      method = "GET",
      headers = {},
      body = undefined,
      redirect = "follow",
      timeoutMs = defaultTimeoutMs,
      captureCookies = true,
      omitJarCookies = false,
    } = reqOpts;

    let currentUrl = resolveUrl(pathOrUrl);
    let currentMethod = method.toUpperCase();
    let currentBody = body;
    let hops = 0;
    const maxHops = 10;

    while (true) {
      const parsed = new URL(currentUrl);
      const reqHeaders = new Headers(headers);

      if (!omitJarCookies && !reqHeaders.has("cookie")) {
        const cookieHeader = jar.getHeader(parsed.pathname);
        if (cookieHeader) {
          reqHeaders.set("cookie", cookieHeader);
        }
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      let res;
      try {
        res = await fetch(currentUrl, {
          method: currentMethod,
          headers: reqHeaders,
          body: currentMethod === "GET" || currentMethod === "HEAD" ? undefined : currentBody,
          redirect: "manual",
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (captureCookies) {
        jar.capture(res.headers, parsed.pathname);
      }

      const isRedirect = res.status >= 300 && res.status < 400 && res.headers.has("location");
      if (redirect === "follow" && isRedirect && hops < maxHops) {
        // Consume body to avoid leaking sockets
        await res.arrayBuffer().catch(() => {});
        const loc = res.headers.get("location");
        currentUrl = new URL(loc, currentUrl).toString();
        if (res.status === 301 || res.status === 302 || res.status === 303) {
          if (currentMethod !== "GET" && currentMethod !== "HEAD") {
            currentMethod = "GET";
            currentBody = undefined;
          }
        }
        hops += 1;
        continue;
      }

      const ab = await res.arrayBuffer();
      const buffer = Buffer.from(ab);
      const rawText = buffer.toString("utf8");

      return {
        status: res.status,
        ok: res.status >= 200 && res.status < 300,
        headers: res.headers,
        redirected: hops > 0,
        url: currentUrl,
        buffer,
        rawText,
        json() {
          if (!rawText) return null;
          return JSON.parse(rawText);
        },
      };
    }
  }

  function safeParseJson(rawText) {
    if (!rawText) return null;
    try {
      return JSON.parse(rawText);
    } catch {
      return null;
    }
  }

  async function getJson(path, opts = {}) {
    const res = await request(path, {
      ...opts,
      method: "GET",
      headers: { Accept: "application/json", ...(opts.headers || {}) },
    });
    return { ...res, data: safeParseJson(res.rawText) };
  }

  async function postJson(path, payload, opts = {}) {
    const res = await request(path, {
      ...opts,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(opts.headers || {}),
      },
      body: JSON.stringify(payload),
    });
    return { ...res, data: safeParseJson(res.rawText) };
  }

  async function patchJson(path, payload, opts = {}) {
    const res = await request(path, {
      ...opts,
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(opts.headers || {}),
      },
      body: JSON.stringify(payload),
    });
    return { ...res, data: safeParseJson(res.rawText) };
  }

  async function deleteJson(path, opts = {}) {
    const res = await request(path, {
      ...opts,
      method: "DELETE",
      headers: {
        Accept: "application/json",
        ...(opts.headers || {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    return { ...res, data: safeParseJson(res.rawText) };
  }

  async function getHtml(path, opts = {}) {
    const res = await request(path, {
      ...opts,
      method: "GET",
      headers: { Accept: "text/html,application/xhtml+xml,*/*", ...(opts.headers || {}) },
    });
    return { ...res, text: res.rawText };
  }

  async function getText(path, opts = {}) {
    const res = await request(path, {
      ...opts,
      method: "GET",
      headers: { Accept: "*/*", ...(opts.headers || {}) },
    });
    return { ...res, text: res.rawText };
  }

  /**
   * @param {string} path
   * @param {{
   *   fieldName?: string,
   *   filename?: string | null,
   *   mimeType?: string,
   *   buffer?: Buffer | Uint8Array | null,
   *   extraFields?: Record<string, string>
   * }} uploadOpts
   */
  async function uploadFile(path, uploadOpts = {}, reqOpts = {}) {
    const {
      fieldName = "file",
      filename = "resume.pdf",
      mimeType = "application/pdf",
      buffer = null,
      extraFields = {},
    } = uploadOpts;

    const form = new FormData();
    for (const [k, v] of Object.entries(extraFields)) {
      form.append(k, String(v));
    }
    if (buffer !== null && filename !== null) {
      const blob = new Blob([buffer], { type: mimeType });
      form.append(fieldName, blob, filename);
    }

    const res = await request(path, {
      ...reqOpts,
      method: "POST",
      headers: { Accept: "application/json", ...(reqOpts.headers || {}) },
      body: form,
    });
    return { ...res, data: safeParseJson(res.rawText) };
  }

  /**
   * @param {string} path
   * @param {string | Buffer} rawBody
   * @param {string} contentType
   */
  async function sendRawMultipart(path, rawBody, contentType, reqOpts = {}) {
    const res = await request(path, {
      ...reqOpts,
      method: "POST",
      headers: {
        "Content-Type": contentType,
        Accept: "application/json",
        ...(reqOpts.headers || {}),
      },
      body: rawBody,
    });
    return { ...res, data: safeParseJson(res.rawText) };
  }

  async function sendRawJson(path, method, rawString, reqOpts = {}) {
    const res = await request(path, {
      ...reqOpts,
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(reqOpts.headers || {}),
      },
      body: rawString,
    });
    return { ...res, data: safeParseJson(res.rawText) };
  }

  return {
    baseUrl: cleanBaseUrl,
    jar,
    request,
    getJson,
    postJson,
    patchJson,
    deleteJson,
    getHtml,
    getText,
    uploadFile,
    sendRawMultipart,
    sendRawJson,
  };
}
