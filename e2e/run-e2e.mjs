#!/usr/bin/env node
/**
 * Buildemics Student Public Directory — Opaque-Box E2E Test Runner
 * Zero external npm dependencies (Node 20 ESM).
 */

import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { materializeFixtures, validateFixtures } from "./lib/pdf-builder.mjs";
import { createHttpClient } from "./lib/http-client.mjs";
import { cleanupStaleChromeDirs } from "./lib/browser.mjs";
import { SkipTestError } from "./lib/helpers.mjs";

import { tier1Tests } from "./tiers/tier1-features.mjs";
import { tier2Tests } from "./tiers/tier2-boundaries.mjs";
import { tier3Tests } from "./tiers/tier3-cross-feature.mjs";
import { tier4Tests } from "./tiers/tier4-scenarios.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, "fixtures");

function parseArgs(argv) {
  const opts = {
    tier: "all",
    baseUrl: process.env.BASE_URL || "http://localhost:3000",
    dryRun: false,
    list: false,
    failFast: false,
    json: false,
    adminEmail: process.env.E2E_ADMIN_EMAIL || "",
    adminPassword: process.env.E2E_ADMIN_PASSWORD || "",
    skipSubmissionDocs: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--list") opts.list = true;
    else if (arg === "--fail-fast") opts.failFast = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--skip-submission-docs") opts.skipSubmissionDocs = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg.startsWith("--tier=")) opts.tier = arg.slice("--tier=".length);
    else if (arg === "--tier" && argv[i + 1]) opts.tier = argv[++i];
    else if (arg.startsWith("--base-url=")) opts.baseUrl = arg.slice("--base-url=".length);
    else if (arg === "--base-url" && argv[i + 1]) opts.baseUrl = argv[++i];
    else if (arg.startsWith("--admin-email=")) opts.adminEmail = arg.slice("--admin-email=".length);
    else if (arg === "--admin-email" && argv[i + 1]) opts.adminEmail = argv[++i];
    else if (arg.startsWith("--admin-password=")) opts.adminPassword = arg.slice("--admin-password=".length);
    else if (arg === "--admin-password" && argv[i + 1]) opts.adminPassword = argv[++i];
    else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  opts.baseUrl = opts.baseUrl.replace(/\/+$/, "");
  return opts;
}

function parseTierSelection(tierStr) {
  if (!tierStr || tierStr === "all") return new Set([1, 2, 3, 4]);
  const selected = new Set();
  for (const part of tierStr.split(",").map((s) => s.trim()).filter(Boolean)) {
    const n = Number(part);
    if (![1, 2, 3, 4].includes(n)) {
      throw new Error(`Invalid tier "${part}". Use 1, 2, 3, 4, comma-separated, or "all".`);
    }
    selected.add(n);
  }
  if (selected.size === 0) {
    throw new Error("No tiers selected.");
  }
  return selected;
}

function validateSuiteMetadata(allTests) {
  if (allTests.length < 149) {
    throw new Error(`Expected >= 149 tests across Tiers 1-4, found ${allTests.length}`);
  }
  const seenIds = new Set();
  for (const t of allTests) {
    if (!t || typeof t !== "object") {
      throw new Error("Invalid test entry (not an object)");
    }
    if (typeof t.id !== "string" || !t.id.trim()) {
      throw new Error("Test entry missing string id");
    }
    if (seenIds.has(t.id)) {
      throw new Error(`Duplicate test ID detected: ${t.id}`);
    }
    seenIds.add(t.id);

    if (![1, 2, 3, 4].includes(t.tier)) {
      throw new Error(`Test ${t.id} has invalid tier: ${t.tier}`);
    }
    if (!Array.isArray(t.featureIds) || t.featureIds.length === 0) {
      throw new Error(`Test ${t.id} missing non-empty featureIds array`);
    }
    if (typeof t.name !== "string" || !t.name.trim()) {
      throw new Error(`Test ${t.id} missing non-empty name`);
    }
    if (typeof t.run !== "function") {
      throw new Error(`Test ${t.id} missing run() function`);
    }
  }
}

async function checkServerHealth(baseUrl) {
  const client = createHttpClient(baseUrl, { defaultTimeoutMs: 5000 });
  let lastErr = "";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await client.getJson("/api/health");
      if (res.status === 200 && res.data?.ok === true && res.data?.db === "connected") {
        return res.data;
      }
      lastErr = `HTTP ${res.status}: ${res.rawText}`;
    } catch (err) {
      lastErr = err.message;
    }
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error(`Pre-flight GET ${baseUrl}/api/health failed: ${lastErr}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      [
        "Usage: node e2e/run-e2e.mjs [options]",
        "  --tier=1|2|3|4|all         Run specific tier(s) (default: all)",
        "  --base-url=<url>           Target app URL (default: http://localhost:3000)",
        "  --dry-run                  Validate tests & PDF fixtures without hitting server",
        "  --list                     List selected test IDs and names",
        "  --fail-fast                Stop immediately on first failure",
        "  --json                     Output machine-readable JSON report",
        "  --admin-email=<email>      Optional admin email for positive admin tests",
        "  --admin-password=<pw>      Optional admin password for positive admin tests",
        "  --skip-submission-docs     Skip submission markdown file audit in E2E-T4-05",
      ].join("\n"),
    );
    process.exit(0);
  }

  const selectedTiers = parseTierSelection(opts.tier);
  const allTests = [...tier1Tests, ...tier2Tests, ...tier3Tests, ...tier4Tests];
  validateSuiteMetadata(allTests);

  // Always ensure & validate fixtures
  materializeFixtures(FIXTURES_DIR);
  const fixtureAudit = validateFixtures(FIXTURES_DIR);

  const testsToRun = allTests.filter((t) => selectedTiers.has(t.tier));

  if (opts.dryRun || opts.list) {
    const countsByTier = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const t of allTests) countsByTier[t.tier] += 1;

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            mode: opts.dryRun ? "dry-run" : "list",
            totalTests: allTests.length,
            selectedTests: testsToRun.length,
            countsByTier,
            fixtures: fixtureAudit,
            tests: opts.list
              ? testsToRun.map((t) => ({ id: t.id, tier: t.tier, featureIds: t.featureIds, name: t.name }))
              : undefined,
          },
          null,
          2,
        ),
      );
    } else {
      if (opts.list) {
        for (const t of testsToRun) {
          console.log(`[T${t.tier}] ${t.id.padEnd(14)} (${t.featureIds.join(",")}) — ${t.name}`);
        }
        console.log("");
      }
      console.log(`E2E Suite Validation OK: ${allTests.length} total tests (T1=${countsByTier[1]}, T2=${countsByTier[2]}, T3=${countsByTier[3]}, T4=${countsByTier[4]}), ${testsToRun.length} selected.`);
      console.log(`Fixtures validated (${fixtureAudit.length}/8):`);
      for (const f of fixtureAudit) {
        console.log(`  - ${f.name} (${f.bytes} bytes, magic="${f.magic}"${f.extractedChars !== null ? `, pdftotext=${f.extractedChars} chars` : ""})`);
      }
    }
    if (opts.dryRun) {
      process.exit(0);
    }
    if (opts.list && !process.argv.includes("--run")) {
      process.exit(0);
    }
  }

  // Live mode pre-flight
  try {
    await checkServerHealth(opts.baseUrl);
  } catch (err) {
    console.error(`[PREFLIGHT ERROR] ${err.message}`);
    process.exit(2);
  }

  const runId = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  const ctx = {
    baseUrl: opts.baseUrl,
    runId,
    adminEmail: opts.adminEmail,
    adminPassword: opts.adminPassword,
    skipSubmissionDocs: opts.skipSubmissionDocs,
  };

  const results = [];
  const startAll = Date.now();

  try {
    for (const test of testsToRun) {
      const t0 = Date.now();
      let status = "PASS";
      let error = null;

      try {
        await test.run(ctx);
      } catch (err) {
        if (err instanceof SkipTestError) {
          status = "SKIP";
          error = err.message;
        } else {
          status = "FAIL";
          error = err && err.stack ? err.stack : String(err);
        }
      }

      const durationMs = Date.now() - t0;
      results.push({
        id: test.id,
        tier: test.tier,
        featureIds: test.featureIds,
        name: test.name,
        status,
        durationMs,
        error,
      });

      if (!opts.json) {
        const badge = status === "PASS" ? "PASS" : status === "SKIP" ? "SKIP" : "FAIL";
        const detail = status === "FAIL" ? `\n    -> ${String(error).split("\n")[0]}` : status === "SKIP" ? ` (${error})` : "";
        console.log(`[${badge}] [T${test.tier}] ${test.id.padEnd(14)} (${durationMs}ms) ${test.name}${detail}`);
      }

      if (status === "FAIL" && opts.failFast) {
        break;
      }
    }
  } finally {
    cleanupStaleChromeDirs();
  }

  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;
  const skipped = results.filter((r) => r.status === "SKIP").length;
  const totalDurationMs = Date.now() - startAll;

  const byTier = {};
  for (const tier of [1, 2, 3, 4]) {
    const sub = results.filter((r) => r.tier === tier);
    if (sub.length > 0) {
      byTier[`tier${tier}`] = {
        total: sub.length,
        passed: sub.filter((r) => r.status === "PASS").length,
        failed: sub.filter((r) => r.status === "FAIL").length,
        skipped: sub.filter((r) => r.status === "SKIP").length,
      };
    }
  }

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          baseUrl: opts.baseUrl,
          runId,
          summary: { total: results.length, passed, failed, skipped, durationMs: totalDurationMs, byTier },
          results,
        },
        null,
        2,
      ),
    );
  } else {
    console.log("\n=== E2E Summary ===");
    for (const [k, v] of Object.entries(byTier)) {
      console.log(`  ${k}: ${v.passed}/${v.total} PASS, ${v.failed} FAIL, ${v.skipped} SKIP`);
    }
    console.log(`  TOTAL: ${passed} PASS, ${failed} FAIL, ${skipped} SKIP (${totalDurationMs}ms)`);
  }

  process.exit(failed === 0 && passed > 0 ? 0 : 1);
}

main().catch((err) => {
  cleanupStaleChromeDirs();
  console.error(err);
  process.exit(2);
});
