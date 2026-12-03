/**
 * Shared test helpers for isolated student provisioning, fixtures, and admin session checks.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHttpClient } from "./http-client.mjs";
import { readFixture } from "./pdf-builder.mjs";
import { assert, assertEqual } from "./assertions.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const E2E_ROOT = path.resolve(__dirname, "..");
export const FIXTURES_DIR = path.join(E2E_ROOT, "fixtures");
export const WORKSPACE_ROOT = path.resolve(E2E_ROOT, "..");

export class SkipTestError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "SkipTestError";
  }
}

let seq = 0;

/**
 * Generate unique isolated credentials per test.
 * @param {{ runId: string }} ctx
 * @param {string} [prefix="student"]
 * @param {string} [fullNameOverride]
 */
export function makeUniqueUser(ctx, prefix = "student", fullNameOverride = undefined) {
  seq += 1;
  const tag = `${ctx.runId}-${seq}`;
  return {
    email: `e2e.${prefix}.${tag}@example.test`,
    password: `Buildemics!${tag}`,
    fullName: fullNameOverride || `Test Student ${tag}`,
  };
}

export function getFixturePath(filename) {
  return path.join(FIXTURES_DIR, filename);
}

export function loadFixtureBuffer(filename) {
  return readFixture(FIXTURES_DIR, filename);
}

/**
 * Sign up a fresh student in an isolated CookieJar.
 * @param {{ baseUrl: string, runId: string }} ctx
 * @param {{ fullName?: string, prefix?: string, email?: string, password?: string }} [opts]
 */
export async function signupStudent(ctx, opts = {}) {
  const creds = makeUniqueUser(ctx, opts.prefix || "stu", opts.fullName);
  const email = opts.email || creds.email;
  const password = opts.password || creds.password;
  const fullName = opts.fullName ?? creds.fullName;

  const client = createHttpClient(ctx.baseUrl);
  const res = await client.postJson("/api/auth/signup", {
    email,
    password,
    fullName,
  });

  assertEqual(res.status, 201, `Signup failed for ${email}: ${res.rawText}`);
  assert(res.data && res.data.user, "Signup response missing user");
  assert(res.data && res.data.profile, "Signup response missing profile");

  return {
    client,
    email,
    password,
    fullName,
    user: res.data.user,
    profile: res.data.profile,
  };
}

/**
 * Sign up, consent, optionally update profile, and publish.
 * @param {{ baseUrl: string, runId: string }} ctx
 * @param {Record<string, unknown>} [profileFields]
 */
export async function signupAndPublishStudent(ctx, profileFields = {}) {
  const stu = await signupStudent(ctx, {
    fullName: typeof profileFields.fullName === "string" ? profileFields.fullName : undefined,
    prefix: "pub",
  });

  const consentRes = await stu.client.postJson("/api/profile/consent", { consentGiven: true });
  assertEqual(consentRes.status, 200, `Consent failed: ${consentRes.rawText}`);

  const defaultUpdate = {
    headline: profileFields.headline ?? `Student Researcher (${ctx.runId})`,
    bio: profileFields.bio ?? `Exploring independent research projects during ${ctx.runId}.`,
    schoolName: profileFields.schoolName ?? "Horizon Academy",
    grade: profileFields.grade ?? "Grade 11",
    skills: profileFields.skills ?? ["Python", "Data Analysis"],
    subjects: profileFields.subjects ?? ["Computer Science"],
    researchInterests: profileFields.researchInterests ?? ["Machine Learning"],
    showSchool: profileFields.showSchool ?? true,
    showGrade: profileFields.showGrade ?? true,
    showEmail: profileFields.showEmail ?? false,
    showLocation: profileFields.showLocation ?? false,
    ...profileFields,
  };

  const patchRes = await stu.client.patchJson("/api/profile", defaultUpdate);
  assertEqual(patchRes.status, 200, `Profile patch failed: ${patchRes.rawText}`);

  const pubRes = await stu.client.postJson("/api/profile/publish", { isPublic: true });
  assertEqual(pubRes.status, 200, `Publish failed: ${pubRes.rawText}`);

  return {
    ...stu,
    profile: pubRes.data.profile,
  };
}

/**
 * Authenticate admin session if --admin-email / --admin-password (or E2E_ADMIN_*) are configured.
 * @param {{ baseUrl: string, adminEmail?: string, adminPassword?: string }} ctx
 */
export async function loginAdminOrSkip(ctx) {
  if (!ctx.adminEmail || !ctx.adminPassword) {
    throw new SkipTestError("Admin credentials not configured");
  }
  const client = createHttpClient(ctx.baseUrl);
  const res = await client.postJson("/api/auth/login", {
    email: ctx.adminEmail,
    password: ctx.adminPassword,
  });
  assertEqual(res.status, 200, `Admin login failed for ${ctx.adminEmail}: ${res.rawText}`);
  return { client, data: res.data };
}

/**
 * Sync HTTP CookieJar cookies into a browser session.
 * @param {any} browser
 * @param {ReturnType<typeof createHttpClient>} client
 * @param {string} baseUrl
 */
export async function syncCookiesToBrowser(browser, client, baseUrl) {
  const cookies = client.jar.getAll();
  if (cookies.length > 0) {
    await browser.setCookies(cookies, baseUrl);
  }
}
