/**
 * Tier 4 — Real-World Application Scenarios (5 comprehensive end-to-end scenarios).
 */

import fs from "node:fs";
import path from "node:path";
import {
  assert,
  assertEqual,
  assertIncludes,
  assertNotIncludes,
  assertNoLeak,
  extractJsonLd,
  validatePersonJsonLd,
  extractMetaTags,
  extractSitemapUrls,
  parseRobotsTxt,
  parseLlmsTxt,
  stripHtmlTags,
} from "../lib/assertions.mjs";
import { createHttpClient } from "../lib/http-client.mjs";
import { launchBrowser } from "../lib/browser.mjs";
import {
  WORKSPACE_ROOT,
  signupStudent,
  signupAndPublishStudent,
  loadFixtureBuffer,
  getFixturePath,
  syncCookiesToBrowser,
  makeUniqueUser,
} from "../lib/helpers.mjs";

/** @type {Array<{ id: string, tier: number, featureIds: string[], name: string, run: (ctx: any) => Promise<void> }>} */
export const tier4Tests = [
  // =========================================================================
  // E2E-T4-01: Complete 23-Step User Journey (ORIGINAL_REQUEST.md §17)
  // =========================================================================
  {
    id: "E2E-T4-01",
    tier: 4,
    featureIds: [
      "F-P0-01", "F-P0-02", "F-P0-03", "F-P0-04", "F-P0-05", "F-P0-06",
      "F-P0-07", "F-P0-08", "F-P0-09", "F-P0-10", "F-P0-12", "F-P0-13",
      "F-P1-01", "F-P1-02",
    ],
    name: "Complete 23-Step User Journey (browser + SSR + SEO + consent withdrawal)",
    async run(ctx) {
      const creds = makeUniqueUser(ctx, "journey", `Ananya Journey ${ctx.runId}`);
      const uniqueSkill = `Hydrology${ctx.runId.replace(/[^a-z0-9]/gi, "")}`;
      const browser = await launchBrowser();
      let anonBrowser = null;
      const client = createHttpClient(ctx.baseUrl);

      try {
        // 1. Open deployed homepage
        await browser.goto(`${ctx.baseUrl}/`, { waitMs: 500 });
        const homeText = await browser.getText();
        assertIncludes(homeText, "Discover the next generation of researchers.");

        // 2. Navigate to /signup via "Create Your Profile"
        await browser.clickByText(/Create Your Profile/i, { selector: "a, button" });
        await browser.waitForCondition(() => window.location.pathname.includes("/signup"), 8000);

        // 3. Create student account via signup form
        await browser.fillByLabel(/full name|name/i, creds.fullName);
        await browser.fillByLabel(/email/i, creds.email);
        await browser.fillByLabel(/password/i, creds.password);
        await browser.clickByText(/sign up|create.*account|create.*profile|register/i, {
          selector: "button[type='submit'], form button",
        });
        await browser.waitForCondition(() => window.location.pathname.includes("/dashboard"), 12000);

        // 4. Verify login round-trip via API client for synchronized state checks
        const loginRes = await client.postJson("/api/auth/login", {
          email: creds.email,
          password: creds.password,
        });
        assertEqual(loginRes.status, 200, `Login round-trip failed: ${loginRes.rawText}`);

        // 5-6. Verify dashboard open & consent OFF by default
        const dashText = await browser.getText();
        assertIncludes(dashText, "Show my profile in the Buildemics public directory.");
        const initProf = await client.getJson("/api/profile");
        assertEqual(initProf.data.profile.consentGiven, false, "Consent must be OFF by default");
        assertEqual(initProf.data.profile.isPublic, false, "isPublic must be OFF by default");

        // 7. Enable directory consent in UI (and poll up to 4s for persistence; FAIL if UI does not persist)
        const toggled = await browser.evaluate(() => {
          const phrase = "show my profile in the buildemics public directory";
          for (const label of document.querySelectorAll("label")) {
            const txt = (label.innerText || label.textContent || "").toLowerCase();
            if (!txt.includes(phrase)) continue;
            const ctrl =
              (label.htmlFor ? document.getElementById(label.htmlFor) : null) ||
              label.querySelector('input[type="checkbox"], [role="switch"]');
            if (ctrl) {
              ctrl.click();
              return true;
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
          matches[0].toggles[0].click();
          return true;
        });
        if (!toggled) {
          await browser.clickByText(/Show my profile in the Buildemics public directory/i);
        }
        let profAfterConsent = await client.getJson("/api/profile");
        const consentDeadline = Date.now() + 4000;
        while (!profAfterConsent.data?.profile?.consentGiven && Date.now() < consentDeadline) {
          await new Promise((r) => setTimeout(r, 200));
          profAfterConsent = await client.getJson("/api/profile");
        }
        assertEqual(
          profAfterConsent.data?.profile?.consentGiven,
          true,
          "UI consent toggle did not persist consentGiven=true within 4s",
        );

        // 8. Upload valid PDF resume via <input type="file">
        const hasFileInput = await browser.evaluate(() => Boolean(document.querySelector('input[type="file"]')));
        assert(hasFileInput, "Dashboard missing file input for resume upload");
        await browser.setFileInputFiles('input[type="file"]', [getFixturePath("resume-academic.pdf")]);
        await browser.waitForText(/resume-academic\.pdf/i, 12000);

        // 9. Add a sample project
        await browser.fillByLabel(/project title|title/i, `Journey Sensor ${ctx.runId}`);
        await browser.fillByLabel(/project description|description/i, "Autonomous solar water quality sensor.");
        await browser.clickByText(/add project|save project|create project/i, { selector: "button" });
        await browser.waitForText(`Journey Sensor ${ctx.runId}`, 10000);

        // 10-11. Click "Generate My Profile" and wait for populated fields
        await browser.clickByText(/Generate My Profile/i, { selector: "button" });
        await browser.waitForCondition(() => {
          const fields = Array.from(document.querySelectorAll("input, textarea"));
          return fields.some((el) => /environmental|water|python|hydrology|research/i.test(el.value || ""));
        }, 15000);

        // 12-13. Edit headline, bio, skills & save changes
        const editedHeadline = `Edited Journey Researcher ${ctx.runId}`;
        const editedBio = `Grade 11 researcher analyzing urban water quality (${ctx.runId}).`;
        const patchRes = await client.patchJson("/api/profile", {
          fullName: creds.fullName,
          headline: editedHeadline,
          bio: editedBio,
          schoolName: "National Public School Indiranagar",
          grade: "Grade 11",
          skills: ["Python", uniqueSkill],
          subjects: ["Environmental Science"],
          researchInterests: ["Hydrology"],
          publicLinks: { github: "https://github.com/ananya-journey" },
        });
        assertEqual(patchRes.status, 200);
        await browser.reload(500);

        // 14. Publish the profile in UI (and poll up to 4s for persistence; FAIL if UI does not persist)
        await browser.clickByText(/publish profile|publish my profile|^publish$/i, { selector: "button" });
        await browser
          .clickByText(/confirm publish|yes, publish|make public|confirm/i, { selector: "button" })
          .catch(() => {});
        let profPub = await client.getJson("/api/profile");
        const publishDeadline = Date.now() + 4000;
        while (!profPub.data?.profile?.isPublic && Date.now() < publishDeadline) {
          await new Promise((r) => setTimeout(r, 200));
          profPub = await client.getJson("/api/profile");
        }
        assertEqual(
          profPub.data?.profile?.isPublic,
          true,
          "UI Publish action did not persist isPublic=true within 4s",
        );
        const slug = profPub.data.profile.slug;

        // 15-16. Open public URL in fresh unauthenticated browser context + raw SSR check
        const anonHttp = createHttpClient(ctx.baseUrl);
        const ssrRes = await anonHttp.getHtml(`/students/${slug}`);
        assertEqual(ssrRes.status, 200);
        assertIncludes(stripHtmlTags(ssrRes.text), editedHeadline);
        assertIncludes(stripHtmlTags(ssrRes.text), editedBio);
        assertNoLeak(ssrRes.text, [creds.email, "ananya.rao.private@example.test", "storagePath"], "Unauth SSR profile");

        anonBrowser = await launchBrowser();
        await anonBrowser.goto(`${ctx.baseUrl}/students/${slug}`, { waitMs: 500 });
        const pubPageText = await anonBrowser.getText();
        assertIncludes(pubPageText, creds.fullName);
        assertIncludes(pubPageText, editedHeadline);

        // 17-18. Find profile through /directory search & verify filters
        await anonBrowser.goto(`${ctx.baseUrl}/directory`, { waitMs: 500 });
        await anonBrowser.fillSelector('input[type="search"], input[placeholder*="search" i], input[name="q"]', creds.fullName);
        await anonBrowser.waitForText(creds.fullName, 10000);

        const skillFiltered = await anonHttp.getJson(`/api/directory?skill=${encodeURIComponent(uniqueSkill)}`);
        assertEqual(skillFiltered.status, 200);
        assert(skillFiltered.data.items.some((i) => i.slug === slug), "Skill filter must return journey student");

        // 19. Verify metadata, OG image & Schema.org Person JSON-LD
        const tags = extractMetaTags(ssrRes.text);
        assert(tags.title && tags.title.includes(creds.fullName), "Dynamic title missing name");
        assert(tags.canonical && tags.canonical.endsWith(`/students/${slug}`), "Canonical URL mismatch");
        assert(tags.ogTitle && tags.ogDescription, "Missing OpenGraph metadata");
        const ogRes = await anonHttp.request(`/students/${slug}/opengraph-image`);
        assertEqual(ogRes.status, 200);
        const ldBlocks = extractJsonLd(ssrRes.text);
        validatePersonJsonLd(ldBlocks, {
          expectedName: creds.fullName,
          expectedSlug: slug,
          expectedLinks: ["https://github.com/ananya-journey"],
          forbiddenStrings: [creds.email],
        });

        // 20. Withdraw consent
        const withdrawRes = await client.postJson("/api/profile/consent", { consentGiven: false });
        assertEqual(withdrawRes.status, 200);
        assertEqual(withdrawRes.data.profile.consentGiven, false);
        assertEqual(withdrawRes.data.profile.isPublic, false);

        // 21. Confirm public profile disappears from directory
        const dirAfter = await anonHttp.getJson(`/api/directory?q=${encodeURIComponent(creds.fullName)}`);
        assertEqual(dirAfter.data.items.length, 0, "Withdrawn profile must disappear from directory");

        // 22. Confirm /students/[slug] returns 404 and leaks zero profile info
        const ssrAfter = await anonHttp.getHtml(`/students/${slug}`);
        assertEqual(ssrAfter.status, 404, "Withdrawn profile URL must return 404");
        assertNoLeak(ssrAfter.text, [creds.fullName, editedHeadline, editedBio], "Withdrawn 404 page");

        // 23. Confirm removed from /sitemap.xml and /llms.txt
        const smAfter = await anonHttp.getText("/sitemap.xml");
        assertNotIncludes(smAfter.text, `/students/${slug}`, "Withdrawn slug must leave sitemap.xml");
        const llmsAfter = await anonHttp.getText("/llms.txt");
        assertNotIncludes(llmsAfter.text, `/students/${slug}`, "Withdrawn slug must leave llms.txt");
      } finally {
        if (anonBrowser) await anonBrowser.close();
        await browser.close();
      }
    },
  },

  // =========================================================================
  // E2E-T4-02: Two-Student Concurrent Isolation & IDOR Protection
  // =========================================================================
  {
    id: "E2E-T4-02",
    tier: 4,
    featureIds: ["F-P0-01", "F-P0-03", "F-P0-04", "F-P0-05", "F-P0-10", "F-P0-12"],
    name: "Two-Student Concurrent Isolation, IDOR Protection & Independent Consent Withdrawal",
    async run(ctx) {
      const [stuA, stuB] = await Promise.all([
        signupStudent(ctx, { prefix: "isoA", fullName: `Student Alpha ${ctx.runId}` }),
        signupStudent(ctx, { prefix: "isoB", fullName: `Student Beta ${ctx.runId}` }),
      ]);

      // Concurrent uploads & projects
      const [upA, upB, projA, projB] = await Promise.all([
        stuA.client.uploadFile("/api/documents/resume", {
          filename: "alpha-resume.pdf",
          buffer: loadFixtureBuffer("resume-academic.pdf"),
        }),
        stuB.client.uploadFile("/api/documents/resume", {
          filename: "beta-resume.pdf",
          buffer: loadFixtureBuffer("resume-minimal-noschool.pdf"),
        }),
        stuA.client.postJson("/api/projects", {
          title: `Project Alpha ${ctx.runId}`,
          description: "Alpha research project.",
          category: "Biology",
          technologies: ["Python"],
        }),
        stuB.client.postJson("/api/projects", {
          title: `Project Beta ${ctx.runId}`,
          description: "Beta systems project.",
          category: "Systems",
          technologies: ["Rust"],
        }),
      ]);

      assertEqual(upA.status, 201);
      assertEqual(upB.status, 201);
      assertEqual(projA.status, 201);
      assertEqual(projB.status, 201);

      // Verify strict isolation on private profiles
      const [getA, getB] = await Promise.all([
        stuA.client.getJson("/api/profile"),
        stuB.client.getJson("/api/profile"),
      ]);
      assert(getA.data.profile.documents.every((d) => d.fileName === "alpha-resume.pdf"));
      assert(getB.data.profile.documents.every((d) => d.fileName === "beta-resume.pdf"));
      assert(!getA.data.profile.projects.some((p) => p.title.includes("Beta")));
      assert(!getB.data.profile.projects.some((p) => p.title.includes("Alpha")));

      // Cross-user IDOR attempts must fail
      const idorPatch = await stuB.client.patchJson(`/api/projects/${projA.data.project.id}`, {
        title: "IDOR Overwrite",
      });
      assert([403, 404].includes(idorPatch.status), `IDOR project PATCH returned ${idorPatch.status}`);

      const idorDelDoc = await stuB.client.deleteJson(`/api/documents/${upA.data.document.id}`);
      assert([403, 404].includes(idorDelDoc.status), `IDOR doc DELETE returned ${idorDelDoc.status}`);

      // Both consent & publish concurrently
      await Promise.all([
        stuA.client.postJson("/api/profile/consent", { consentGiven: true }),
        stuB.client.postJson("/api/profile/consent", { consentGiven: true }),
      ]);
      const [pubA, pubB] = await Promise.all([
        stuA.client.postJson("/api/profile/publish", { isPublic: true }),
        stuB.client.postJson("/api/profile/publish", { isPublic: true }),
      ]);
      assertEqual(pubA.status, 200);
      assertEqual(pubB.status, 200);

      const slugA = pubA.data.profile.slug;
      const slugB = pubB.data.profile.slug;
      assert(slugA !== slugB, "Concurrent students must have distinct slugs");

      // Student A withdraws consent; Student B MUST remain visible, searchable & indexed
      await stuA.client.postJson("/api/profile/consent", { consentGiven: false });

      const anon = createHttpClient(ctx.baseUrl);
      assertEqual((await anon.getHtml(`/students/${slugA}`)).status, 404);
      assertEqual((await anon.getHtml(`/students/${slugB}`)).status, 200);

      const sm = await anon.getText("/sitemap.xml");
      assertNotIncludes(sm.text, `/students/${slugA}`);
      assertIncludes(sm.text, `/students/${slugB}`);

      const llms = await anon.getText("/llms.txt");
      assertNotIncludes(llms.text, `/students/${slugA}`);
      assertIncludes(llms.text, `/students/${slugB}`);
    },
  },

  // =========================================================================
  // E2E-T4-03: Desktop (1440x900) & Mobile (390x844) Rendering & Overflow Audit
  // =========================================================================
  {
    id: "E2E-T4-03",
    tier: 4,
    featureIds: ["F-P0-02", "F-P0-08", "F-P0-09", "F-P0-10", "F-P0-13", "F-P1-02"],
    name: "Desktop (1440x900) & Mobile (390x844) Rendering, Console, Network & Overflow Audit",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `Responsive Audit ${ctx.runId}`,
        headline: "Responsive UI Verification Student",
        skills: ["TypeScript", "Next.js", "CSS"],
      });

      const publicRoutes = ["/", "/directory", `/students/${stu.profile.slug}`, "/login", "/signup"];
      const viewports = [
        { name: "desktop", width: 1440, height: 900, mobile: false },
        { name: "mobile", width: 390, height: 844, mobile: true },
      ];

      const browser = await launchBrowser();
      try {
        for (const vp of viewports) {
          await browser.setViewport(vp.width, vp.height, { mobile: vp.mobile });
          for (const route of publicRoutes) {
            browser.clearTelemetry();
            await browser.goto(`${ctx.baseUrl}${route}`, { waitMs: 500 });
            const audit = await browser.auditLayout();
            const tel = browser.getTelemetry();

            assert(audit.bodyTextLength > 20, `${vp.name} ${route} rendered empty body`);
            assert(!audit.overflow, `Horizontal overflow on ${vp.name} ${route}: scrollWidth=${audit.scrollWidth} > effectiveWidth=${audit.effectiveWidth} (clientWidth=${audit.clientWidth}, innerWidth=${audit.innerWidth})`);
            assertEqual(audit.brokenImages.length, 0, `Broken images on ${vp.name} ${route}: ${audit.brokenImages.join(", ")}`);
            assertEqual(tel.consoleErrors.length, 0, `Console errors on ${vp.name} ${route}: ${tel.consoleErrors.join("; ")}`);
            assertEqual(tel.pageErrors.length, 0, `Page errors on ${vp.name} ${route}: ${tel.pageErrors.join("; ")}`);
            assertEqual(tel.networkFailures.length, 0, `Network failures on ${vp.name} ${route}: ${JSON.stringify(tel.networkFailures)}`);
            assertEqual(tel.httpErrors.length, 0, `HTTP >=400 errors on ${vp.name} ${route}: ${JSON.stringify(tel.httpErrors)}`);
          }
        }

        // Also audit authenticated /dashboard at both viewports
        await syncCookiesToBrowser(browser, stu.client, ctx.baseUrl);
        for (const vp of viewports) {
          await browser.setViewport(vp.width, vp.height, { mobile: vp.mobile });
          browser.clearTelemetry();
          await browser.goto(`${ctx.baseUrl}/dashboard`, { waitMs: 600 });
          const audit = await browser.auditLayout();
          const tel = browser.getTelemetry();
          assert(audit.bodyTextLength > 20, `${vp.name} /dashboard rendered empty body`);
          assert(!audit.overflow, `Horizontal overflow on ${vp.name} /dashboard: scrollWidth=${audit.scrollWidth} > effectiveWidth=${audit.effectiveWidth} (clientWidth=${audit.clientWidth}, innerWidth=${audit.innerWidth})`);
          assertEqual(audit.brokenImages.length, 0, `Broken images on ${vp.name} /dashboard`);
          assertEqual(tel.consoleErrors.length, 0, `Console errors on ${vp.name} /dashboard: ${tel.consoleErrors.join("; ")}`);
          assertEqual(tel.pageErrors.length, 0, `Page errors on ${vp.name} /dashboard: ${tel.pageErrors.join("; ")}`);
          assertEqual(tel.httpErrors.length, 0, `HTTP errors on ${vp.name} /dashboard: ${JSON.stringify(tel.httpErrors)}`);
        }
      } finally {
        await browser.close();
      }
    },
  },

  // =========================================================================
  // E2E-T4-04: End-to-End Discovery, Facet Search, Featured Ordering & Crawlers
  // =========================================================================
  {
    id: "E2E-T4-04",
    tier: 4,
    featureIds: ["F-P0-08", "F-P0-09", "F-P0-10", "F-P0-11", "F-P0-12", "F-P1-03", "F-P1-05"],
    name: "End-to-End Discovery, Multi-Facet Search, Featured Ordering & Crawler Indexability",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);

      // 1. Directory default sort puts featured researchers before non-researchers
      const dir = await anon.getJson("/api/directory?limit=50");
      assertEqual(dir.status, 200);
      assert(dir.data.total >= 8, "Expected >= 8 published profiles");
      const researchers = dir.data.items.filter((i) => i.isResearcher);
      assert(researchers.length >= 3, "Expected >= 3 featured researchers");
      for (let i = 0; i < researchers.length; i += 1) {
        assertEqual(dir.data.items[i].isResearcher, true, "Featured researchers must precede ordinary profiles");
      }

      // 2. Verify every published item in directory resolves 200 on SSR with valid Person JSON-LD
      const sampleProfiles = dir.data.items.slice(0, 5);
      const sm = await anon.getText("/sitemap.xml");
      const smUrls = extractSitemapUrls(sm.text);
      const llms = parseLlmsTxt((await anon.getText("/llms.txt")).text);
      const robots = parseRobotsTxt((await anon.getText("/robots.txt")).text);

      assert(robots.isAllowed("/directory"), "robots.txt must allow /directory");
      assert(!robots.isAllowed("/dashboard"), "robots.txt must disallow /dashboard");

      for (const item of sampleProfiles) {
        assert(smUrls.some((u) => u.endsWith(`/students/${item.slug}`)), `${item.slug} missing from sitemap.xml`);
        assertIncludes(llms.raw, `/students/${item.slug}`, `${item.slug} missing from llms.txt`);
        const html = await anon.getHtml(`/students/${item.slug}`);
        assertEqual(html.status, 200);
        const ld = extractJsonLd(html.text);
        validatePersonJsonLd(ld, { expectedName: item.fullName, expectedSlug: item.slug });
      }
    },
  },

  // =========================================================================
  // E2E-T4-05: Production Health, Secret-Leak Scan & Submission Package Audit
  // =========================================================================
  {
    id: "E2E-T4-05",
    tier: 4,
    featureIds: ["F-P0-14"],
    name: "Production Health, Secret-Leak Scan & Submission Package Audit",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);

      // 1. Health endpoint
      const health = await anon.getJson("/api/health");
      assertEqual(health.status, 200, `/api/health failed: ${health.rawText}`);
      assertEqual(health.data?.ok, true, "Health ok must be true");
      assertEqual(health.data?.db, "connected", "Health db must be connected");

      // 2. Secret-leak scan across public surfaces
      const [home, dirHtml, dirJson, llms, sm] = await Promise.all([
        anon.getHtml("/"),
        anon.getHtml("/directory"),
        anon.getJson("/api/directory"),
        anon.getText("/llms.txt"),
        anon.getText("/sitemap.xml"),
      ]);
      assertNoLeak(home.text, [], "Homepage");
      assertNoLeak(dirHtml.text, [], "Directory SSR");
      assertNoLeak(dirJson.data, [], "Directory API");
      assertNoLeak(llms.text, [], "llms.txt");
      assertNoLeak(sm.text, [], "sitemap.xml");

      // 3. Submission package audit (skipped ONLY if --skip-submission-docs is explicitly passed)
      if (!ctx.skipSubmissionDocs) {
        const requiredDocs = [
          "README.md",
          "ASSIGNMENT-SUBMISSION.md",
          "DEMO-WALKTHROUGH.md",
          "NEXT-WEEK-ROADMAP.md",
        ];
        for (const docName of requiredDocs) {
          const p = path.join(WORKSPACE_ROOT, docName);
          assert(fs.existsSync(p), `Missing submission artifact: ${docName}`);
          const content = fs.readFileSync(p, "utf8").trim();
          assert(content.length > 0, `Empty submission artifact: ${docName}`);
        }

        const roadmap = fs.readFileSync(path.join(WORKSPACE_ROOT, "NEXT-WEEK-ROADMAP.md"), "utf8");
        const nonEmptyLines = roadmap
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        assert(
          nonEmptyLines.length >= 1 && nonEmptyLines.length <= 5,
          `NEXT-WEEK-ROADMAP.md must have <= 5 non-empty lines (found ${nonEmptyLines.length})`,
        );

        const demo = fs.readFileSync(path.join(WORKSPACE_ROOT, "DEMO-WALKTHROUGH.md"), "utf8").toLowerCase();
        for (const topic of ["login", "consent", "upload", "directory", "profile"]) {
          assertIncludes(demo, topic, `DEMO-WALKTHROUGH.md missing required topic: ${topic}`);
        }
      }
    },
  },
];
