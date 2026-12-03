import { z } from "zod";

export const RESERVED_SLUGS = new Set([
  "admin",
  "api",
  "dashboard",
  "directory",
  "login",
  "signup",
  "logout",
  "students",
  "sitemap",
  "sitemap.xml",
  "robots",
  "robots.txt",
  "llms",
  "llms.txt",
  "health",
  "me",
  "new",
  "edit",
  "profile",
  "settings",
]);

function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function sanitizeOptionalHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) return null;
  return isSafeHttpUrl(trimmed) ? trimmed : null;
}

export const OptionalHttpUrlSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (typeof val !== "string") return null;
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .refine(
    (val) => val === null || (val.length <= 500 && isSafeHttpUrl(val)),
    "URL must start with http:// or https:// and be at most 500 characters",
  );

function nullableTrimmedString(max: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val) => {
      if (typeof val !== "string") return null;
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .refine(
      (val) => val === null || val.length <= max,
      `Must be at most ${max} characters`,
    );
}

function dedupeStrings(items: string[], maxItems: number, maxLen: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim().slice(0, maxLen);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
    if (result.length >= maxItems) break;
  }
  return result;
}

function stringArrayField(maxItems: number, maxLen: number) {
  return z
    .array(z.string().trim().max(maxLen))
    .max(maxItems * 2)
    .transform((arr) => dedupeStrings(arr, maxItems, maxLen));
}

export const SlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Profile URL slug must be at least 3 characters")
  .max(80, "Profile URL slug must be at most 80 characters")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must contain only lowercase letters, numbers, and single hyphens",
  )
  .refine((slug) => !RESERVED_SLUGS.has(slug), "This profile URL slug is reserved");

export const SignupSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Valid email is required").max(255),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password must be at most 128 characters"),
    fullName: z
      .string()
      .trim()
      .min(1, "Full name is required")
      .max(120, "Full name must be at most 120 characters"),
  })
  .strict();

export const LoginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Valid email is required").max(255),
    password: z
      .string()
      .min(1, "Password is required")
      .max(128, "Password must be at most 128 characters"),
  })
  .strict();

export const ResearchExperienceItemSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    organization: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(2000),
    duration: nullableTrimmedString(100)
      .optional()
      .transform((v) => v ?? null),
  })
  .strict();

export const PublicLinksSchema = z
  .object({
    github: OptionalHttpUrlSchema.optional().transform((v) => v ?? null),
    linkedin: OptionalHttpUrlSchema.optional().transform((v) => v ?? null),
    portfolio: OptionalHttpUrlSchema.optional().transform((v) => v ?? null),
    website: OptionalHttpUrlSchema.optional().transform((v) => v ?? null),
  })
  .strict();

/**
 * Intentionally .strict() and intentionally omits privileged/server-managed fields:
 * isResearcher, userId, isDemo, consentGiven, consentAt, isPublic, id, role, createdAt, updatedAt.
 * Any submission containing those fields is rejected with a Zod validation error.
 */
export const ProfileUpdateSchema = z
  .object({
    fullName: z.string().trim().min(1).max(120).optional(),
    slug: SlugSchema.optional(),
    headline: z.string().trim().max(240).optional(),
    bio: z.string().trim().max(4000).optional(),
    schoolName: nullableTrimmedString(200).optional(),
    grade: nullableTrimmedString(60).optional(),
    location: nullableTrimmedString(160).optional(),
    skills: stringArrayField(40, 80).optional(),
    subjects: stringArrayField(30, 80).optional(),
    researchInterests: stringArrayField(30, 120).optional(),
    researchExperience: z.array(ResearchExperienceItemSchema).max(20).optional(),
    publicLinks: PublicLinksSchema.optional(),
    showSchool: z.boolean().optional(),
    showGrade: z.boolean().optional(),
    showEmail: z.boolean().optional(),
    showLocation: z.boolean().optional(),
  })
  .strict();

export const ConsentSchema = z
  .object({
    consentGiven: z.boolean(),
  })
  .strict();

export const PublishSchema = z
  .object({
    isPublic: z.boolean(),
  })
  .strict();

export const ProjectCreateSchema = z
  .object({
    title: z.string().trim().min(1, "Project title is required").max(160),
    description: z.string().trim().min(1, "Project description is required").max(3000),
    projectUrl: OptionalHttpUrlSchema.optional().transform((v) => v ?? null),
    category: z.string().trim().min(1).max(80).default("Research"),
    technologies: stringArrayField(25, 60).default([]),
  })
  .strict();

export const ProjectUpdateSchema = ProjectCreateSchema.partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, "At least one project field must be provided");

export const AiGenerateRequestSchema = z
  .object({
    documentId: z.string().trim().min(1).max(100).optional(),
    additionalContext: z.string().trim().max(5000).optional(),
  })
  .strict();

function resilientStringArray(maxItems: number, maxLen: number) {
  return z
    .union([z.array(z.unknown()), z.null(), z.undefined()])
    .transform((arr) => {
      if (!Array.isArray(arr)) return [];
      const strings = arr.filter((item): item is string => typeof item === "string");
      return dedupeStrings(strings, maxItems, maxLen);
    });
}

function resilientNullableText(maxLen: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val) => {
      if (typeof val !== "string") return null;
      const trimmed = val.trim().slice(0, maxLen);
      return trimmed.length > 0 ? trimmed : null;
    });
}

const ResilientUrlField = z
  .unknown()
  .transform((val) => sanitizeOptionalHttpUrl(val));

const ResilientAiProjectSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => (typeof v === "string" ? v.trim().slice(0, 3000) : "")),
  category: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== "string") return "Research";
      const trimmed = v.trim().slice(0, 80);
      return trimmed.length > 0 ? trimmed : "Research";
    }),
  technologies: resilientStringArray(25, 60),
  url: ResilientUrlField,
});

const ResilientResearchExperienceSchema = z.object({
  title: z.string().trim().min(1).max(160),
  organization: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== "string") return "Independent";
      const trimmed = v.trim().slice(0, 160);
      return trimmed.length > 0 ? trimmed : "Independent";
    }),
  description: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => (typeof v === "string" ? v.trim().slice(0, 2000) : "")),
  duration: resilientNullableText(100),
});

export const AiGeneratedProfileDraftSchema = z.object({
  fullName: resilientNullableText(120),
  headline: resilientNullableText(240),
  bio: resilientNullableText(4000),
  school: resilientNullableText(200),
  grade: resilientNullableText(60),
  skills: resilientStringArray(40, 80),
  subjects: resilientStringArray(30, 80),
  researchInterests: resilientStringArray(30, 120),
  projects: z
    .union([z.array(ResilientAiProjectSchema), z.null(), z.undefined()])
    .transform((arr) => (Array.isArray(arr) ? arr.slice(0, 20) : [])),
  researchExperience: z
    .union([z.array(ResilientResearchExperienceSchema), z.null(), z.undefined()])
    .transform((arr) => (Array.isArray(arr) ? arr.slice(0, 20) : [])),
  links: z
    .union([
      z.object({
        github: ResilientUrlField,
        linkedin: ResilientUrlField,
        portfolio: ResilientUrlField,
        website: ResilientUrlField,
      }),
      z.null(),
      z.undefined(),
    ])
    .transform((obj) => ({
      github: obj?.github ?? null,
      linkedin: obj?.linkedin ?? null,
      portfolio: obj?.portfolio ?? null,
      website: obj?.website ?? null,
    })),
});

export const DirectoryQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  skill: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  subject: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  grade: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  featured: z
    .union([z.boolean(), z.enum(["true", "false", "1", "0", ""])])
    .optional()
    .transform((v) => {
      if (v === true || v === "true" || v === "1") return true;
      if (v === false || v === "false" || v === "0") return false;
      return undefined;
    }),
  sort: z.enum(["featured", "recent", "name"]).optional().default("featured"),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(12),
});

export const AdminResearcherToggleSchema = z
  .object({
    profileId: z.string().trim().min(1).max(100),
    isResearcher: z.boolean(),
  })
  .strict();
