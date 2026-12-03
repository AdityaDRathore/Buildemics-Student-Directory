/**
 * Tier 1 — Isolated Happy-Path Feature Tests (70 tests across 12 feature areas).
 * Strictly opaque-box: HTTP + SSR HTML + Headless Browser semantic DOM selectors.
 */

import {
  assert,
  assertEqual,
  assertIncludes,
  assertNotIncludes,
  assertMatches,
  assertStatusIn,
  assertNoLeak,
  isValidIsoTimestamp,
  extractJsonLd,
  validatePersonJsonLd,
  extractMetaTags,
  extractSitemapUrls,
  parseRobotsTxt,
  parseLlmsTxt,
  extractInternalLinks,
  stripHtmlTags,
} from "../lib/assertions.mjs";
import { createHttpClient } from "../lib/http-client.mjs";
import { launchBrowser } from "../lib/browser.mjs";
import {
  signupStudent,
  signupAndPublishStudent,
  loginAdminOrSkip,
  loadFixtureBuffer,
  getFixturePath,
  syncCookiesToBrowser,
  makeUniqueUser,
} from "../lib/helpers.mjs";

/** @type {Array<{ id: string, tier: number, featureIds: string[], name: string, run: (ctx: any) => Promise<void> }>} */
export const tier1Tests = [
  // =========================================================================
  // Area 1: Authentication & Session Management (F-P0-01) — 6 Tests
  // =========================================================================
  {
    id: "AUTH-T1-01",
    tier: 1,
    featureIds: ["F-P0-01"],
    name: "Student signup creates account, private profile & HTTP-only session cookie",
    async run(ctx) {
      const creds = makeUniqueUser(ctx, "auth01");
      const client = createHttpClient(ctx.baseUrl);
      const res = await client.postJson("/api/auth/signup", creds);
      assertEqual(res.status, 201, `Signup status: ${res.rawText}`);
      assert(res.data?.user, "Missing user in signup response");
      assertEqual(res.data.user.email, creds.email, "Email mismatch");
      assertEqual(res.data.user.role, "STUDENT", "Default role must be STUDENT");
      assert(res.data?.profile, "Missing profile in signup response");
      assertEqual(res.data.profile.fullName, creds.fullName, "fullName mismatch");
      assertEqual(res.data.profile.consentGiven, false, "consentGiven must default false");
      assertEqual(res.data.profile.isPublic, false, "isPublic must default false");
      assertEqual(res.data.profile.showEmail, false, "showEmail must default false");
      assert(client.jar.getAll().length > 0, "Expected session cookie in CookieJar");
      const hasHttpOnly = client.jar.getAll().some((c) => c.httpOnly);
      assert(hasHttpOnly, "Session cookie should be HttpOnly");
    },
  },
  {
    id: "AUTH-T1-02",
    tier: 1,
    featureIds: ["F-P0-01"],
    name: "Login with valid credentials issues session cookie",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "auth02" });
      const freshClient = createHttpClient(ctx.baseUrl);
      const loginRes = await freshClient.postJson("/api/auth/login", {
        email: stu.email,
        password: stu.password,
      });
      assertEqual(loginRes.status, 200, `Login failed: ${loginRes.rawText}`);
      assertEqual(loginRes.data?.user?.email, stu.email, "Login user email mismatch");
      assertEqual(loginRes.data?.profile?.fullName, stu.fullName, "Login profile fullName mismatch");
      assert(freshClient.jar.getAll().length > 0, "Login must set session cookie");
    },
  },
  {
    id: "AUTH-T1-03",
    tier: 1,
    featureIds: ["F-P0-01", "F-P0-02"],
    name: "/api/auth/me returns current user and PrivateProfileDTO",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "auth03" });
      const meRes = await stu.client.getJson("/api/auth/me");
      assertEqual(meRes.status, 200, `GET /api/auth/me failed: ${meRes.rawText}`);
      assertEqual(meRes.data?.user?.email, stu.email, "me user email mismatch");
      const p = meRes.data?.profile;
      assert(p, "me response missing profile");
      assert("consentGiven" in p, "PrivateProfileDTO missing consentGiven");
      assert("isPublic" in p, "PrivateProfileDTO missing isPublic");
      assert("completeness" in p, "PrivateProfileDTO missing completeness");
      assert(Array.isArray(p.documents), "PrivateProfileDTO documents must be array");
      assert(Array.isArray(p.projects), "PrivateProfileDTO projects must be array");
    },
  },
  {
    id: "AUTH-T1-04",
    tier: 1,
    featureIds: ["F-P0-01"],
    name: "Logout clears/invalidates session cookie",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "auth04" });
      const logoutRes = await stu.client.postJson("/api/auth/logout", {});
      assertEqual(logoutRes.status, 200, `Logout failed: ${logoutRes.rawText}`);
      assertEqual(logoutRes.data?.ok, true, "Logout should return { ok: true }");
      const meAfter = await stu.client.getJson("/api/auth/me");
      assertEqual(meAfter.status, 401, "Expected 401 on /api/auth/me after logout");
    },
  },
  {
    id: "AUTH-T1-05",
    tier: 1,
    featureIds: ["F-P0-01", "F-P0-02", "F-P1-04"],
    name: "Protected /dashboard, /admin, and /api/profile block unauthenticated requests",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const dashRes = await anon.request("/dashboard", { redirect: "manual" });
      assertStatusIn(dashRes.status, [302, 303, 307, 308, 401, 403], "Unauth /dashboard");
      if (dashRes.status >= 300 && dashRes.status < 400) {
        const loc = dashRes.headers.get("location") || "";
        assertIncludes(loc, "/login", "/dashboard redirect should point to /login");
      }

      const adminRes = await anon.request("/admin", { redirect: "manual" });
      assertStatusIn(adminRes.status, [302, 303, 307, 308, 401, 403], "Unauth /admin");

      const apiRes = await anon.getJson("/api/profile");
      assertEqual(apiRes.status, 401, "Unauth GET /api/profile must return 401");
    },
  },
  {
    id: "AUTH-T1-06",
    tier: 1,
    featureIds: ["F-P0-01"],
    name: "Browser /signup and /login UI flow transitions cleanly to /dashboard",
    async run(ctx) {
      const creds = makeUniqueUser(ctx, "authui");
      const browser = await launchBrowser();
      try {
        await browser.goto(`${ctx.baseUrl}/signup`);
        await browser.fillByLabel(/full name|name/i, creds.fullName);
        await browser.fillByLabel(/email/i, creds.email);
        await browser.fillByLabel(/password/i, creds.password);
        await browser.clickByText(/sign up|create.*account|create.*profile|register/i, {
          selector: "button[type='submit'], form button",
        });

        await browser.waitForCondition(
          () => window.location.pathname.includes("/dashboard"),
          12000,
        );
        const bodyText = await browser.getText();
        assertIncludes(bodyText, creds.fullName, "Dashboard should display signed-up user name");

        // Log out via UI if logout button exists, then log back in on /login
        const loggedOut = await browser
          .clickByText(/log ?out|sign ?out/i, { selector: "button, a" })
          .then(() => true)
          .catch(() => false);

        if (loggedOut) {
          await browser.waitForCondition(
            () => !window.location.pathname.includes("/dashboard"),
            8000,
          ).catch(() => {});
        } else {
          await browser.clearCookies();
        }

        await browser.goto(`${ctx.baseUrl}/login`);
        await browser.fillByLabel(/email/i, creds.email);
        await browser.fillByLabel(/password/i, creds.password);
        await browser.clickByText(/log ?in|sign ?in/i, {
          selector: "button[type='submit'], form button",
        });
        await browser.waitForCondition(
          () => window.location.pathname.includes("/dashboard"),
          12000,
        );

        const tel = browser.getTelemetry();
        assertEqual(tel.pageErrors.length, 0, `Page errors: ${tel.pageErrors.join("; ")}`);
        assertEqual(tel.httpErrors.length, 0, `Unexpected HTTP errors: ${JSON.stringify(tel.httpErrors)}`);
      } finally {
        await browser.close();
      }
    },
  },

  // =========================================================================
  // Area 2: Explicit Consent & Privacy System (F-P0-03) — 5 Tests
  // =========================================================================
  {
    id: "CONSENT-T1-01",
    tier: 1,
    featureIds: ["F-P0-03"],
    name: "New student consent and visibility flags default to false",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "cons01" });
      const res = await stu.client.getJson("/api/profile");
      assertEqual(res.status, 200);
      const p = res.data.profile;
      assertEqual(p.consentGiven, false, "consentGiven must default false");
      assertEqual(p.consentAt, null, "consentAt must default null");
      assertEqual(p.isPublic, false, "isPublic must default false");
      assertEqual(p.showEmail, false, "showEmail must default false");
    },
  },
  {
    id: "CONSENT-T1-02",
    tier: 1,
    featureIds: ["F-P0-03", "F-P0-02"],
    name: "Exact required consent UI copy rendered on authenticated /dashboard",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "cons02" });
      const browser = await launchBrowser();
      try {
        await syncCookiesToBrowser(browser, stu.client, ctx.baseUrl);
        await browser.goto(`${ctx.baseUrl}/dashboard`, { waitMs: 600 });
        await browser.waitForText(/Show my profile in the Buildemics public directory\./i, 10000);
        const text = await browser.getText();
        assertIncludes(
          text,
          "Show my profile in the Buildemics public directory.",
          "Missing exact consent opt-in label",
        );
        assertIncludes(
          text,
          "By enabling this option, you agree to make your selected profile information publicly discoverable. You can withdraw consent and remove your profile from the directory at any time.",
          "Missing exact consent supporting copy",
        );
      } finally {
        await browser.close();
      }
    },
  },
  {
    id: "CONSENT-T1-03",
    tier: 1,
    featureIds: ["F-P0-03"],
    name: "Explicit consent opt-in sets consentGiven=true and timestamp without auto-publishing",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "cons03" });
      const res = await stu.client.postJson("/api/profile/consent", { consentGiven: true });
      assertEqual(res.status, 200, `Consent opt-in failed: ${res.rawText}`);
      const p = res.data.profile;
      assertEqual(p.consentGiven, true, "consentGiven should be true");
      assert(isValidIsoTimestamp(p.consentAt), `consentAt must be valid ISO timestamp, got ${p.consentAt}`);
      assertEqual(p.isPublic, false, "Consent must NEVER auto-publish profile");
    },
  },
  {
    id: "CONSENT-T1-04",
    tier: 1,
    featureIds: ["F-P0-03"],
    name: "Consent opt-in persists across API & browser reload",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "cons04" });
      const optIn = await stu.client.postJson("/api/profile/consent", { consentGiven: true });
      assertEqual(optIn.status, 200);
      const me = await stu.client.getJson("/api/auth/me");
      assertEqual(me.status, 200);
      assertEqual(me.data.profile.consentGiven, true);
      assert(Boolean(me.data.profile.consentAt), "consentAt should persist");

      const browser = await launchBrowser();
      try {
        await syncCookiesToBrowser(browser, stu.client, ctx.baseUrl);
        await browser.goto(`${ctx.baseUrl}/dashboard`, { waitMs: 500 });
        await browser.reload(500);
        const checked = await browser.evaluate(() => {
          const phrase = "show my profile in the buildemics public directory";
          for (const label of document.querySelectorAll("label")) {
            const txt = (label.innerText || label.textContent || "").toLowerCase();
            if (!txt.includes(phrase)) continue;
            const ctrl =
              (label.htmlFor ? document.getElementById(label.htmlFor) : null) ||
              label.querySelector('input[type="checkbox"], [role="switch"]');
            if (ctrl) {
              return ctrl.checked === true || ctrl.getAttribute("aria-checked") === "true";
            }
          }
          const containers = Array.from(document.querySelectorAll("label, div, section, fieldset, li, form"));
          const matches = [];
          for (const c of containers) {
            const txt = (c.innerText || c.textContent || "").toLowerCase();
            if (!txt.includes(phrase)) continue;
            const toggles = Array.from(c.querySelectorAll('input[type="checkbox"], [role="switch"]'));
            if (toggles.length > 0) {
              matches.push({ toggles, toggleCount: toggles.length, textLen: txt.length });
            }
          }
          if (matches.length === 0) return false;
          matches.sort((a, b) => a.toggleCount - b.toggleCount || a.textLen - b.textLen);
          const target = matches[0].toggles[0];
          return target.checked === true || target.getAttribute("aria-checked") === "true";
        });
        assert(checked, "Consent toggle inside directory consent container should remain checked after reload");
      } finally {
        await browser.close();
      }
    },
  },
  {
    id: "CONSENT-T1-05",
    tier: 1,
    featureIds: ["F-P0-03"],
    name: "Withdrawing consent atomically sets consentGiven=false and isPublic=false",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, { fullName: `Withdraw Consent ${ctx.runId}` });
      assertEqual(stu.profile.isPublic, true);

      const withdrawRes = await stu.client.postJson("/api/profile/consent", { consentGiven: false });
      assertEqual(withdrawRes.status, 200, `Withdraw failed: ${withdrawRes.rawText}`);
      assertEqual(withdrawRes.data.profile.consentGiven, false, "consentGiven must become false");
      assertEqual(withdrawRes.data.profile.isPublic, false, "isPublic must atomically become false");
    },
  },

  // =========================================================================
  // Area 3: Resume Upload & Private Storage (F-P0-04) — 6 Tests
  // =========================================================================
  {
    id: "RESUME-T1-01",
    tier: 1,
    featureIds: ["F-P0-04"],
    name: "Valid academic PDF upload (<=10MB) succeeds with extracted text",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "res01" });
      const buf = loadFixtureBuffer("resume-academic.pdf");
      const res = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-academic.pdf",
        mimeType: "application/pdf",
        buffer: buf,
      });
      assertEqual(res.status, 201, `Resume upload failed: ${res.rawText}`);
      const doc = res.data?.document;
      assert(doc && doc.id, "Missing document id");
      assertEqual(doc.fileName, "resume-academic.pdf");
      assertEqual(doc.mimeType, "application/pdf");
      assert(doc.sizeBytes > 0, "sizeBytes must be > 0");
      assertEqual(doc.documentType, "RESUME");
      assertEqual(doc.hasExtractedText, true, "hasExtractedText must be true for valid PDF");
      assert(isValidIsoTimestamp(doc.createdAt), "createdAt must be ISO timestamp");
    },
  },
  {
    id: "RESUME-T1-02",
    tier: 1,
    featureIds: ["F-P0-04"],
    name: "Uploaded document metadata persists in private profile without storagePath leak",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "res02" });
      const buf = loadFixtureBuffer("resume-academic.pdf");
      const up = await stu.client.uploadFile("/api/documents/resume", {
        filename: "my-cv.pdf",
        mimeType: "application/pdf",
        buffer: buf,
      });
      assertEqual(up.status, 201);

      const profRes = await stu.client.getJson("/api/profile");
      assertEqual(profRes.status, 200);
      const docs = profRes.data.profile.documents;
      assert(Array.isArray(docs) && docs.length >= 1, "Profile should list uploaded document");
      const match = docs.find((d) => d.id === up.data.document.id);
      assert(match, "Uploaded doc not found in profile.documents");
      assertEqual(match.fileName, "my-cv.pdf");
      assertEqual(match.hasExtractedText, true);
      assert(!("storagePath" in match), "DocumentMetadataDTO must not expose storagePath");
      assert(!("extractedText" in match), "DocumentMetadataDTO must not expose raw extractedText");
    },
  },
  {
    id: "RESUME-T1-03",
    tier: 1,
    featureIds: ["F-P0-04"],
    name: "Replacing resume updates active/latest document",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "res03" });
      const up1 = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-v1.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });
      assertEqual(up1.status, 201);

      const up2 = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-v2.pdf",
        buffer: loadFixtureBuffer("resume-minimal-noschool.pdf"),
      });
      assertEqual(up2.status, 201);

      const profRes = await stu.client.getJson("/api/profile");
      const docs = profRes.data.profile.documents;
      assert(docs.some((d) => d.fileName === "resume-v2.pdf" && d.hasExtractedText === true), "resume-v2.pdf must be present in documents");
    },
  },
  {
    id: "RESUME-T1-04",
    tier: 1,
    featureIds: ["F-P0-04"],
    name: "Deleting uploaded document removes it from profile",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "res04" });
      const up = await stu.client.uploadFile("/api/documents/resume", {
        filename: "to-delete.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });
      assertEqual(up.status, 201);
      const docId = up.data.document.id;

      const del = await stu.client.deleteJson(`/api/documents/${docId}`);
      assertEqual(del.status, 200, `Delete document failed: ${del.rawText}`);
      assertEqual(del.data?.ok, true);

      const profRes = await stu.client.getJson("/api/profile");
      assert(!profRes.data.profile.documents.some((d) => d.id === docId), "Deleted document must not remain in profile");
    },
  },
  {
    id: "RESUME-T1-05",
    tier: 1,
    featureIds: ["F-P0-04"],
    name: "Multi-page irregular academic PDF extracts cleanly without error",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "res05" });
      const buf = loadFixtureBuffer("resume-multipage-irregular.pdf");
      const res = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-multipage-irregular.pdf",
        buffer: buf,
      });
      assertEqual(res.status, 201, `Multi-page irregular upload failed: ${res.rawText}`);
      assertEqual(res.data.document.hasExtractedText, true, "Multi-page irregular PDF must yield extracted text");
    },
  },
  {
    id: "RESUME-T1-06",
    tier: 1,
    featureIds: ["F-P0-04"],
    name: "Uploaded PDF is stored privately and inaccessible via public routes",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, { fullName: `PrivateDoc Check ${ctx.runId}` });
      const up = await stu.client.uploadFile("/api/documents/resume", {
        filename: "secret-resume-file.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });
      assertEqual(up.status, 201);
      const docId = up.data.document.id;

      const anon = createHttpClient(ctx.baseUrl);
      for (const probePath of [
        "/uploads/secret-resume-file.pdf",
        "/.storage/uploads/secret-resume-file.pdf",
        "/storage/uploads/secret-resume-file.pdf",
        `/api/documents/${docId}`,
      ]) {
        const probe = await anon.request(probePath);
        assertStatusIn(probe.status, [401, 403, 404, 405], `Public probe ${probePath} must not serve resume`);
      }

      const dirRes = await anon.getJson(`/api/directory?q=${encodeURIComponent(stu.profile.fullName)}`);
      assertEqual(dirRes.status, 200);
      const item = dirRes.data.items.find((i) => i.slug === stu.profile.slug);
      assert(item, "Published student missing from directory");
      assert(!("documents" in item), "PublicProfileDTO must not contain documents");
      assertNoLeak(item, ["ananya.rao.private@example.test", "storagePath", "extractedText"], "PublicProfileDTO");
    },
  },

  // =========================================================================
  // Area 4: Independent Project Management (F-P0-05) — 5 Tests
  // =========================================================================
  {
    id: "PROJ-T1-01",
    tier: 1,
    featureIds: ["F-P0-05"],
    name: "Create project independently without resume upload",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "proj01" });
      const res = await stu.client.postJson("/api/projects", {
        title: "Autonomous Microplastic Detector",
        description: "Computer vision pipeline identifying microplastics in river water samples.",
        projectUrl: "https://github.com/example/microplastic-detector",
        category: "Environmental Science",
        technologies: ["Python", "PyTorch", "OpenCV"],
      });
      assertEqual(res.status, 201, `Create project failed: ${res.rawText}`);
      const proj = res.data?.project;
      assert(proj && proj.id, "Project missing id");
      assertEqual(proj.title, "Autonomous Microplastic Detector");
      assertIncludes(proj.technologies, "PyTorch");
    },
  },
  {
    id: "PROJ-T1-02",
    tier: 1,
    featureIds: ["F-P0-05"],
    name: "Multiple created projects persist in private profile",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "proj02" });
      await stu.client.postJson("/api/projects", {
        title: "Project One Alpha",
        description: "First independent research software project.",
        category: "Computer Science",
        technologies: ["TypeScript"],
      });
      await stu.client.postJson("/api/projects", {
        title: "Project Two Beta",
        description: "Second independent robotics project.",
        category: "Robotics",
        technologies: ["ROS2", "C++"],
      });

      const prof = await stu.client.getJson("/api/profile");
      assertEqual(prof.status, 200);
      const titles = prof.data.profile.projects.map((p) => p.title);
      assertIncludes(titles, "Project One Alpha");
      assertIncludes(titles, "Project Two Beta");
    },
  },
  {
    id: "PROJ-T1-03",
    tier: 1,
    featureIds: ["F-P0-05"],
    name: "Edit project via PATCH /api/projects/[id]",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "proj03" });
      const created = await stu.client.postJson("/api/projects", {
        title: "Initial Project",
        description: "Initial description.",
        category: "Research",
        technologies: ["Python"],
      });
      assertEqual(created.status, 201);
      const id = created.data.project.id;

      const updated = await stu.client.patchJson(`/api/projects/${id}`, {
        title: "Updated Project Title",
        technologies: ["Next.js", "TypeScript"],
      });
      assertEqual(updated.status, 200, `Patch project failed: ${updated.rawText}`);
      assertEqual(updated.data.project.title, "Updated Project Title");
      assertIncludes(updated.data.project.technologies, "TypeScript");

      const prof = await stu.client.getJson("/api/profile");
      const found = prof.data.profile.projects.find((p) => p.id === id);
      assertEqual(found?.title, "Updated Project Title");
    },
  },
  {
    id: "PROJ-T1-04",
    tier: 1,
    featureIds: ["F-P0-05"],
    name: "Delete project via DELETE /api/projects/[id] preserves remaining projects",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "proj04" });
      const p1 = await stu.client.postJson("/api/projects", {
        title: "Keep Me Project",
        description: "Remains intact.",
        category: "Math",
        technologies: ["Julia"],
      });
      const p2 = await stu.client.postJson("/api/projects", {
        title: "Delete Me Project",
        description: "To be removed.",
        category: "Physics",
        technologies: ["MATLAB"],
      });
      assertEqual(p1.status, 201);
      assertEqual(p2.status, 201);

      const del = await stu.client.deleteJson(`/api/projects/${p2.data.project.id}`);
      assertEqual(del.status, 200);
      assertEqual(del.data?.ok, true);

      const prof = await stu.client.getJson("/api/profile");
      const ids = prof.data.profile.projects.map((p) => p.id);
      assertIncludes(ids, p1.data.project.id);
      assertNotIncludes(ids, p2.data.project.id);
    },
  },
  {
    id: "PROJ-T1-05",
    tier: 1,
    featureIds: ["F-P0-05", "F-P0-02"],
    name: "Dashboard UI project add and delete confirmation workflow",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "proj05" });
      const browser = await launchBrowser();
      try {
        await syncCookiesToBrowser(browser, stu.client, ctx.baseUrl);
        await browser.goto(`${ctx.baseUrl}/dashboard`, { waitMs: 600 });

        await browser.fillByLabel(/project title|title/i, "Browser UI Project");
        await browser.fillByLabel(/project description|description/i, "Built via dashboard UI.");
        await browser.clickByText(/add project|save project|create project/i, { selector: "button" });
        await browser.waitForText("Browser UI Project", 10000);

        // Trigger delete inside the smallest container holding "Browser UI Project" and an enabled Delete/Remove button
        const clickedDelete = await browser.evaluate(() => {
          const deleteRe = /delete|remove/i;
          const containers = Array.from(document.querySelectorAll("article, li, tr, section, div"));
          const candidates = [];
          for (const c of containers) {
            const text = c.innerText || c.textContent || "";
            if (!text.includes("Browser UI Project")) continue;
            const btns = Array.from(c.querySelectorAll("button, [role='button']")).filter((btn) => {
              if (btn.disabled === true || btn.getAttribute("aria-disabled") === "true") return false;
              const btnTxt = (btn.innerText || btn.textContent || btn.getAttribute("aria-label") || "").trim();
              return deleteRe.test(btnTxt);
            });
            if (btns.length > 0) {
              candidates.push({ btn: btns[0], textLen: text.length, btnCount: btns.length });
            }
          }
          if (candidates.length === 0) return false;
          candidates.sort((a, b) => a.textLen - b.textLen || a.btnCount - b.btnCount);
          const targetBtn = candidates[0].btn;
          targetBtn.scrollIntoView({ block: "center", inline: "center" });
          targetBtn.click();
          return true;
        });
        assert(clickedDelete, "Expected enabled Delete/Remove button inside 'Browser UI Project' container");

        const tel = browser.getTelemetry();
        const hadDialog = tel.dialogs.some((d) => d.type === "confirm");
        if (!hadDialog) {
          // Check for inline confirmation UI ("Confirm", "Yes", "Sure")
          const inlineConfirm = await browser
            .clickByText(/confirm|yes, delete|delete permanently/i, { selector: "button" })
            .then(() => true)
            .catch(() => false);
          assert(inlineConfirm, "Expected confirmation dialog or inline confirmation before project delete");
        }

        await browser.waitForCondition(
          () => !document.body.innerText.includes("Browser UI Project"),
          8000,
        );
      } finally {
        await browser.close();
      }
    },
  },

  // =========================================================================
  // Area 5: AI Profile Generation Engine (F-P0-06) — 6 Tests
  // =========================================================================
  {
    id: "AI-T1-01",
    tier: 1,
    featureIds: ["F-P0-06"],
    name: "Generate structured profile draft from uploaded PDF resume",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "ai01" });
      const up = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-academic.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });
      assertEqual(up.status, 201);

      const gen = await stu.client.postJson("/api/ai/generate-profile", {
        documentId: up.data.document.id,
      });
      assertEqual(gen.status, 200, `AI generation failed: ${gen.rawText}`);
      assert(["llm", "deterministic"].includes(gen.data?.mode), `Unexpected AI mode: ${gen.data?.mode}`);
      assert(typeof gen.data?.provider === "string" && gen.data.provider.length > 0, "Missing provider string");
      assert(Array.isArray(gen.data?.warnings), "warnings must be an array");

      const d = gen.data?.draft;
      assert(d && typeof d === "object", "Missing draft object");
      assert("fullName" in d && "headline" in d && "bio" in d, "Draft missing core string fields");
      assert(Array.isArray(d.skills), "draft.skills must be array");
      assert(Array.isArray(d.subjects), "draft.subjects must be array");
      assert(Array.isArray(d.researchInterests), "draft.researchInterests must be array");
      assert(Array.isArray(d.projects), "draft.projects must be array");
      assert(Array.isArray(d.researchExperience), "draft.researchExperience must be array");
      assert(d.links && typeof d.links === "object", "draft.links must be object");
    },
  },
  {
    id: "AI-T1-02",
    tier: 1,
    featureIds: ["F-P0-06"],
    name: "Generated draft accurately captures entities from academic resume",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "ai02", fullName: "Ananya Rao" });
      const up = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-academic.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });
      assertEqual(up.status, 201);

      const gen = await stu.client.postJson("/api/ai/generate-profile", {
        documentId: up.data.document.id,
      });
      assertEqual(gen.status, 200);
      const d = gen.data.draft;
      const serialized = JSON.stringify(d).toLowerCase();
      assertIncludes(serialized, "python", "Draft must capture Python skill from resume");
      assert(
        serialized.includes("water quality") || serialized.includes("sensor"),
        "Draft must preserve Water Quality Sensor project details",
      );
    },
  },
  {
    id: "AI-T1-03",
    tier: 1,
    featureIds: ["F-P0-06"],
    name: "Anti-hallucination: zero fabricated school or grade when absent from resume",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "ai03", fullName: "Kabir Malhotra" });
      const up = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-minimal-noschool.pdf",
        buffer: loadFixtureBuffer("resume-minimal-noschool.pdf"),
      });
      assertEqual(up.status, 201);

      const gen = await stu.client.postJson("/api/ai/generate-profile", {
        documentId: up.data.document.id,
      });
      assertEqual(gen.status, 200);
      const d = gen.data.draft;
      assert(
        d.school === null || d.school === "" || d.school === undefined,
        `AI hallucinated school "${d.school}" when none existed in resume`,
      );
      assert(
        d.grade === null || d.grade === "" || d.grade === undefined,
        `AI hallucinated grade "${d.grade}" when none existed in resume`,
      );
      const skillsLower = (d.skills || []).map((s) => String(s).toLowerCase());
      assert(
        skillsLower.some((s) => s.includes("rust") || s.includes("cuda")),
        "Draft should extract Rust/CUDA from minimal resume",
      );
    },
  },
  {
    id: "AI-T1-04",
    tier: 1,
    featureIds: ["F-P0-06", "F-P0-05"],
    name: "Additional context and independent manual projects are incorporated in draft",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "ai04" });
      await stu.client.postJson("/api/projects", {
        title: "Exoplanet Transit Lightcurve Classifier",
        description: "Random forest classifier trained on Kepler photometry.",
        category: "Astrophysics",
        technologies: ["Python", "Scikit-learn"],
      });

      const gen = await stu.client.postJson("/api/ai/generate-profile", {
        additionalContext: "Focus on computational astrophysics research and lightcurve modeling.",
      });
      assertEqual(gen.status, 200, `AI generation with project+context failed: ${gen.rawText}`);
      const serialized = JSON.stringify(gen.data.draft).toLowerCase();
      assert(
        serialized.includes("exoplanet") || serialized.includes("astrophysics") || serialized.includes("lightcurve"),
        "Draft should incorporate manual project / additionalContext",
      );
    },
  },
  {
    id: "AI-T1-05",
    tier: 1,
    featureIds: ["F-P0-06", "F-P0-03"],
    name: "AI generation never auto-publishes or leaks internal prompts",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "ai05" });
      const up = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-academic.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });
      assertEqual(up.status, 201);

      const gen = await stu.client.postJson("/api/ai/generate-profile", {
        documentId: up.data.document.id,
      });
      assertEqual(gen.status, 200);
      assertNoLeak(gen.data, [], "AI generation draft");

      const prof = await stu.client.getJson("/api/profile");
      assertEqual(prof.data.profile.isPublic, false, "AI generation must never auto-publish");
    },
  },
  {
    id: "AI-T1-06",
    tier: 1,
    featureIds: ["F-P0-06", "F-P0-02"],
    name: "Dashboard 'Generate My Profile' action populates editable fields",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "ai06", fullName: "Ananya Rao" });
      await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-academic.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });

      const browser = await launchBrowser();
      try {
        await syncCookiesToBrowser(browser, stu.client, ctx.baseUrl);
        await browser.goto(`${ctx.baseUrl}/dashboard`, { waitMs: 600 });
        await browser.clickByText(/Generate My Profile/i, { selector: "button" });

        await browser.waitForCondition(() => {
          const inputs = Array.from(document.querySelectorAll("input, textarea"));
          return inputs.some((el) => /environmental|water|python|hydrology|researcher/i.test(el.value || ""));
        }, 15000);
      } finally {
        await browser.close();
      }
    },
  },

  // =========================================================================
  // Area 6: Editable Profile & Safe Unique Slug (F-P0-07, F-P1-01) — 6 Tests
  // =========================================================================
  {
    id: "PROF-T1-01",
    tier: 1,
    featureIds: ["F-P0-07"],
    name: "Update all editable text and array profile fields via PATCH /api/profile",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "prof01" });
      const payload = {
        fullName: "Aarav Deshmukh",
        headline: "Grade 11 Computational Physics Researcher",
        bio: "Investigating plasma instabilities using Python simulations.",
        schoolName: "Delhi Public School R.K. Puram",
        grade: "Grade 11",
        location: "New Delhi",
        skills: ["Python", "NumPy", "C++"],
        subjects: ["Physics", "Applied Mathematics"],
        researchInterests: ["Plasma Physics", "Numerical Methods"],
      };
      const res = await stu.client.patchJson("/api/profile", payload);
      assertEqual(res.status, 200, `PATCH /api/profile failed: ${res.rawText}`);
      const p = res.data.profile;
      assertEqual(p.fullName, payload.fullName);
      assertEqual(p.headline, payload.headline);
      assertEqual(p.bio, payload.bio);
      assertEqual(p.schoolName, payload.schoolName);
      assertEqual(p.grade, payload.grade);
      assertIncludes(p.skills, "NumPy");
      assertIncludes(p.subjects, "Physics");
      assertIncludes(p.researchInterests, "Plasma Physics");
    },
  },
  {
    id: "PROF-T1-02",
    tier: 1,
    featureIds: ["F-P0-07"],
    name: "Update researchExperience and publicLinks structured JSON fields",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "prof02" });
      const res = await stu.client.patchJson("/api/profile", {
        researchExperience: [
          {
            title: "Summer Astrophysics Intern",
            organization: "IUCAA Outreach Lab",
            description: "Analyzed pulsar timing residuals.",
            duration: "Jun 2026 - Aug 2026",
          },
        ],
        publicLinks: {
          github: "https://github.com/aarav-demo",
          linkedin: "https://linkedin.com/in/aarav-demo",
          portfolio: "https://aarav.example.dev",
          website: "https://notes.aarav.example.dev",
        },
      });
      assertEqual(res.status, 200, `Update structured fields failed: ${res.rawText}`);
      const p = res.data.profile;
      assert(Array.isArray(p.researchExperience) && p.researchExperience.length === 1);
      assertEqual(p.researchExperience[0].organization, "IUCAA Outreach Lab");
      assertEqual(p.publicLinks.github, "https://github.com/aarav-demo");
    },
  },
  {
    id: "PROF-T1-03",
    tier: 1,
    featureIds: ["F-P0-07"],
    name: "Safe URL-friendly slug generated from fullName with punctuation",
    async run(ctx) {
      const stu = await signupStudent(ctx, {
        prefix: "prof03",
        fullName: "Meera Nair!",
      });
      assertMatches(stu.profile.slug, /^meera-nair(-[a-z0-9]+)?$/, "Unsafe or unexpected slug format");
    },
  },
  {
    id: "PROF-T1-04",
    tier: 1,
    featureIds: ["F-P0-07"],
    name: "Slug collision generates distinct unique slugs for identical names",
    async run(ctx) {
      const s1 = await signupStudent(ctx, { prefix: "slug1", fullName: "Rohan Verma" });
      const s2 = await signupStudent(ctx, { prefix: "slug2", fullName: "Rohan Verma" });
      assert(s1.profile.slug !== s2.profile.slug, `Expected distinct slugs, both got ${s1.profile.slug}`);
      assertMatches(s1.profile.slug, /^rohan-verma/);
      assertMatches(s2.profile.slug, /^rohan-verma/);
    },
  },
  {
    id: "PROF-T1-05",
    tier: 1,
    featureIds: ["F-P0-07", "F-P0-02"],
    name: "Profile completeness score increases as profile sections are filled",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "prof05" });
      const initial = stu.profile.completeness;
      assert(typeof initial === "number" && initial >= 0 && initial <= 100, "Invalid initial completeness");

      await stu.client.patchJson("/api/profile", {
        headline: "Robotics & Embedded AI Student",
        bio: "Designing SLAM algorithms on low-power microcontrollers.",
        schoolName: "National Science High",
        grade: "Grade 12",
        skills: ["C++", "ROS2", "Python"],
        subjects: ["Robotics"],
        researchInterests: ["Autonomous Navigation"],
      });
      await stu.client.postJson("/api/projects", {
        title: "Mini Lidar Rover",
        description: "Indoor mapping rover.",
        category: "Robotics",
        technologies: ["C++"],
      });

      const after = await stu.client.getJson("/api/profile");
      const updated = after.data.profile.completeness;
      assert(updated > initial && updated <= 100, `Expected completeness to increase (${initial} -> ${updated})`);
    },
  },
  {
    id: "PROF-T1-06",
    tier: 1,
    featureIds: ["F-P1-01"],
    name: "Field-level privacy controls persist via PATCH /api/profile",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "prof06" });
      const res = await stu.client.patchJson("/api/profile", {
        showSchool: false,
        showGrade: false,
        showEmail: true,
        showLocation: false,
      });
      assertEqual(res.status, 200);
      const p = res.data.profile;
      assertEqual(p.showSchool, false);
      assertEqual(p.showGrade, false);
      assertEqual(p.showEmail, true);
      assertEqual(p.showLocation, false);
    },
  },

  // =========================================================================
  // Area 7: Publish & Unpublish Lifecycle (F-P0-03, F-P0-07) — 5 Tests
  // =========================================================================
  {
    id: "PUB-T1-01",
    tier: 1,
    featureIds: ["F-P0-03", "F-P0-07"],
    name: "Publish succeeds when consentGiven=true and fullName present",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "pub01" });
      await stu.client.postJson("/api/profile/consent", { consentGiven: true });
      const pub = await stu.client.postJson("/api/profile/publish", { isPublic: true });
      assertEqual(pub.status, 200, `Publish failed: ${pub.rawText}`);
      assertEqual(pub.data.profile.isPublic, true);
    },
  },
  {
    id: "PUB-T1-02",
    tier: 1,
    featureIds: ["F-P0-03", "F-P0-08", "F-P0-10"],
    name: "Published profile immediately appears in directory API and SSR profile page",
    async run(ctx) {
      const uniqueName = `PubVisible ${ctx.runId}`;
      const stu = await signupAndPublishStudent(ctx, { fullName: uniqueName });
      const anon = createHttpClient(ctx.baseUrl);

      const dir = await anon.getJson(`/api/directory?q=${encodeURIComponent(uniqueName)}`);
      assertEqual(dir.status, 200);
      assert(dir.data.items.some((i) => i.slug === stu.profile.slug), "Published profile missing from /api/directory");

      const page = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertEqual(page.status, 200);
      assertIncludes(page.text, uniqueName);
    },
  },
  {
    id: "PUB-T1-03",
    tier: 1,
    featureIds: ["F-P0-03", "F-P0-10"],
    name: "Unpublishing (isPublic=false) immediately hides profile from directory and SSR",
    async run(ctx) {
      const uniqueName = `PubHide ${ctx.runId}`;
      const stu = await signupAndPublishStudent(ctx, { fullName: uniqueName });
      const unpub = await stu.client.postJson("/api/profile/publish", { isPublic: false });
      assertEqual(unpub.status, 200);
      assertEqual(unpub.data.profile.isPublic, false);

      const anon = createHttpClient(ctx.baseUrl);
      const dir = await anon.getJson(`/api/directory?q=${encodeURIComponent(uniqueName)}`);
      assertEqual(dir.status, 200);
      assertEqual(dir.data.items.length, 0, "Unpublished profile must disappear from directory");

      const page = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertEqual(page.status, 404, "Unpublished profile URL must return 404");
    },
  },
  {
    id: "PUB-T1-04",
    tier: 1,
    featureIds: ["F-P0-03", "F-P0-07"],
    name: "Re-publishing restores public visibility without losing saved profile data",
    async run(ctx) {
      const uniqueName = `PubRestore ${ctx.runId}`;
      const stu = await signupAndPublishStudent(ctx, {
        fullName: uniqueName,
        headline: "Preserved Headline After Unpublish",
      });
      await stu.client.postJson("/api/profile/publish", { isPublic: false });
      const repub = await stu.client.postJson("/api/profile/publish", { isPublic: true });
      assertEqual(repub.status, 200);

      const anon = createHttpClient(ctx.baseUrl);
      const page = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertEqual(page.status, 200);
      assertIncludes(page.text, "Preserved Headline After Unpublish");
    },
  },
  {
    id: "PUB-T1-05",
    tier: 1,
    featureIds: ["F-P0-02", "F-P0-03"],
    name: "Dashboard publish UI displays confirmation and public profile link",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "pubui", fullName: `PublishUI ${ctx.runId}` });
      await stu.client.postJson("/api/profile/consent", { consentGiven: true });
      await stu.client.patchJson("/api/profile", { headline: "UI Publish Headline" });

      const browser = await launchBrowser();
      try {
        await syncCookiesToBrowser(browser, stu.client, ctx.baseUrl);
        await browser.goto(`${ctx.baseUrl}/dashboard`, { waitMs: 600 });
        await browser.clickByText(/publish profile|publish my profile|^publish$/i, { selector: "button" });
        // Handle confirmation modal if present
        await browser
          .clickByText(/confirm publish|yes, publish|make public|confirm/i, { selector: "button" })
          .catch(() => {});

        await browser.waitForCondition(() => {
          const links = Array.from(document.querySelectorAll("a"));
          return links.some((a) => (a.getAttribute("href") || "").includes("/students/"));
        }, 10000);
      } finally {
        await browser.close();
      }
    },
  },

  // =========================================================================
  // Area 8: Directory Search, Filters, Sorting & Pagination (F-P0-08, F-P0-09, F-P1-05) — 8 Tests
  // =========================================================================
  {
    id: "DIR-T1-01",
    tier: 1,
    featureIds: ["F-P0-08", "F-P1-03"],
    name: "Unauthenticated /directory SSR and /api/directory return seeded published cards",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const apiRes = await anon.getJson("/api/directory");
      assertEqual(apiRes.status, 200);
      assert(Array.isArray(apiRes.data?.items) && apiRes.data.items.length >= 8, `Expected >=8 published profiles, got ${apiRes.data?.items?.length}`);

      const ssrRes = await anon.getHtml("/directory");
      assertEqual(ssrRes.status, 200);
      const firstStudent = apiRes.data.items[0];
      assertIncludes(ssrRes.text, firstStudent.fullName, "SSR /directory must render student name");
      assertIncludes(ssrRes.text, `/students/${firstStudent.slug}`, "SSR /directory must link to /students/[slug]");
    },
  },
  {
    id: "DIR-T1-02",
    tier: 1,
    featureIds: ["F-P0-09"],
    name: "Keyword search (q) matches name, skill, subject, and project title/description",
    async run(ctx) {
      const token = ctx.runId.replace(/[^a-z0-9]/gi, "");
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `KSearch ${token}`,
        skills: [`QuantumSkill${token}`],
        subjects: [`AstroSubject${token}`],
      });
      const projRes = await stu.client.postJson("/api/projects", {
        title: `ProjTitle${token}`,
        description: `SpecialProjDesc${token} telemetry algorithm`,
        category: "Physics",
        technologies: ["Python"],
      });
      assertEqual(projRes.status, 201, `Create project failed: ${projRes.rawText}`);

      const anon = createHttpClient(ctx.baseUrl);
      for (const q of [`KSearch ${token}`, `QuantumSkill${token}`, `AstroSubject${token}`, `ProjTitle${token}`, `SpecialProjDesc${token}`]) {
        const res = await anon.getJson(`/api/directory?q=${encodeURIComponent(q)}`);
        assertEqual(res.status, 200);
        assert(
          res.data.items.some((i) => i.slug === stu.profile.slug),
          `Keyword search q=${q} did not match published student`,
        );
      }
    },
  },
  {
    id: "DIR-T1-03",
    tier: 1,
    featureIds: ["F-P0-09"],
    name: "Skill, Subject, and Grade filters narrow directory results accurately",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const base = await anon.getJson("/api/directory?limit=50");
      assertEqual(base.status, 200);
      const sampleSkill = base.data.facets?.skills?.[0];
      const sampleSubject = base.data.facets?.subjects?.[0];
      const sampleGrade = base.data.facets?.grades?.[0];
      assert(sampleSkill && sampleSubject && sampleGrade, "Directory facets must be populated");

      const bySkill = await anon.getJson(`/api/directory?skill=${encodeURIComponent(sampleSkill)}`);
      assertEqual(bySkill.status, 200);
      assert(bySkill.data.items.length >= 1);
      for (const item of bySkill.data.items) {
        assert(
          item.skills.some((s) => s.toLowerCase() === sampleSkill.toLowerCase()),
          `Skill filter mismatch for ${item.fullName}`,
        );
      }

      const bySubject = await anon.getJson(`/api/directory?subject=${encodeURIComponent(sampleSubject)}`);
      assertEqual(bySubject.status, 200);
      assert(bySubject.data.items.length >= 1);
      for (const item of bySubject.data.items) {
        assert(
          item.subjects.some((s) => s.toLowerCase() === sampleSubject.toLowerCase()),
          `Subject filter mismatch for ${item.fullName}`,
        );
      }

      const byGrade = await anon.getJson(`/api/directory?grade=${encodeURIComponent(sampleGrade)}`);
      assertEqual(byGrade.status, 200);
      assert(byGrade.data.items.length >= 1);
      for (const item of byGrade.data.items) {
        assertEqual(String(item.grade).toLowerCase(), sampleGrade.toLowerCase(), "Grade filter mismatch");
      }
    },
  },
  {
    id: "DIR-T1-04",
    tier: 1,
    featureIds: ["F-P0-09", "F-P0-11"],
    name: "Featured-only filter (featured=true) returns only Buildemics Researchers",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getJson("/api/directory?featured=true");
      assertEqual(res.status, 200);
      assert(res.data.items.length >= 1, "Expected >=1 featured researcher");
      for (const item of res.data.items) {
        assertEqual(item.isResearcher, true, `Non-researcher returned under featured=true: ${item.fullName}`);
      }
    },
  },
  {
    id: "DIR-T1-05",
    tier: 1,
    featureIds: ["F-P0-08", "F-P0-11"],
    name: "Featured Buildemics Researchers sort before ordinary students by default",
    async run(ctx) {
      // Publish an ordinary non-researcher student so both types exist
      await signupAndPublishStudent(ctx, { fullName: `Ordinary Student ${ctx.runId}` });
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getJson("/api/directory?limit=50");
      assertEqual(res.status, 200);
      let seenNonResearcher = false;
      for (const item of res.data.items) {
        if (!item.isResearcher) {
          seenNonResearcher = true;
        } else if (seenNonResearcher) {
          throw new Error(`Featured researcher ${item.fullName} appeared AFTER a non-researcher!`);
        }
      }

      // Check SSR /directory ordering matches (first featured card before ordinary)
      const featured = res.data.items.find((i) => i.isResearcher);
      const ordinary = res.data.items.find((i) => !i.isResearcher);
      assert(featured && ordinary, "Need both featured and ordinary profiles for ordering check");
      const htmlRes = await anon.getHtml("/directory");
      const idxF = htmlRes.text.indexOf(`/students/${featured.slug}`);
      const idxO = htmlRes.text.indexOf(`/students/${ordinary.slug}`);
      if (idxF !== -1 && idxO !== -1) {
        assert(idxF < idxO, "SSR /directory must render featured researcher before ordinary student");
      }
    },
  },
  {
    id: "DIR-T1-06",
    tier: 1,
    featureIds: ["F-P0-08"],
    name: "Pagination (page, limit) slices distinct results and reports total",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const p1 = await anon.getJson("/api/directory?page=1&limit=3");
      const p2 = await anon.getJson("/api/directory?page=2&limit=3");
      assertEqual(p1.status, 200);
      assertEqual(p2.status, 200);
      assert(p1.data.items.length === 3, `Expected 3 items on page 1, got ${p1.data.items.length}`);
      assert(p2.data.items.length >= 1, "Expected items on page 2");
      assert(p1.data.total >= 8, "Expected total >= 8");
      const ids1 = new Set(p1.data.items.map((i) => i.id));
      for (const item of p2.data.items) {
        assert(!ids1.has(item.id), `Page 2 repeated item ${item.id} from Page 1`);
      }
    },
  },
  {
    id: "DIR-T1-07",
    tier: 1,
    featureIds: ["F-P1-05"],
    name: "Facets metadata returns non-empty skills, subjects, and grades arrays",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getJson("/api/directory");
      assertEqual(res.status, 200);
      const f = res.data.facets;
      assert(f && Array.isArray(f.skills) && f.skills.length > 0, "facets.skills must be non-empty");
      assert(Array.isArray(f.subjects) && f.subjects.length > 0, "facets.subjects must be non-empty");
      assert(Array.isArray(f.grades) && f.grades.length > 0, "facets.grades must be non-empty");
    },
  },
  {
    id: "DIR-T1-08",
    tier: 1,
    featureIds: ["F-P0-08", "F-P0-09", "F-P1-05"],
    name: "Browser /directory empty search state and Clear Filters restoration",
    async run(ctx) {
      const browser = await launchBrowser();
      try {
        await browser.goto(`${ctx.baseUrl}/directory`, { waitMs: 600 });
        await browser.fillSelector('input[type="search"], input[placeholder*="search" i], input[name="q"]', "zzz_nonexistent_token_99999");
        await browser.waitForText(/no (?:matching )?(?:students|profiles|results)|nothing matched|no matches/i, 8000);
        await browser.clickByText(/clear/i, { selector: "button, a" });
        await browser.waitForCondition(
          () => document.querySelectorAll('a[href*="/students/"]').length >= 1,
          8000,
        );
      } finally {
        await browser.close();
      }
    },
  },

  // =========================================================================
  // Area 9: Public Profile SSR, Badge, Share & Demo Indicator (F-P0-10, F-P1-02, F-P1-03) — 6 Tests
  // =========================================================================
  {
    id: "SSR-T1-01",
    tier: 1,
    featureIds: ["F-P0-10"],
    name: "Full profile content renders in raw SSR HTML without JavaScript",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `SSR Student ${ctx.runId}`,
        headline: "SSR Molecular Simulation Explorer",
        bio: "Testing server-rendered HTML visibility without client JS.",
        skills: ["GROMACS", "Python"],
        researchInterests: ["Biophysics"],
        researchExperience: [
          {
            title: "Lab Assistant",
            organization: "OpenBio Lab",
            description: "Ran molecular dynamics trajectories.",
            duration: "2026",
          },
        ],
        publicLinks: { github: "https://github.com/ssr-student" },
      });
      await stu.client.postJson("/api/projects", {
        title: "SSR Project Protein Viewer",
        description: "WebGL protein viewer.",
        category: "Computational Biology",
        technologies: ["WebGL"],
      });

      const anon = createHttpClient(ctx.baseUrl);
      const htmlRes = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertEqual(htmlRes.status, 200);
      const plain = stripHtmlTags(htmlRes.text);
      assertIncludes(plain, stu.profile.fullName);
      assertIncludes(plain, "SSR Molecular Simulation Explorer");
      assertIncludes(plain, "Testing server-rendered HTML visibility");
      assertIncludes(plain, "GROMACS");
      assertIncludes(plain, "Biophysics");
      assertIncludes(plain, "Lab Assistant");
      assertIncludes(plain, "SSR Project Protein Viewer");
      assertIncludes(htmlRes.text, "https://github.com/ssr-student");
    },
  },
  {
    id: "SSR-T1-02",
    tier: 1,
    featureIds: ["F-P0-10", "F-P0-11"],
    name: "Buildemics Researcher badge renders on featured profiles and not on ordinary ones",
    async run(ctx) {
      const ordinary = await signupAndPublishStudent(ctx, { fullName: `Ordinary Badge ${ctx.runId}` });
      const anon = createHttpClient(ctx.baseUrl);
      const featuredDir = await anon.getJson("/api/directory?featured=true");
      const featuredSlug = featuredDir.data.items[0].slug;

      const featuredHtml = await anon.getHtml(`/students/${featuredSlug}`);
      assertEqual(featuredHtml.status, 200);
      assertIncludes(featuredHtml.text, "Buildemics Researcher");

      const ordinaryHtml = await anon.getHtml(`/students/${ordinary.profile.slug}`);
      assertEqual(ordinaryHtml.status, 200);
      assertNotIncludes(stripHtmlTags(ordinaryHtml.text), "Buildemics Researcher", "Ordinary student must NOT show Buildemics Researcher badge");
    },
  },
  {
    id: "SSR-T1-03",
    tier: 1,
    featureIds: ["F-P1-03"],
    name: "Seeded 8-10 demo profiles are marked isDemo=true with visible demo indicator",
    async run(ctx) {
      const realStu = await signupAndPublishStudent(ctx, { fullName: `Real Student ${ctx.runId}` });
      assertEqual(realStu.profile.isDemo, false, "Newly registered student must have isDemo=false");

      const anon = createHttpClient(ctx.baseUrl);
      const dir = await anon.getJson("/api/directory?limit=50");
      const demos = dir.data.items.filter((i) => i.isDemo === true);
      assert(demos.length >= 8 && demos.length <= 12, `Expected 8-10 seeded demo profiles, got ${demos.length}`);

      const demoHtml = await anon.getHtml(`/students/${demos[0].slug}`);
      assertEqual(demoHtml.status, 200);
      assertMatches(demoHtml.text, /demo\s*(profile|student|sample)/i, "Demo profile page must clearly indicate demo content");
    },
  },
  {
    id: "SSR-T1-04",
    tier: 1,
    featureIds: ["F-P1-02"],
    name: "Share button copies canonical profile URL and shows feedback",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, { fullName: `Share Student ${ctx.runId}` });
      const browser = await launchBrowser();
      try {
        await browser.grantClipboardPermissions(ctx.baseUrl);
        await browser.goto(`${ctx.baseUrl}/students/${stu.profile.slug}`, { waitMs: 500 });
        await browser.evaluate(() => {
          window.__e2eCopied = null;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
            navigator.clipboard.writeText = async (txt) => {
              window.__e2eCopied = txt;
              return orig(txt).catch(() => {});
            };
          } else {
            Object.defineProperty(navigator, "clipboard", {
              value: {
                writeText: async (txt) => {
                  window.__e2eCopied = txt;
                },
              },
              configurable: true,
            });
          }
        });

        await browser.clickByText(/share|copy link|copy url/i, { selector: "button" });
        await browser.waitForText(/copied/i, 5000);
        const copied = await browser.evaluate(() => window.__e2eCopied);
        if (copied) {
          assertIncludes(copied, `/students/${stu.profile.slug}`);
        }
      } finally {
        await browser.close();
      }
    },
  },
  {
    id: "SSR-T1-05",
    tier: 1,
    featureIds: ["F-P0-10", "F-P1-01"],
    name: "Public profile excludes private resume metadata and hidden email",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `NoLeak SSR ${ctx.runId}`,
        showEmail: false,
      });
      await stu.client.uploadFile("/api/documents/resume", {
        filename: "private-resume.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });

      const anon = createHttpClient(ctx.baseUrl);
      const htmlRes = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertEqual(htmlRes.status, 200);
      assertNoLeak(htmlRes.text, [
        stu.email,
        "ananya.rao.private@example.test",
        "private-resume.pdf",
        "storagePath",
        "extractedText",
        "passwordHash",
      ], "SSR /students/[slug]");
    },
  },
  {
    id: "SSR-T1-06",
    tier: 1,
    featureIds: ["F-P0-08", "F-P0-10"],
    name: "Clicking View Profile on directory card navigates to /students/[slug]",
    async run(ctx) {
      const browser = await launchBrowser();
      try {
        await browser.goto(`${ctx.baseUrl}/directory`, { waitMs: 500 });
        const href = await browser.evaluate(() => {
          const link = document.querySelector('a[href*="/students/"]');
          if (!link) return null;
          const h = link.getAttribute("href");
          link.click();
          return h;
        });
        assert(href, "Directory must contain at least one /students/[slug] card link");
        await browser.waitForCondition(
          (target) => window.location.pathname.includes(target.split("?")[0]),
          10000,
          href,
        );
      } finally {
        await browser.close();
      }
    },
  },

  // =========================================================================
  // Area 10: Buildemics Researcher Badge & Admin Control (F-P0-11, F-P1-04) — 5 Tests
  // =========================================================================
  {
    id: "ADMIN-T1-01",
    tier: 1,
    featureIds: ["F-P0-11", "F-P1-03"],
    name: "Seeded featured researchers (>=3) exist and sort first in directory",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getJson("/api/directory?limit=50");
      assertEqual(res.status, 200);
      const researchers = res.data.items.filter((i) => i.isResearcher === true);
      assert(researchers.length >= 3, `Expected >=3 seeded featured researchers, got ${researchers.length}`);
      for (let i = 0; i < researchers.length; i += 1) {
        assertEqual(res.data.items[i].isResearcher, true, `Index ${i} must be featured researcher`);
      }
    },
  },
  {
    id: "ADMIN-T1-02",
    tier: 1,
    featureIds: ["F-P0-11", "F-P1-04"],
    name: "Non-admin student is blocked (403) from /api/admin/researchers",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "admblk" });
      const getRes = await stu.client.getJson("/api/admin/researchers");
      assertStatusIn(getRes.status, [401, 403], "Student GET /api/admin/researchers");
      const postRes = await stu.client.postJson("/api/admin/researchers", {
        profileId: stu.profile.id,
        isResearcher: true,
      });
      assertStatusIn(postRes.status, [401, 403], "Student POST /api/admin/researchers");
    },
  },
  {
    id: "ADMIN-T1-03",
    tier: 1,
    featureIds: ["F-P1-04"],
    name: "Non-admin student is blocked from /admin page",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "admui" });
      const res = await stu.client.request("/admin", { redirect: "manual" });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location") || "";
        assert(!loc.endsWith("/admin"), "Student should be redirected away from /admin");
      } else {
        assertStatusIn(res.status, [401, 403], "Non-admin GET /admin must forbid or redirect");
      }
    },
  },
  {
    id: "ADMIN-T1-04",
    tier: 1,
    featureIds: ["F-P0-11", "F-P1-04"],
    name: "Admin lists profiles and promotes student to Buildemics Researcher",
    async run(ctx) {
      const admin = await loginAdminOrSkip(ctx);
      const stu = await signupAndPublishStudent(ctx, { fullName: `Admin Promote ${ctx.runId}` });

      const listRes = await admin.client.getJson("/api/admin/researchers");
      assertEqual(listRes.status, 200, `Admin list failed: ${listRes.rawText}`);

      const toggleRes = await admin.client.postJson("/api/admin/researchers", {
        profileId: stu.profile.id,
        isResearcher: true,
      });
      assertEqual(toggleRes.status, 200, `Admin promote failed: ${toggleRes.rawText}`);

      const anon = createHttpClient(ctx.baseUrl);
      const page = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertIncludes(page.text, "Buildemics Researcher");
    },
  },
  {
    id: "ADMIN-T1-05",
    tier: 1,
    featureIds: ["F-P0-11", "F-P1-04"],
    name: "Admin demotes researcher back to ordinary student",
    async run(ctx) {
      const admin = await loginAdminOrSkip(ctx);
      const stu = await signupAndPublishStudent(ctx, { fullName: `Admin Demote ${ctx.runId}` });

      const promo = await admin.client.postJson("/api/admin/researchers", {
        profileId: stu.profile.id,
        isResearcher: true,
      });
      assertEqual(promo.status, 200);

      const demo = await admin.client.postJson("/api/admin/researchers", {
        profileId: stu.profile.id,
        isResearcher: false,
      });
      assertEqual(demo.status, 200);

      const anon = createHttpClient(ctx.baseUrl);
      const page = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertNotIncludes(stripHtmlTags(page.text), "Buildemics Researcher");
    },
  },

  // =========================================================================
  // Area 11: SEO & LLM Discoverability (F-P0-12, F-P1-02) — 7 Tests
  // =========================================================================
  {
    id: "SEO-T1-01",
    tier: 1,
    featureIds: ["F-P0-12"],
    name: "Dynamic <title>, <meta name='description'>, and canonical URL on /students/[slug]",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `SEO Meta ${ctx.runId}`,
        headline: "Atmospheric Aerosol Modeling Researcher",
      });
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertEqual(res.status, 200);
      const tags = extractMetaTags(res.text);
      assert(tags.title && tags.title.includes(stu.profile.fullName), `Title "${tags.title}" missing student name`);
      assert(tags.description && tags.description.length > 10, "Missing meta description");
      assert(tags.canonical && tags.canonical.endsWith(`/students/${stu.profile.slug}`), `Canonical "${tags.canonical}" must end with /students/${stu.profile.slug}`);
    },
  },
  {
    id: "SEO-T1-02",
    tier: 1,
    featureIds: ["F-P0-12", "F-P1-02"],
    name: "OpenGraph metadata and dynamic /students/[slug]/opengraph-image",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `OG Image ${ctx.runId}`,
        headline: "Computational Neuroscience Researcher",
      });
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertEqual(res.status, 200);
      const tags = extractMetaTags(res.text);
      assert(tags.ogTitle && tags.ogTitle.includes(stu.profile.fullName), "og:title missing student name");
      assert(tags.ogDescription && tags.ogDescription.length > 5, "og:description missing");
      assert(tags.ogImage, "og:image meta tag missing");

      let ogMetaTarget = tags.ogImage;
      if (/^https?:\/\//i.test(tags.ogImage)) {
        const parsedOg = new URL(tags.ogImage);
        const parsedBase = new URL(ctx.baseUrl);
        if (
          parsedOg.origin === parsedBase.origin ||
          parsedOg.hostname === "localhost" ||
          parsedOg.hostname === "127.0.0.1"
        ) {
          ogMetaTarget = parsedOg.pathname + parsedOg.search;
        }
      }
      const ogMetaRes = await anon.request(ogMetaTarget);
      assertEqual(ogMetaRes.status, 200, `og:image meta URL (${tags.ogImage}) must return 200`);
      const ogMetaCt = ogMetaRes.headers.get("content-type") || "";
      assert(ogMetaCt.startsWith("image/"), `Expected image/* content-type for og:image meta URL, got ${ogMetaCt}`);
      assert(ogMetaRes.buffer.length > 100, "og:image meta URL returned empty image bytes");

      const ogRes = await anon.request(`/students/${stu.profile.slug}/opengraph-image`);
      assertEqual(ogRes.status, 200, "opengraph-image endpoint must return 200");
      const ct = ogRes.headers.get("content-type") || "";
      assert(ct.startsWith("image/"), `Expected image/* content-type, got ${ct}`);
      assert(ogRes.buffer.length > 100, "opengraph-image returned empty image bytes");
    },
  },
  {
    id: "SEO-T1-03",
    tier: 1,
    featureIds: ["F-P0-12"],
    name: "Valid Schema.org Person JSON-LD on public student profile",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `JSONLD Student ${ctx.runId}`,
        headline: "Quantum Error Correction Researcher",
        skills: ["Qiskit", "Python"],
        subjects: ["Physics"],
        publicLinks: { github: "https://github.com/jsonld-demo" },
      });
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertEqual(res.status, 200);

      const blocks = extractJsonLd(res.text);
      const person = validatePersonJsonLd(blocks, {
        expectedName: stu.profile.fullName,
        expectedSlug: stu.profile.slug,
        expectedLinks: ["https://github.com/jsonld-demo"],
        forbiddenStrings: [stu.email],
      });
      assert(Array.isArray(person.knowsAbout) && person.knowsAbout.length > 0, "JSON-LD Person should populate knowsAbout");
    },
  },
  {
    id: "SEO-T1-04",
    tier: 1,
    featureIds: ["F-P0-12"],
    name: "Dynamic /sitemap.xml includes homepage, /directory, and published profiles",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, { fullName: `Sitemap Student ${ctx.runId}` });
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getText("/sitemap.xml");
      assertEqual(res.status, 200);
      const ct = res.headers.get("content-type") || "";
      assert(ct.includes("xml"), `Expected XML content-type for sitemap.xml, got ${ct}`);
      const urls = extractSitemapUrls(res.text);
      assert(urls.some((u) => new URL(u).pathname === "/"), "Sitemap missing homepage /");
      assert(urls.some((u) => new URL(u).pathname === "/directory"), "Sitemap missing /directory");
      assert(urls.some((u) => u.includes(`/students/${stu.profile.slug}`)), "Sitemap missing published student slug");
    },
  },
  {
    id: "SEO-T1-05",
    tier: 1,
    featureIds: ["F-P0-12"],
    name: "/sitemap.xml excludes private, auth, dashboard, and admin routes",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getText("/sitemap.xml");
      assertEqual(res.status, 200);
      const urls = extractSitemapUrls(res.text);
      for (const u of urls) {
        const p = new URL(u).pathname;
        assert(
          !p.startsWith("/dashboard") && !p.startsWith("/admin") && !p.startsWith("/api") && !p.startsWith("/login") && !p.startsWith("/signup"),
          `Private/auth route leaked into sitemap.xml: ${u}`,
        );
      }
    },
  },
  {
    id: "SEO-T1-06",
    tier: 1,
    featureIds: ["F-P0-12"],
    name: "/robots.txt allows public pages and disallows private dashboard/admin/api routes",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getText("/robots.txt");
      assertEqual(res.status, 200);
      const parsed = parseRobotsTxt(res.text);
      assert(parsed.isAllowed("/"), "robots.txt must allow /");
      assert(parsed.isAllowed("/directory"), "robots.txt must allow /directory");
      assert(parsed.isAllowed("/students/sample"), "robots.txt must allow /students/");
      assert(!parsed.isAllowed("/dashboard"), "robots.txt should disallow /dashboard");
      assert(!parsed.isAllowed("/admin"), "robots.txt should disallow /admin");
      assert(!parsed.isAllowed("/api/profile"), "robots.txt should disallow /api/");
      assert(parsed.sitemaps.length >= 1, "robots.txt should declare Sitemap:");
    },
  },
  {
    id: "SEO-T1-07",
    tier: 1,
    featureIds: ["F-P0-12"],
    name: "Dynamic /llms.txt describes Buildemics and lists currently published profiles",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, { fullName: `LlmsIndex ${ctx.runId}` });
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getText("/llms.txt");
      assertEqual(res.status, 200);
      const parsed = parseLlmsTxt(res.text);
      assertIncludes(parsed.raw.toLowerCase(), "buildemics");
      assertIncludes(parsed.raw, "/directory");
      assertIncludes(parsed.raw, `/students/${stu.profile.slug}`);
    },
  },

  // =========================================================================
  // Area 12: Branded Responsive Landing Page (F-P0-13) — 5 Tests
  // =========================================================================
  {
    id: "LAND-T1-01",
    tier: 1,
    featureIds: ["F-P0-13"],
    name: "SSR Landing page renders required heading, description, and CTAs",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getHtml("/");
      assertEqual(res.status, 200);
      const plain = stripHtmlTags(res.text);
      assertIncludes(plain, "Buildemics");
      assertIncludes(plain, "Discover the next generation of researchers.");
      assertIncludes(plain, "Explore Students");
      assertIncludes(plain, "Create Your Profile");
      assertIncludes(res.text, "/directory");
      assert(res.text.includes("/signup") || res.text.includes("/dashboard"), "Create Your Profile CTA should link to /signup or /dashboard");
    },
  },
  {
    id: "LAND-T1-02",
    tier: 1,
    featureIds: ["F-P0-13", "F-P0-11"],
    name: "Featured Buildemics Researchers section rendered on homepage linking to profiles",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getHtml("/");
      assertEqual(res.status, 200);
      assertMatches(res.text, /featured.*researcher|buildemics researcher/i);
      assertMatches(res.text, /href=["'][^"']*\/students\/[a-z0-9-]+/i, "Homepage featured section must link to /students/[slug]");
    },
  },
  {
    id: "LAND-T1-03",
    tier: 1,
    featureIds: ["F-P0-13"],
    name: "Exact Buildemics brand palette tokens and Inter font applied on /",
    async run(ctx) {
      const browser = await launchBrowser();
      try {
        await browser.goto(`${ctx.baseUrl}/`, { waitMs: 500 });
        const layout = await browser.auditLayout();
        const css = layout.combinedCss || "";
        // Verify Inter font & light/chalk background (not all-purple)
        assert(
          (layout.fontFamily || "").toLowerCase().includes("inter") || css.includes("inter"),
          `Expected Inter font, got fontFamily=${layout.fontFamily}`,
        );
        // Check palette hex tokens (#5c1fd0, #2f1aa3, #ba8cee, #252829, #f1f5f6, #f4f2ff) or RGB equivalents
        const hasSpark = css.includes("5c1fd0") || css.includes("92, 31, 208");
        const hasInk = css.includes("252829") || css.includes("37, 40, 41");
        const hasChalk = css.includes("f1f5f6") || css.includes("241, 245, 246");
        assert(hasSpark && hasInk && hasChalk, "Expected Buildemics brand palette tokens (#5C1FD0, #252829, #F1F5F6) in CSS");
        assert(layout.bodyBg !== "rgb(92, 31, 208)" && layout.bodyBg !== "rgb(47, 26, 163)", "Body background should be Chalk/light, not all-purple");
      } finally {
        await browser.close();
      }
    },
  },
  {
    id: "LAND-T1-04",
    tier: 1,
    featureIds: ["F-P0-13"],
    name: "Navigation and Footer internal links resolve without 404/500",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getHtml("/");
      assertEqual(res.status, 200);
      const links = extractInternalLinks(res.text, ctx.baseUrl, { navAndFooterOnly: true });
      const checkList = links.length > 0 ? links : extractInternalLinks(res.text, ctx.baseUrl);
      assert(checkList.length > 0, "Expected internal links on landing page");
      for (const link of checkList) {
        const r = await anon.request(link);
        assert(r.status < 400, `Broken link ${link} on landing page returned ${r.status}`);
      }
    },
  },
  {
    id: "LAND-T1-05",
    tier: 1,
    featureIds: ["F-P0-13"],
    name: "Platform explanation section describing PhD mentorship and research workflow",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const res = await anon.getHtml("/");
      assertEqual(res.status, 200);
      const plain = stripHtmlTags(res.text).toLowerCase();
      assert(
        (plain.includes("phd") || plain.includes("mentor")) && plain.includes("research"),
        "Landing page must explain Buildemics PhD mentorship and student research",
      );
    },
  },
];
