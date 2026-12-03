import { prisma } from "@/lib/prisma";
import { toPublicProfileDTO } from "@/lib/privacy";
import type {
  DirectoryFacets,
  DirectoryQueryParams,
  DirectoryResponse,
  DirectorySortOption,
  PublicProfileDTO,
} from "@/types/profile";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 12;
const MAX_PAGE = 1000;
const MAX_LIMIT = 50;

type RawQueryInput =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function readRawParam(input: RawQueryInput, key: string): string | undefined {
  if (input instanceof URLSearchParams) {
    const val = input.get(key);
    return val === null ? undefined : val;
  }
  const val = input[key];
  if (Array.isArray(val)) {
    return val[0];
  }
  return val;
}

function cleanOptionalText(
  raw: string | undefined,
  maxLen: number,
): string | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseOptionalBoolean(raw: string | undefined): boolean | undefined {
  if (!raw) {
    return undefined;
  }
  const lowered = raw.trim().toLowerCase();
  if (lowered === "true" || lowered === "1") {
    return true;
  }
  if (lowered === "false" || lowered === "0") {
    return false;
  }
  return undefined;
}

function parseSortOption(raw: string | undefined): DirectorySortOption {
  const lowered = raw?.trim().toLowerCase();
  if (lowered === "recent" || lowered === "name" || lowered === "featured") {
    return lowered;
  }
  return "featured";
}

function parseBoundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!raw) {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < min) {
    return fallback;
  }
  return Math.min(max, parsed);
}

export function parseDirectoryQueryParams(
  input: RawQueryInput,
): DirectoryQueryParams {
  return {
    q: cleanOptionalText(readRawParam(input, "q"), 200),
    skill: cleanOptionalText(readRawParam(input, "skill"), 100),
    subject: cleanOptionalText(readRawParam(input, "subject"), 100),
    grade: cleanOptionalText(readRawParam(input, "grade"), 60),
    featured: parseOptionalBoolean(readRawParam(input, "featured")),
    sort: parseSortOption(readRawParam(input, "sort")),
    page: parseBoundedInt(readRawParam(input, "page"), DEFAULT_PAGE, 1, MAX_PAGE),
    limit: parseBoundedInt(
      readRawParam(input, "limit"),
      DEFAULT_LIMIT,
      1,
      MAX_LIMIT,
    ),
  };
}

function collectFacets(profiles: PublicProfileDTO[]): DirectoryFacets {
  const skillMap = new Map<string, string>();
  const subjectMap = new Map<string, string>();
  const gradeMap = new Map<string, string>();

  for (const profile of profiles) {
    for (const skill of profile.skills) {
      const trimmed = skill.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!skillMap.has(key)) {
        skillMap.set(key, trimmed);
      }
    }
    for (const subject of profile.subjects) {
      const trimmed = subject.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!subjectMap.has(key)) {
        subjectMap.set(key, trimmed);
      }
    }
    if (profile.grade) {
      const trimmed = profile.grade.trim();
      if (trimmed) {
        const key = trimmed.toLowerCase();
        if (!gradeMap.has(key)) {
          gradeMap.set(key, trimmed);
        }
      }
    }
  }

  const sortAlpha = (a: string, b: string) =>
    a.localeCompare(b, undefined, { sensitivity: "base" });

  return {
    skills: Array.from(skillMap.values()).sort(sortAlpha),
    subjects: Array.from(subjectMap.values()).sort(sortAlpha),
    grades: Array.from(gradeMap.values()).sort(sortAlpha),
  };
}

function matchesSearchQuery(profile: PublicProfileDTO, needle: string): boolean {
  const haystack: string[] = [
    profile.fullName,
    profile.headline,
    profile.bio,
    profile.schoolName ?? "",
    ...profile.skills,
    ...profile.subjects,
    ...profile.researchInterests,
  ];

  for (const project of profile.projects) {
    haystack.push(project.title, project.description, project.category, ...project.technologies);
  }

  return haystack.some((field) => field.toLowerCase().includes(needle));
}

function compareProfiles(
  a: PublicProfileDTO,
  b: PublicProfileDTO,
  sort: DirectorySortOption,
): number {
  if (a.isResearcher !== b.isResearcher) {
    return a.isResearcher ? -1 : 1;
  }

  if (sort === "name") {
    const nameCmp = a.fullName.localeCompare(b.fullName, undefined, {
      sensitivity: "base",
    });
    if (nameCmp !== 0) {
      return nameCmp;
    }
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  }

  const timeDiff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  if (timeDiff !== 0) {
    return timeDiff;
  }

  return a.fullName.localeCompare(b.fullName, undefined, {
    sensitivity: "base",
  });
}

export async function queryPublicDirectory(
  rawParams: DirectoryQueryParams = {},
): Promise<DirectoryResponse> {
  const sort: DirectorySortOption =
    rawParams.sort === "recent" || rawParams.sort === "name"
      ? rawParams.sort
      : "featured";
  const page =
    typeof rawParams.page === "number" &&
    Number.isFinite(rawParams.page) &&
    rawParams.page >= 1
      ? Math.min(MAX_PAGE, Math.floor(rawParams.page))
      : DEFAULT_PAGE;
  const limit =
    typeof rawParams.limit === "number" &&
    Number.isFinite(rawParams.limit) &&
    rawParams.limit >= 1
      ? Math.min(MAX_LIMIT, Math.floor(rawParams.limit))
      : DEFAULT_LIMIT;

  const rows = await prisma.profile.findMany({
    where: {
      isPublic: true,
      consentGiven: true,
    },
    include: {
      user: { select: { email: true } },
      projects: { orderBy: { createdAt: "desc" } },
    },
  });

  // Always mask through toPublicProfileDTO BEFORE facets, filtering, or search matching
  const publicProfiles = rows.map(toPublicProfileDTO);
  const facets = collectFacets(publicProfiles);

  const qNeedle = rawParams.q?.trim().toLowerCase();
  const skillNeedle = rawParams.skill?.trim().toLowerCase();
  const subjectNeedle = rawParams.subject?.trim().toLowerCase();
  const gradeNeedle = rawParams.grade?.trim().toLowerCase();

  const filtered = publicProfiles.filter((profile) => {
    if (
      typeof rawParams.featured === "boolean" &&
      profile.isResearcher !== rawParams.featured
    ) {
      return false;
    }

    if (gradeNeedle) {
      if (!profile.grade || profile.grade.trim().toLowerCase() !== gradeNeedle) {
        return false;
      }
    }

    if (skillNeedle) {
      const hasSkill =
        profile.skills.some((s) => s.trim().toLowerCase() === skillNeedle) ||
        profile.projects.some((p) =>
          p.technologies.some((t) => t.trim().toLowerCase() === skillNeedle),
        );
      if (!hasSkill) {
        return false;
      }
    }

    if (subjectNeedle) {
      const hasSubject =
        profile.subjects.some((s) => s.trim().toLowerCase() === subjectNeedle) ||
        profile.researchInterests.some(
          (r) => r.trim().toLowerCase() === subjectNeedle,
        ) ||
        profile.projects.some(
          (p) => p.category.trim().toLowerCase() === subjectNeedle,
        );
      if (!hasSubject) {
        return false;
      }
    }

    if (qNeedle && !matchesSearchQuery(profile, qNeedle)) {
      return false;
    }

    return true;
  });

  filtered.sort((a, b) => compareProfiles(a, b, sort));

  const total = filtered.length;
  const start = (page - 1) * limit;
  const items = filtered.slice(start, start + limit);

  return {
    items,
    total,
    page,
    limit,
    facets,
  };
}

export async function getPublishedProfileBySlug(
  slug: string,
): Promise<PublicProfileDTO | null> {
  const normalizedSlug = slug.trim().toLowerCase();
  if (!normalizedSlug) {
    return null;
  }

  const profile = await prisma.profile.findFirst({
    where: {
      slug: normalizedSlug,
      isPublic: true,
      consentGiven: true,
    },
    include: {
      user: { select: { email: true } },
      projects: { orderBy: { createdAt: "desc" } },
    },
  });

  return profile ? toPublicProfileDTO(profile) : null;
}

export async function getAllPublishedProfilesForIndex(): Promise<PublicProfileDTO[]> {
  const rows = await prisma.profile.findMany({
    where: {
      isPublic: true,
      consentGiven: true,
    },
    include: {
      user: { select: { email: true } },
      projects: { orderBy: { createdAt: "desc" } },
    },
    orderBy: [{ isResearcher: "desc" }, { updatedAt: "desc" }, { fullName: "asc" }],
  });

  return rows.map(toPublicProfileDTO);
}

export async function getFeaturedResearchers(
  limit = 6,
): Promise<PublicProfileDTO[]> {
  const safeLimit =
    typeof limit === "number" && Number.isFinite(limit) && limit >= 1
      ? Math.min(MAX_LIMIT, Math.floor(limit))
      : 6;

  const rows = await prisma.profile.findMany({
    where: {
      isPublic: true,
      consentGiven: true,
      isResearcher: true,
    },
    include: {
      user: { select: { email: true } },
      projects: { orderBy: { createdAt: "desc" } },
    },
    orderBy: [{ updatedAt: "desc" }, { fullName: "asc" }],
    take: safeLimit,
  });

  return rows.map(toPublicProfileDTO);
}
