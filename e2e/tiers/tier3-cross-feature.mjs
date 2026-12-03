/**
 * Tier 3 — Pairwise Cross-Feature Combination Tests (10 tests).
 * Verifies state synchronization and interactions across feature boundaries.
 */

import {
  assert,
  assertEqual,
  assertIncludes,
  assertNotIncludes,
  assertStatusIn,
  assertNoLeak,
  extractJsonLd,
  extractSitemapUrls,
  stripHtmlTags,
} from "../lib/assertions.mjs";
import { createHttpClient } from "../lib/http-client.mjs";
import { launchBrowser } from "../lib/browser.mjs";
import {
  signupStudent,
  signupAndPublishStudent,
  loginAdminOrSkip,
  loadFixtureBuffer,
} from "../lib/helpers.mjs";

/** @type {Array<{ id: string, tier: number, featureIds: string[], name: string, run: (ctx: any) => Promise<void> }>} */
export const tier3Tests = [
  {
    id: "PAIR-T3-01",
    tier: 3,
    featureIds: ["F-P0-03", "F-P0-08", "F-P0-10", "F-P0-12", "F-P1-02"],
    name: "Consent Withdrawal x Directory, SSR, OG Image, Sitemap & llms.txt",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `ConsentRipple ${ctx.runId}`,
        headline: "Consent Ripple Verification",
      });
      const slug = stu.profile.slug;
      const anon = createHttpClient(ctx.baseUrl);

      // Verify visible across all 6 surfaces before withdrawal
      const dir1 = await anon.getJson(`/api/directory?q=${encodeURIComponent(stu.profile.fullName)}`);
      assert(dir1.data.items.some((i) => i.slug === slug), "Must appear in /api/directory before withdrawal");
      const ssr1 = await anon.getHtml(`/students/${slug}`);
      assertEqual(ssr1.status, 200);
      const og1 = await anon.request(`/students/${slug}/opengraph-image`);
      assertEqual(og1.status, 200);
      const sm1 = await anon.getText("/sitemap.xml");
      assertIncludes(sm1.text, `/students/${slug}`);
      const llms1 = await anon.getText("/llms.txt");
      assertIncludes(llms1.text, `/students/${slug}`);

      // Withdraw consent
      const w = await stu.client.postJson("/api/profile/consent", { consentGiven: false });
      assertEqual(w.status, 200);
      assertEqual(w.data.profile.consentGiven, false);
      assertEqual(w.data.profile.isPublic, false);

      // Verify immediately absent across ALL surfaces
      const dir2 = await anon.getJson(`/api/directory?q=${encodeURIComponent(stu.profile.fullName)}`);
      assertEqual(dir2.data.items.length, 0, "Withdrawn profile must vanish from /api/directory");
      const dirHtml2 = await anon.getHtml(`/directory?q=${encodeURIComponent(stu.profile.fullName)}`);
      assertNotIncludes(dirHtml2.text, stu.profile.fullName, "Withdrawn profile must vanish from SSR /directory");
      const ssr2 = await anon.getHtml(`/students/${slug}`);
      assertEqual(ssr2.status, 404, "Withdrawn /students/[slug] must return 404");
      const og2 = await anon.request(`/students/${slug}/opengraph-image`);
      assertEqual(og2.status, 404, "Withdrawn opengraph-image must return 404");
      const sm2 = await anon.getText("/sitemap.xml");
      assertNotIncludes(sm2.text, `/students/${slug}`, "Withdrawn slug must vanish from sitemap.xml");
      const llms2 = await anon.getText("/llms.txt");
      assertNotIncludes(llms2.text, `/students/${slug}`, "Withdrawn slug must vanish from llms.txt");
    },
  },
  {
    id: "PAIR-T3-02",
    tier: 3,
    featureIds: ["F-P1-01", "F-P0-08", "F-P0-10", "F-P0-12"],
    name: "Field-Level Privacy x Directory API, SSR HTML & JSON-LD",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `PrivacyMatrix ${ctx.runId}`,
        schoolName: "Confidential Prep Academy",
        grade: "Grade 10 Confidential",
        location: "HiddenCity42",
        showSchool: false,
        showGrade: false,
        showLocation: false,
        showEmail: false,
      });
      const slug = stu.profile.slug;
      const anon = createHttpClient(ctx.baseUrl);

      // Phase 1: all optional personal fields hidden
      const d1 = await anon.getJson(`/api/directory?q=${encodeURIComponent(stu.profile.fullName)}`);
      const item1 = d1.data.items.find((i) => i.slug === slug);
      assert(item1, "Profile missing in directory");
      assertEqual(item1.schoolName, null);
      assertEqual(item1.grade, null);
      assertEqual(item1.location, null);
      assertEqual(item1.email, null);

      const h1 = await anon.getHtml(`/students/${slug}`);
      assertEqual(h1.status, 200);
      assertNoLeak(h1.text, ["Confidential Prep Academy", "Grade 10 Confidential", "HiddenCity42", stu.email], "SSR HTML privacy OFF");
      const ld1 = extractJsonLd(h1.text);
      assertNoLeak(ld1, ["Confidential Prep Academy", stu.email], "JSON-LD privacy OFF");

      // Phase 2: toggle showSchool=true, showEmail=true
      const patch = await stu.client.patchJson("/api/profile", {
        showSchool: true,
        showEmail: true,
      });
      assertEqual(patch.status, 200);

      const d2 = await anon.getJson(`/api/directory?q=${encodeURIComponent(stu.profile.fullName)}`);
      const item2 = d2.data.items.find((i) => i.slug === slug);
      assertEqual(item2.schoolName, "Confidential Prep Academy");
      assertEqual(item2.email, stu.email);

      const h2 = await anon.getHtml(`/students/${slug}`);
      assertIncludes(h2.text, "Confidential Prep Academy");
      assertIncludes(h2.text, stu.email);
      assertNotIncludes(h2.text, "Grade 10 Confidential", "showGrade is still false");
      const ld2 = extractJsonLd(h2.text);
      assert(JSON.stringify(ld2).includes("Confidential Prep Academy"), "JSON-LD should include school affiliation when showSchool=true");
    },
  },
  {
    id: "PAIR-T3-03",
    tier: 3,
    featureIds: ["F-P0-08", "F-P0-09", "F-P0-11"],
    name: "Featured Researcher Sorting x Keyword Search x Grade/Skill Filters",
    async run(ctx) {
      const anon = createHttpClient(ctx.baseUrl);
      const featuredRes = await anon.getJson("/api/directory?featured=true&limit=20");
      assertEqual(featuredRes.status, 200);
      const targetResearcher = featuredRes.data.items.find(
        (p) => p.skills?.length > 0 && p.grade && p.subjects?.length > 0,
      );
      assert(targetResearcher, "Need a seeded featured researcher with skill, grade, and subject");

      const sharedSkill = targetResearcher.skills[0];
      const sharedGrade = targetResearcher.grade;
      const sharedKeyword = `SharedCombo${ctx.runId.replace(/[^a-z0-9]/gi, "")}`;

      // Create a matching non-researcher student sharing exact skill & grade
      // and include targetResearcher's skill as keyword q so both match q + skill + grade!
      const ord = await signupAndPublishStudent(ctx, {
        fullName: `OrdinaryMatch ${sharedKeyword}`,
        headline: `${sharedSkill} student explorer`,
        skills: [sharedSkill],
        grade: sharedGrade,
        showGrade: true,
      });

      const combo = await anon.getJson(
        `/api/directory?q=${encodeURIComponent(sharedSkill)}&skill=${encodeURIComponent(sharedSkill)}&grade=${encodeURIComponent(sharedGrade)}`,
      );
      assertEqual(combo.status, 200);
      assert(combo.data.items.some((i) => i.slug === targetResearcher.slug), "Featured researcher missing from combined query");
      assert(combo.data.items.some((i) => i.slug === ord.profile.slug), "Matching ordinary student missing from combined query");

      // Verify featured researchers appear strictly before ordinary profiles
      let seenNonResearcher = false;
      for (const item of combo.data.items) {
        assert(
          item.skills.some((s) => s.toLowerCase() === sharedSkill.toLowerCase()),
          "Combined filter returned item without requested skill",
        );
        assertEqual(String(item.grade).toLowerCase(), sharedGrade.toLowerCase());
        if (!item.isResearcher) seenNonResearcher = true;
        else if (seenNonResearcher) throw new Error("Featured researcher sorted after non-researcher in combined query");
      }
    },
  },
  {
    id: "PAIR-T3-04",
    tier: 3,
    featureIds: ["F-P0-06", "F-P0-05", "F-P0-07"],
    name: "AI Generation Failure x Existing Saved Profile & Projects Preservation",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "aipres" });
      await stu.client.patchJson("/api/profile", {
        headline: "Saved Headline Must Survive",
        bio: "Saved Bio Must Survive",
        skills: ["CRISPR", "Python"],
      });
      await stu.client.postJson("/api/projects", {
        title: "Saved Project Must Survive",
        description: "Preserved project description.",
        category: "Biology",
        technologies: ["Python"],
      });

      // Trigger failing AI generation (nonexistent documentId)
      const failGen = await stu.client.postJson("/api/ai/generate-profile", {
        documentId: "nonexistent-doc-id-999",
      });
      assertStatusIn(failGen.status, [400, 404], "Invalid documentId should fail cleanly");

      // Confirm saved profile and project are 100% intact
      const after = await stu.client.getJson("/api/profile");
      assertEqual(after.status, 200);
      assertEqual(after.data.profile.headline, "Saved Headline Must Survive");
      assertEqual(after.data.profile.bio, "Saved Bio Must Survive");
      assertIncludes(after.data.profile.skills, "CRISPR");
      assert(
        after.data.profile.projects.some((p) => p.title === "Saved Project Must Survive"),
        "Existing project must survive failed AI generation",
      );
    },
  },
  {
    id: "PAIR-T3-05",
    tier: 3,
    featureIds: ["F-P0-05", "F-P0-06", "F-P0-07", "F-P0-10"],
    name: "Independent Project x AI Draft Generation x Manual Edit x Publish",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "pair05", fullName: "Ananya Rao" });
      await stu.client.postJson("/api/projects", {
        title: "Solar Tracker Array",
        description: "Dual-axis solar photovoltaic tracker.",
        category: "Engineering",
        technologies: ["Arduino", "C++"],
      });
      const up = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-academic.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });
      assertEqual(up.status, 201);

      const gen = await stu.client.postJson("/api/ai/generate-profile", {
        documentId: up.data.document.id,
      });
      assertEqual(gen.status, 200);
      const draft = gen.data.draft;

      // Student edits generated draft and saves
      const patch = await stu.client.patchJson("/api/profile", {
        headline: `${draft.headline || "Student Researcher"} — Reviewed`,
        bio: `${draft.bio || "Researching water and solar systems."} Verified by student.`,
        skills: [...new Set([...(draft.skills || []), "Solar Engineering"])],
      });
      assertEqual(patch.status, 200);

      await stu.client.postJson("/api/profile/consent", { consentGiven: true });
      const pub = await stu.client.postJson("/api/profile/publish", { isPublic: true });
      assertEqual(pub.status, 200);

      const anon = createHttpClient(ctx.baseUrl);
      const html = await anon.getHtml(`/students/${pub.data.profile.slug}`);
      assertEqual(html.status, 200);
      assertIncludes(html.text, "Verified by student.");
      assertIncludes(html.text, "Solar Tracker Array");
      assertIncludes(html.text, "Solar Engineering");
    },
  },
  {
    id: "PAIR-T3-06",
    tier: 3,
    featureIds: ["F-P0-04", "F-P0-06"],
    name: "Resume Replacement x AI Re-Generation uses new resume content",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "pair06" });
      const up1 = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-1.pdf",
        buffer: loadFixtureBuffer("resume-academic.pdf"),
      });
      assertEqual(up1.status, 201);
      const gen1 = await stu.client.postJson("/api/ai/generate-profile", {
        documentId: up1.data.document.id,
      });
      assertEqual(gen1.status, 200);

      // Replace with minimal Rust/CUDA resume
      const up2 = await stu.client.uploadFile("/api/documents/resume", {
        filename: "resume-2.pdf",
        buffer: loadFixtureBuffer("resume-minimal-noschool.pdf"),
      });
      assertEqual(up2.status, 201);
      const gen2 = await stu.client.postJson("/api/ai/generate-profile", {
        documentId: up2.data.document.id,
      });
      assertEqual(gen2.status, 200);
      const serialized2 = JSON.stringify(gen2.data.draft).toLowerCase();
      assert(
        serialized2.includes("rust") || serialized2.includes("cuda") || serialized2.includes("raytracer"),
        "Second AI generation must reflect replacement resume content",
      );
      assertNotIncludes(serialized2, "hydrology", "Second AI generation must not mix stale first resume text");
    },
  },
  {
    id: "PAIR-T3-07",
    tier: 3,
    featureIds: ["F-P0-07", "F-P0-10", "F-P0-12"],
    name: "Slug/Name Update x Public URL, Sitemap & llms.txt Consistency",
    async run(ctx) {
      const stu = await signupAndPublishStudent(ctx, {
        fullName: `InitialName ${ctx.runId}`,
      });
      const initialSlug = stu.profile.slug;

      const updated = await stu.client.patchJson("/api/profile", {
        fullName: `RenamedStudent ${ctx.runId}`,
      });
      assertEqual(updated.status, 200);
      const activeSlug = updated.data.profile.slug;

      const anon = createHttpClient(ctx.baseUrl);
      const activePage = await anon.getHtml(`/students/${activeSlug}`);
      assertEqual(activePage.status, 200);
      assertIncludes(activePage.text, `RenamedStudent ${ctx.runId}`);

      const sm = await anon.getText("/sitemap.xml");
      const urls = extractSitemapUrls(sm.text);
      assert(urls.some((u) => u.endsWith(`/students/${activeSlug}`)), "Active slug missing from sitemap.xml");
      if (activeSlug !== initialSlug) {
        assert(!urls.some((u) => u.endsWith(`/students/${initialSlug}`)), "Stale slug remained in sitemap.xml");
      }

      const llms = await anon.getText("/llms.txt");
      assertIncludes(llms.text, `/students/${activeSlug}`);
    },
  },
  {
    id: "PAIR-T3-08",
    tier: 3,
    featureIds: ["F-P0-11", "F-P0-08", "F-P0-10", "F-P1-04"],
    name: "Admin Researcher Toggle x Public Directory Ordering & Profile Badge",
    async run(ctx) {
      const admin = await loginAdminOrSkip(ctx);
      const stu = await signupAndPublishStudent(ctx, { fullName: `AdminCycle ${ctx.runId}` });
      const anon = createHttpClient(ctx.baseUrl);

      // Promote
      const promo = await admin.client.postJson("/api/admin/researchers", {
        profileId: stu.profile.id,
        isResearcher: true,
      });
      assertEqual(promo.status, 200);

      const feat = await anon.getJson("/api/directory?featured=true&limit=50");
      assert(feat.data.items.some((i) => i.slug === stu.profile.slug), "Promoted student missing from featured=true");
      const pHtml1 = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertIncludes(pHtml1.text, "Buildemics Researcher");

      // Demote
      const demote = await admin.client.postJson("/api/admin/researchers", {
        profileId: stu.profile.id,
        isResearcher: false,
      });
      assertEqual(demote.status, 200);

      const feat2 = await anon.getJson("/api/directory?featured=true&limit=50");
      assert(!feat2.data.items.some((i) => i.slug === stu.profile.slug), "Demoted student still in featured=true");
      const pHtml2 = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertNotIncludes(stripHtmlTags(pHtml2.text), "Buildemics Researcher");
    },
  },
  {
    id: "PAIR-T3-09",
    tier: 3,
    featureIds: ["F-P0-01", "F-P0-02", "F-P0-03", "F-P0-05"],
    name: "Logout + Protected Route Enforcement + Re-login Session Preservation",
    async run(ctx) {
      const stu = await signupStudent(ctx, { prefix: "relogin" });
      await stu.client.postJson("/api/profile/consent", { consentGiven: true });
      await stu.client.patchJson("/api/profile", { headline: "Saved Before Logout" });
      await stu.client.postJson("/api/projects", {
        title: "Persisted Project",
        description: "Survives logout/login.",
        category: "CS",
        technologies: ["Node.js"],
      });

      const out = await stu.client.postJson("/api/auth/logout", {});
      assertEqual(out.status, 200);
      const blocked = await stu.client.getJson("/api/profile");
      assertEqual(blocked.status, 401, "Protected /api/profile must block after logout");

      // Re-login in a fresh client
      const fresh = createHttpClient(ctx.baseUrl);
      const inRes = await fresh.postJson("/api/auth/login", {
        email: stu.email,
        password: stu.password,
      });
      assertEqual(inRes.status, 200);

      const restored = await fresh.getJson("/api/profile");
      assertEqual(restored.status, 200);
      assertEqual(restored.data.profile.consentGiven, true);
      assertEqual(restored.data.profile.headline, "Saved Before Logout");
      assert(restored.data.profile.projects.some((p) => p.title === "Persisted Project"));
    },
  },
  {
    id: "PAIR-T3-10",
    tier: 3,
    featureIds: ["F-P0-07", "F-P0-08", "F-P0-10", "F-P0-12"],
    name: "XSS/Injection Bio + JSON-LD + SSR HTML Escaping + Directory Card Safety",
    async run(ctx) {
      const payloadName = `SafeEsc ${ctx.runId}`;
      const xssBio = `Studying ML & "Compilers" <script>window.__pairXss=1</script><img src=x onerror="window.__pairXss=2">`;
      const stu = await signupAndPublishStudent(ctx, {
        fullName: payloadName,
        headline: `<svg onload="window.__pairXss=3">AI Researcher`,
        bio: xssBio,
      });

      const anon = createHttpClient(ctx.baseUrl);
      const ssrProfile = await anon.getHtml(`/students/${stu.profile.slug}`);
      assertEqual(ssrProfile.status, 200);
      assertNotIncludes(ssrProfile.text, "<script>window.__pairXss=1</script>");
      const ld = extractJsonLd(ssrProfile.text);
      assert(ld.length >= 1, "JSON-LD must remain valid even with quotes/tags in bio");

      const browser = await launchBrowser();
      try {
        await browser.goto(`${ctx.baseUrl}/directory?q=${encodeURIComponent(payloadName)}`, { waitMs: 500 });
        await browser.goto(`${ctx.baseUrl}/students/${stu.profile.slug}`, { waitMs: 500 });
        const xssTriggered = await browser.evaluate(() => Boolean(window.__pairXss));
        assertEqual(xssTriggered, false, "XSS executed across directory or profile page!");
        const tel = browser.getTelemetry();
        assertEqual(tel.pageErrors.length, 0);
        assertEqual(tel.dialogs.length, 0);
      } finally {
        await browser.close();
      }
    },
  },
];
