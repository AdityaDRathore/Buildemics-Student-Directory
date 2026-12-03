/**
 * Unified Headless Browser Adapter (zero-dependency Chrome CDP primary + optional Playwright).
 * Supports desktop (1440x900) and mobile (390x844) emulation, React-compatible form input,
 * file input uploads, clipboard verification, layout overflow/image audits, and console/network telemetry.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CdpClient } from "./cdp-client.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const E2E_ROOT = path.resolve(__dirname, "..");

const CHROME_CANDIDATES = [
  process.env.E2E_CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

function findChromeBinary() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`No Chrome/Chromium binary found. Checked: ${CHROME_CANDIDATES.join(", ")}`);
}

const activeTempDirs = new Set();
const activeProcesses = new Set();

function cleanupAllOnExit() {
  for (const proc of activeProcesses) {
    try {
      proc.kill("SIGKILL");
    } catch {
      // ignore
    }
  }
  activeProcesses.clear();
  for (const dir of activeTempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
  activeTempDirs.clear();
}

process.once("exit", cleanupAllOnExit);

/**
 * Clean up any leftover .chrome-tmp-* folders in e2e/.
 */
export function cleanupStaleChromeDirs() {
  try {
    const entries = fs.readdirSync(E2E_ROOT, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.isDirectory() && ent.name.startsWith(".chrome-tmp-")) {
        fs.rmSync(path.join(E2E_ROOT, ent.name), { recursive: true, force: true });
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Try loading optional playwright / playwright-core if installed in workspace.
 */
async function tryLoadPlaywright() {
  if (process.env.E2E_FORCE_CDP === "1") return null;
  for (const pkg of ["playwright", "playwright-core"]) {
    try {
      const mod = await import(pkg);
      const pw = mod.default || mod;
      if (pw && pw.chromium) return pw;
    } catch {
      // not installed
    }
  }
  return null;
}

class CdpBrowserSession {
  /**
   * @param {{ chromeProcess: import("node:child_process").ChildProcess, cdp: CdpClient, userDataDir: string }} opts
   */
  constructor({ chromeProcess, cdp, userDataDir }) {
    this.driver = "cdp";
    this.chromeProcess = chromeProcess;
    this.cdp = cdp;
    this.userDataDir = userDataDir;
    this.targetId = null;
    this.sessionId = null;
    this.viewportWidth = 1440;
    this.viewportHeight = 900;
    this.autoAcceptDialogs = true;
    this.telemetry = this.#emptyTelemetry();
    this.requestUrlById = new Map();
    this.closed = false;
  }

  #emptyTelemetry() {
    return {
      consoleErrors: [],
      pageErrors: [],
      networkFailures: [],
      httpErrors: [],
      dialogs: [],
    };
  }

  async init() {
    const { targetId } = await this.cdp.send("Target.createTarget", { url: "about:blank" });
    this.targetId = targetId;
    const { sessionId } = await this.cdp.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    this.sessionId = sessionId;

    await this.#cmd("Page.enable");
    await this.#cmd("Runtime.enable");
    await this.#cmd("Log.enable");
    await this.#cmd("Network.enable");
    await this.#cmd("DOM.enable");

    this.cdp.on("Runtime.consoleAPICalled", (params, sid) => {
      if (sid !== this.sessionId) return;
      if (params.type === "error") {
        const text = (params.args || []).map((a) => a.value ?? a.description ?? JSON.stringify(a)).join(" ");
        this.telemetry.consoleErrors.push(text);
      }
    });

    this.cdp.on("Runtime.exceptionThrown", (params, sid) => {
      if (sid !== this.sessionId) return;
      const details = params.exceptionDetails || {};
      const msg = details.exception?.description || details.text || "Uncaught page exception";
      this.telemetry.pageErrors.push(msg);
    });

    this.cdp.on("Log.entryAdded", (params, sid) => {
      if (sid !== this.sessionId) return;
      const entry = params.entry || {};
      if (entry.level === "error") {
        this.telemetry.consoleErrors.push(`${entry.source || "log"}: ${entry.text || ""}`);
      }
    });

    this.cdp.on("Network.requestWillBeSent", (params, sid) => {
      if (sid !== this.sessionId) return;
      if (params.requestId && params.request?.url) {
        this.requestUrlById.set(params.requestId, params.request.url);
      }
    });

    this.cdp.on("Network.loadingFailed", (params, sid) => {
      if (sid !== this.sessionId) return;
      if (params.canceled) return;
      const url = this.requestUrlById.get(params.requestId) || "(unknown)";
      this.telemetry.networkFailures.push({
        url,
        errorText: params.errorText || "loadingFailed",
        type: params.type || "Other",
      });
    });

    this.cdp.on("Network.responseReceived", (params, sid) => {
      if (sid !== this.sessionId) return;
      const res = params.response || {};
      if (typeof res.status === "number" && res.status >= 400) {
        this.telemetry.httpErrors.push({
          url: res.url,
          status: res.status,
          type: params.type || "Other",
        });
      }
    });

    this.cdp.on("Page.javascriptDialogOpening", async (params, sid) => {
      if (sid !== this.sessionId) return;
      this.telemetry.dialogs.push({
        type: params.type,
        message: params.message,
      });
      try {
        await this.#cmd("Page.handleJavaScriptDialog", {
          accept: this.autoAcceptDialogs,
        });
      } catch {
        // ignore
      }
    });

    await this.setViewport(1440, 900, { mobile: false });
  }

  #cmd(method, params = {}) {
    return this.cdp.send(method, params, this.sessionId);
  }

  clearTelemetry() {
    this.telemetry = this.#emptyTelemetry();
  }

  /**
   * @param {{ allowErrorUrls?: Array<string | RegExp>, ignoreConsolePatterns?: Array<string | RegExp> }} [opts]
   */
  getTelemetry(opts = {}) {
    const allowErrorUrls = opts.allowErrorUrls || [];
    const ignoreConsolePatterns = opts.ignoreConsolePatterns || [];

    const matchesAny = (value, patterns) =>
      patterns.some((p) => (p instanceof RegExp ? p.test(value) : String(value).includes(String(p))));

    return {
      consoleErrors: this.telemetry.consoleErrors.filter((m) => !matchesAny(m, ignoreConsolePatterns)),
      pageErrors: [...this.telemetry.pageErrors],
      networkFailures: this.telemetry.networkFailures.filter((f) => !matchesAny(f.url, allowErrorUrls)),
      httpErrors: this.telemetry.httpErrors.filter((e) => !matchesAny(e.url, allowErrorUrls)),
      dialogs: [...this.telemetry.dialogs],
    };
  }

  async setViewport(width, height, { mobile = false } = {}) {
    this.viewportWidth = width;
    this.viewportHeight = height;
    await this.#cmd("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
  }

  async grantClipboardPermissions(origin) {
    try {
      await this.cdp.send("Browser.grantPermissions", {
        permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
        origin,
      });
    } catch {
      // ignore if unsupported
    }
  }

  /**
   * @param {Array<{ name: string, value: string, path?: string }>} cookies
   * @param {string} baseUrl
   */
  async setCookies(cookies, baseUrl) {
    const parsed = new URL(baseUrl);
    for (const c of cookies) {
      await this.#cmd("Network.setCookie", {
        name: c.name,
        value: c.value,
        domain: parsed.hostname,
        path: c.path || "/",
        httpOnly: Boolean(c.httpOnly),
        secure: parsed.protocol === "https:",
      });
    }
  }

  async clearCookies() {
    await this.#cmd("Network.clearBrowserCookies");
  }

  /**
   * @param {string} url
   * @param {{ waitMs?: number, timeoutMs?: number }} [opts]
   */
  async goto(url, opts = {}) {
    const { waitMs = 400, timeoutMs = 20000 } = opts;

    const loaded = new Promise((resolve) => {
      let done = false;
      const off = this.cdp.on("Page.loadEventFired", (_p, sid) => {
        if (sid === this.sessionId && !done) {
          done = true;
          off();
          resolve();
        }
      });
      setTimeout(() => {
        if (!done) {
          done = true;
          off();
          resolve();
        }
      }, timeoutMs);
    });

    await this.#cmd("Page.navigate", { url });
    await loaded;
    await this.waitForCondition(
      () => document.readyState === "complete" || document.readyState === "interactive",
      timeoutMs,
    ).catch(() => {});
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }

  async reload(waitMs = 400) {
    const loaded = new Promise((resolve) => {
      let done = false;
      const off = this.cdp.on("Page.loadEventFired", (_p, sid) => {
        if (sid === this.sessionId && !done) {
          done = true;
          off();
          resolve();
        }
      });
      setTimeout(() => {
        if (!done) {
          done = true;
          off();
          resolve();
        }
      }, 15000);
    });
    await this.#cmd("Page.reload", {});
    await loaded;
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
  }

  /**
   * Evaluate a function or JS expression in page context.
   * @param {Function | string} fnOrExpr
   * @param {...any} args
   */
  async evaluate(fnOrExpr, ...args) {
    const expression =
      typeof fnOrExpr === "function"
        ? `(${fnOrExpr.toString()})(...${JSON.stringify(args)})`
        : String(fnOrExpr);

    const res = await this.#cmd("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });

    if (res.exceptionDetails) {
      const msg =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        "Runtime.evaluate exception";
      throw new Error(`Browser evaluate failed: ${msg}`);
    }
    return res.result ? res.result.value : undefined;
  }

  async getUrl() {
    return this.evaluate(() => window.location.href);
  }

  async getTitle() {
    return this.evaluate(() => document.title);
  }

  async getText() {
    return this.evaluate(() => (document.body ? document.body.innerText : ""));
  }

  async getHtml() {
    return this.evaluate(() => document.documentElement.outerHTML);
  }

  async waitForCondition(fn, timeoutMs = 10000, ...args) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ok = await this.evaluate(fn, ...args).catch(() => false);
      if (ok) return true;
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
  }

  async waitForSelector(selector, timeoutMs = 10000) {
    return this.waitForCondition(
      (sel) => Boolean(document.querySelector(sel)),
      timeoutMs,
      selector,
    );
  }

  async waitForText(textOrRegex, timeoutMs = 10000) {
    const isRegex = textOrRegex instanceof RegExp;
    const source = isRegex ? textOrRegex.source : String(textOrRegex);
    const flags = isRegex ? textOrRegex.flags : "";

    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const bodyText = await this.getText().catch(() => "");
      const matched = isRegex
        ? new RegExp(source, flags).test(bodyText)
        : bodyText.includes(source);
      if (matched) return true;
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error(`Timed out waiting for text: ${textOrRegex}`);
  }

  async clickSelector(selector) {
    const found = await this.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      el.scrollIntoView({ block: "center", inline: "center" });
      el.click();
      return true;
    }, selector);
    if (!found) {
      throw new Error(`clickSelector: element not found for ${selector}`);
    }
  }

  async clickByText(textOrRegex, { selector = "button, a, [role='button'], summary, label" } = {}) {
    const isRegex = textOrRegex instanceof RegExp;
    const pattern = isRegex ? textOrRegex.source : String(textOrRegex);
    const flags = isRegex ? textOrRegex.flags.replace(/g/g, "") : "";

    const clicked = await this.evaluate(
      (sel, pat, fl, isRe) => {
        const nodes = Array.from(document.querySelectorAll(sel));
        const re = isRe ? new RegExp(pat, fl) : null;
        for (const el of nodes) {
          if (el.disabled === true || el.getAttribute("aria-disabled") === "true") {
            continue;
          }
          const txt = (el.innerText || el.textContent || el.getAttribute("aria-label") || "").trim();
          const hit = re ? re.test(txt) : txt.toLowerCase().includes(pat.toLowerCase());
          if (hit) {
            el.scrollIntoView({ block: "center", inline: "center" });
            el.click();
            return txt;
          }
        }
        return null;
      },
      selector,
      pattern,
      flags,
      isRegex,
    );
    if (!clicked) {
      throw new Error(`clickByText: no element matching ${textOrRegex}`);
    }
    return clicked;
  }

  /**
   * React-compatible controlled input fill.
   */
  async fillSelector(selector, value) {
    const ok = await this.evaluate((sel, val) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      el.focus();
      if (el.tagName === "SELECT") {
        const options = Array.from(el.options || []);
        const exactVal = options.find((o) => o.value === val);
        if (exactVal) {
          el.value = exactVal.value;
        } else {
          const byText = options.find(
            (o) =>
              o.value.toLowerCase() === val.toLowerCase() ||
              (o.textContent || "").trim().toLowerCase() === val.toLowerCase(),
          );
          el.value = byText ? byText.value : val;
        }
      } else {
        const proto =
          el.tagName === "TEXTAREA"
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
        if (descriptor && descriptor.set) {
          descriptor.set.call(el, val);
        } else {
          el.value = val;
        }
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, selector, String(value));
    if (!ok) {
      throw new Error(`fillSelector: element not found for ${selector}`);
    }
  }

  /**
   * Fill an input or textarea found by <label>, placeholder, aria-label, or name.
   */
  async fillByLabel(labelRegex, value) {
    const isRegex = labelRegex instanceof RegExp;
    const pat = isRegex ? labelRegex.source : String(labelRegex);
    const fl = isRegex ? labelRegex.flags.replace(/g/g, "") : "i";

    const ok = await this.evaluate(
      (p, f, val) => {
        const re = new RegExp(p, f);
        let target = null;

        // 1. Check <label> elements
        for (const label of document.querySelectorAll("label")) {
          const txt = (label.innerText || label.textContent || "").trim();
          if (re.test(txt)) {
            if (label.htmlFor) {
              target = document.getElementById(label.htmlFor);
            }
            if (!target) {
              target = label.querySelector("input, textarea, select");
            }
            if (!target && label.parentElement) {
              target = label.parentElement.querySelector("input, textarea, select");
            }
            if (target) break;
          }
        }

        // 2. Fallback: aria-label, placeholder, name, id
        if (!target) {
          for (const el of document.querySelectorAll("input, textarea, select")) {
            const candidate = [
              el.getAttribute("aria-label") || "",
              el.getAttribute("placeholder") || "",
              el.getAttribute("name") || "",
              el.getAttribute("id") || "",
            ].join(" ");
            if (re.test(candidate)) {
              target = el;
              break;
            }
          }
        }

        if (!target) return false;
        target.focus();
        if (target.tagName === "SELECT") {
          const options = Array.from(target.options || []);
          const exactVal = options.find((o) => o.value === val);
          if (exactVal) {
            target.value = exactVal.value;
          } else {
            const byText = options.find(
              (o) =>
                o.value.toLowerCase() === val.toLowerCase() ||
                (o.textContent || "").trim().toLowerCase() === val.toLowerCase(),
            );
            target.value = byText ? byText.value : val;
          }
        } else {
          const proto =
            target.tagName === "TEXTAREA"
              ? HTMLTextAreaElement.prototype
              : HTMLInputElement.prototype;
          const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
          if (descriptor && descriptor.set) {
            descriptor.set.call(target, val);
          } else {
            target.value = val;
          }
        }
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      },
      pat,
      fl,
      String(value),
    );
    if (!ok) {
      throw new Error(`fillByLabel: no input/textarea/select found matching ${labelRegex}`);
    }
  }

  async selectOption(selector, value) {
    const ok = await this.evaluate((sel, val) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      el.value = val;
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, selector, String(value));
    if (!ok) {
      throw new Error(`selectOption: select not found for ${selector}`);
    }
  }

  async setFileInputFiles(selector, filePaths) {
    const doc = await this.#cmd("DOM.getDocument", { depth: -1 });
    const node = await this.#cmd("DOM.querySelector", {
      nodeId: doc.root.nodeId,
      selector,
    });
    if (!node.nodeId) {
      throw new Error(`setFileInputFiles: file input not found for ${selector}`);
    }
    await this.#cmd("DOM.setFileInputFiles", {
      nodeId: node.nodeId,
      files: filePaths.map((p) => path.resolve(p)),
    });
  }

  async auditLayout() {
    return this.evaluate((trackedViewportWidth) => {
      const docEl = document.documentElement;
      const body = document.body;
      const scrollWidth = docEl.scrollWidth;
      const clientWidth = docEl.clientWidth;
      const innerWidth = window.innerWidth;
      const expectedWidth = trackedViewportWidth || clientWidth || innerWidth;
      const effectiveWidth = Math.min(expectedWidth, clientWidth || expectedWidth, innerWidth || expectedWidth);
      const overflow = scrollWidth > effectiveWidth + 1;

      const imgs = Array.from(document.querySelectorAll("img"));
      const brokenImages = imgs
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute("src") || img.alt || "img");

      const bodyStyle = body ? getComputedStyle(body) : null;
      const rootStyle = getComputedStyle(docEl);

      // Collect stylesheet text / CSS custom properties for palette audit
      const cssTexts = [];
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules || [])) {
            cssTexts.push(rule.cssText);
          }
        } catch {
          // ignore cross-origin stylesheet
        }
      }
      const styleTags = Array.from(document.querySelectorAll("style")).map((s) => s.textContent || "");
      const combinedCss = [...cssTexts, ...styleTags].join("\n").toLowerCase();

      return {
        url: window.location.href,
        scrollWidth,
        clientWidth,
        innerWidth,
        effectiveWidth,
        overflow,
        imageCount: imgs.length,
        brokenImages,
        bodyTextLength: body ? body.innerText.trim().length : 0,
        bodyBg: bodyStyle ? bodyStyle.backgroundColor : null,
        bodyColor: bodyStyle ? bodyStyle.color : null,
        fontFamily: bodyStyle ? bodyStyle.fontFamily : null,
        rootCustomPropsSample: rootStyle.cssText ? rootStyle.cssText.slice(0, 500) : "",
        combinedCss,
      };
    }, this.viewportWidth || 0);
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.cdp.close();
    } catch {
      // ignore
    }
    if (this.chromeProcess) {
      activeProcesses.delete(this.chromeProcess);
      try {
        this.chromeProcess.kill("SIGTERM");
      } catch {
        // ignore
      }
      await new Promise((r) => setTimeout(r, 150));
      try {
        if (!this.chromeProcess.killed) this.chromeProcess.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
    if (this.userDataDir) {
      activeTempDirs.delete(this.userDataDir);
      try {
        fs.rmSync(this.userDataDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
}

class PlaywrightBrowserSession {
  constructor(browser, context, page) {
    this.driver = "playwright";
    this.browser = browser;
    this.context = context;
    this.page = page;
    this.viewportWidth = 1440;
    this.viewportHeight = 900;
    this.autoAcceptDialogs = true;
    this.telemetry = {
      consoleErrors: [],
      pageErrors: [],
      networkFailures: [],
      httpErrors: [],
      dialogs: [],
    };
  }

  async init() {
    this.page.on("console", (msg) => {
      if (msg.type() === "error") {
        this.telemetry.consoleErrors.push(msg.text());
      }
    });
    this.page.on("pageerror", (err) => {
      this.telemetry.pageErrors.push(err.message || String(err));
    });
    this.page.on("requestfailed", (req) => {
      this.telemetry.networkFailures.push({
        url: req.url(),
        errorText: req.failure()?.errorText || "requestfailed",
        type: req.resourceType(),
      });
    });
    this.page.on("response", (res) => {
      if (res.status() >= 400) {
        this.telemetry.httpErrors.push({
          url: res.url(),
          status: res.status(),
          type: res.request().resourceType(),
        });
      }
    });
    this.page.on("dialog", async (dialog) => {
      this.telemetry.dialogs.push({ type: dialog.type(), message: dialog.message() });
      if (this.autoAcceptDialogs) await dialog.accept().catch(() => {});
      else await dialog.dismiss().catch(() => {});
    });
    await this.setViewport(1440, 900, { mobile: false });
  }

  clearTelemetry() {
    this.telemetry = { consoleErrors: [], pageErrors: [], networkFailures: [], httpErrors: [], dialogs: [] };
  }

  getTelemetry(opts = {}) {
    const allowErrorUrls = opts.allowErrorUrls || [];
    const ignoreConsolePatterns = opts.ignoreConsolePatterns || [];
    const matchesAny = (value, patterns) =>
      patterns.some((p) => (p instanceof RegExp ? p.test(value) : String(value).includes(String(p))));
    return {
      consoleErrors: this.telemetry.consoleErrors.filter((m) => !matchesAny(m, ignoreConsolePatterns)),
      pageErrors: [...this.telemetry.pageErrors],
      networkFailures: this.telemetry.networkFailures.filter((f) => !matchesAny(f.url, allowErrorUrls)),
      httpErrors: this.telemetry.httpErrors.filter((e) => !matchesAny(e.url, allowErrorUrls)),
      dialogs: [...this.telemetry.dialogs],
    };
  }

  async setViewport(width, height, _opts = {}) {
    this.viewportWidth = width;
    this.viewportHeight = height;
    await this.page.setViewportSize({ width, height });
  }

  async grantClipboardPermissions(origin) {
    await this.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin }).catch(() => {});
  }

  async setCookies(cookies, baseUrl) {
    const parsed = new URL(baseUrl);
    await this.context.addCookies(
      cookies.map((c) => ({
        name: c.name,
        value: c.value,
        domain: parsed.hostname,
        path: c.path || "/",
        httpOnly: Boolean(c.httpOnly),
        secure: parsed.protocol === "https:",
      })),
    );
  }

  async clearCookies() {
    await this.context.clearCookies();
  }

  async goto(url, opts = {}) {
    await this.page.goto(url, { waitUntil: "load", timeout: opts.timeoutMs || 20000 });
    await this.page.waitForTimeout(opts.waitMs ?? 350);
  }

  async reload(waitMs = 350) {
    await this.page.reload({ waitUntil: "load" });
    if (waitMs > 0) await this.page.waitForTimeout(waitMs);
  }

  async evaluate(fnOrExpr, ...args) {
    return this.page.evaluate(fnOrExpr, ...args);
  }

  async getUrl() {
    return this.page.url();
  }

  async getTitle() {
    return this.page.title();
  }

  async getText() {
    return this.page.evaluate(() => (document.body ? document.body.innerText : ""));
  }

  async getHtml() {
    return this.page.content();
  }

  async waitForCondition(fn, timeoutMs = 10000, ...args) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ok = await this.page.evaluate(fn, ...args).catch(() => false);
      if (ok) return true;
      await this.page.waitForTimeout(120);
    }
    throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
  }

  async waitForSelector(selector, timeoutMs = 10000) {
    await this.page.waitForSelector(selector, { timeout: timeoutMs });
    return true;
  }

  async waitForText(textOrRegex, timeoutMs = 10000) {
    const isRegex = textOrRegex instanceof RegExp;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const bodyText = await this.getText().catch(() => "");
      const ok = isRegex ? textOrRegex.test(bodyText) : bodyText.includes(String(textOrRegex));
      if (ok) return true;
      await this.page.waitForTimeout(120);
    }
    throw new Error(`Timed out waiting for text: ${textOrRegex}`);
  }

  async clickSelector(selector) {
    await this.page.click(selector);
  }

  async clickByText(textOrRegex, { selector = "button, a, [role='button'], summary, label" } = {}) {
    const isRegex = textOrRegex instanceof RegExp;
    const pattern = isRegex ? textOrRegex.source : String(textOrRegex);
    const flags = isRegex ? textOrRegex.flags.replace(/g/g, "") : "";
    const clicked = await this.page.evaluate(
      ({ sel, pat, fl, isRe }) => {
        const nodes = Array.from(document.querySelectorAll(sel));
        const re = isRe ? new RegExp(pat, fl) : null;
        for (const el of nodes) {
          if (el.disabled === true || el.getAttribute("aria-disabled") === "true") {
            continue;
          }
          const txt = (el.innerText || el.textContent || el.getAttribute("aria-label") || "").trim();
          const hit = re ? re.test(txt) : txt.toLowerCase().includes(pat.toLowerCase());
          if (hit) {
            el.scrollIntoView({ block: "center" });
            el.click();
            return txt;
          }
        }
        return null;
      },
      { sel: selector, pat: pattern, fl: flags, isRe: isRegex },
    );
    if (!clicked) throw new Error(`clickByText: no element matching ${textOrRegex}`);
    return clicked;
  }

  async fillSelector(selector, value) {
    await this.page.fill(selector, String(value));
  }

  async fillByLabel(labelRegex, value) {
    const isRegex = labelRegex instanceof RegExp;
    const pat = isRegex ? labelRegex.source : String(labelRegex);
    const fl = isRegex ? labelRegex.flags.replace(/g/g, "") : "i";
    const ok = await this.page.evaluate(
      ({ p, f, val }) => {
        const re = new RegExp(p, f);
        let target = null;
        for (const label of document.querySelectorAll("label")) {
          const txt = (label.innerText || label.textContent || "").trim();
          if (re.test(txt)) {
            if (label.htmlFor) target = document.getElementById(label.htmlFor);
            if (!target) target = label.querySelector("input, textarea, select");
            if (!target && label.parentElement) target = label.parentElement.querySelector("input, textarea, select");
            if (target) break;
          }
        }
        if (!target) {
          for (const el of document.querySelectorAll("input, textarea, select")) {
            const candidate = [
              el.getAttribute("aria-label") || "",
              el.getAttribute("placeholder") || "",
              el.getAttribute("name") || "",
              el.getAttribute("id") || "",
            ].join(" ");
            if (re.test(candidate)) {
              target = el;
              break;
            }
          }
        }
        if (!target) return false;
        target.focus();
        if (target.tagName === "SELECT") {
          const options = Array.from(target.options || []);
          const exactVal = options.find((o) => o.value === val);
          if (exactVal) {
            target.value = exactVal.value;
          } else {
            const byText = options.find(
              (o) =>
                o.value.toLowerCase() === val.toLowerCase() ||
                (o.textContent || "").trim().toLowerCase() === val.toLowerCase(),
            );
            target.value = byText ? byText.value : val;
          }
        } else {
          const proto = target.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
          if (descriptor?.set) descriptor.set.call(target, val);
          else target.value = val;
        }
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      },
      { p: pat, f: fl, val: String(value) },
    );
    if (!ok) throw new Error(`fillByLabel: no input/textarea/select found matching ${labelRegex}`);
  }

  async selectOption(selector, value) {
    await this.page.selectOption(selector, String(value));
  }

  async setFileInputFiles(selector, filePaths) {
    await this.page.setInputFiles(selector, filePaths.map((p) => path.resolve(p)));
  }

  async auditLayout() {
    return this.page.evaluate((trackedViewportWidth) => {
      const docEl = document.documentElement;
      const body = document.body;
      const scrollWidth = docEl.scrollWidth;
      const clientWidth = docEl.clientWidth;
      const innerWidth = window.innerWidth;
      const expectedWidth = trackedViewportWidth || clientWidth || innerWidth;
      const effectiveWidth = Math.min(expectedWidth, clientWidth || expectedWidth, innerWidth || expectedWidth);
      const overflow = scrollWidth > effectiveWidth + 1;
      const imgs = Array.from(document.querySelectorAll("img"));
      const brokenImages = imgs
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute("src") || img.alt || "img");
      const bodyStyle = body ? getComputedStyle(body) : null;
      const cssTexts = [];
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules || [])) {
            cssTexts.push(rule.cssText);
          }
        } catch {
          // ignore
        }
      }
      const styleTags = Array.from(document.querySelectorAll("style")).map((s) => s.textContent || "");
      return {
        url: window.location.href,
        scrollWidth,
        clientWidth,
        innerWidth,
        effectiveWidth,
        overflow,
        imageCount: imgs.length,
        brokenImages,
        bodyTextLength: body ? body.innerText.trim().length : 0,
        bodyBg: bodyStyle ? bodyStyle.backgroundColor : null,
        bodyColor: bodyStyle ? bodyStyle.color : null,
        fontFamily: bodyStyle ? bodyStyle.fontFamily : null,
        combinedCss: [...cssTexts, ...styleTags].join("\n").toLowerCase(),
      };
    }, this.viewportWidth || 0);
  }

  async close() {
    await this.browser.close().catch(() => {});
  }
}

/**
 * Launch a headless browser session (Playwright if installed+working, else native Chrome CDP).
 * @param {{ tempBaseDir?: string }} [options]
 * @returns {Promise<CdpBrowserSession | PlaywrightBrowserSession>}
 */
export async function launchBrowser(options = {}) {
  const pw = await tryLoadPlaywright();
  if (pw) {
    try {
      const chromePath = findChromeBinary();
      const browser = await pw.chromium.launch({
        headless: true,
        executablePath: chromePath,
        args: ["--no-sandbox", "--disable-gpu"],
      });
      const context = await browser.newContext();
      const page = await context.newPage();
      const session = new PlaywrightBrowserSession(browser, context, page);
      await session.init();
      return session;
    } catch {
      // Fallback to native CDP below
    }
  }

  const chromePath = findChromeBinary();
  const baseDir = options.tempBaseDir || E2E_ROOT;
  const userDataDir = path.join(
    baseDir,
    `.chrome-tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`,
  );
  fs.mkdirSync(userDataDir, { recursive: true });
  activeTempDirs.add(userDataDir);

  const args = [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ];

  const proc = spawn(chromePath, args, {
    stdio: ["ignore", "pipe", "pipe"],
  });
  activeProcesses.add(proc);

  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = "";
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools WS URL. stderr:\n${stderrBuf}`));
    }, 15000);

    const onData = (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        proc.stderr.off("data", onData);
        resolve(match[1].trim());
      }
    };

    proc.stderr.on("data", onData);
    proc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited prematurely (${code}). stderr:\n${stderrBuf}`));
    });
  }).catch((err) => {
    try {
      proc.kill("SIGKILL");
    } catch {
      // ignore
    }
    activeProcesses.delete(proc);
    activeTempDirs.delete(userDataDir);
    fs.rmSync(userDataDir, { recursive: true, force: true });
    throw err;
  });

  const cdp = await CdpClient.connect(wsUrl);
  const session = new CdpBrowserSession({
    chromeProcess: proc,
    cdp,
    userDataDir,
  });
  await session.init();
  return session;
}

/**
 * Helper to ensure temp directory exists outside /tmp if caller wants OS fallback.
 */
export function getDefaultTempDir() {
  return os.tmpdir();
}
