import type { Document, Prisma, Profile, Project } from "@prisma/client";
import { sanitizeOptionalHttpUrl } from "@/lib/validations";
import type {
  AdminProfileSummaryDTO,
  DocumentMetadataDTO,
  PrivateProfileDTO,
  PublicLinks,
  PublicProfileDTO,
  PublicProjectDTO,
  ResearchExperienceItem,
} from "@/types/profile";

export type ProfileWithPublicRelations = Profile & {
  user: { email: string };
  projects: Project[];
};

export type ProfileWithPrivateRelations = ProfileWithPublicRelations & {
  documents?: Document[];
};

export function normalizeResearchExperience(
  raw: Prisma.JsonValue,
): ResearchExperienceItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const normalized: ResearchExperienceItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    const organization =
      typeof record.organization === "string" ? record.organization.trim() : "";
    const description =
      typeof record.description === "string" ? record.description.trim() : "";
    const duration =
      typeof record.duration === "string" && record.duration.trim().length > 0
        ? record.duration.trim()
        : null;

    if (!title) {
      continue;
    }

    normalized.push({
      title,
      organization: organization || "Independent",
      description,
      duration,
    });
  }

  return normalized;
}

export function normalizePublicLinks(raw: Prisma.JsonValue): PublicLinks {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      github: null,
      linkedin: null,
      portfolio: null,
      website: null,
    };
  }

  const record = raw as Record<string, unknown>;
  return {
    github: sanitizeOptionalHttpUrl(record.github),
    linkedin: sanitizeOptionalHttpUrl(record.linkedin),
    portfolio: sanitizeOptionalHttpUrl(record.portfolio),
    website: sanitizeOptionalHttpUrl(record.website),
  };
}

export function toPublicProjectDTO(project: Project): PublicProjectDTO {
  return {
    id: project.id,
    title: project.title,
    description: project.description,
    projectUrl: sanitizeOptionalHttpUrl(project.projectUrl),
    category: project.category,
    technologies: [...project.technologies],
  };
}

export function toDocumentMetadataDTO(doc: Document): DocumentMetadataDTO {
  return {
    id: doc.id,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    documentType: doc.documentType,
    hasExtractedText: Boolean(doc.extractedText?.trim()),
    createdAt: doc.createdAt.toISOString(),
  };
}

export function calculateProfileCompleteness(
  profile: ProfileWithPrivateRelations,
): number {
  let score = 0;

  if (profile.fullName.trim().length > 0) score += 15;
  if (profile.headline.trim().length > 0) score += 15;
  if (profile.bio.trim().length > 0) score += 15;
  if (profile.skills.length > 0) score += 10;
  if (profile.subjects.length > 0 || profile.researchInterests.length > 0) score += 10;
  if (Boolean(profile.schoolName?.trim() || profile.grade?.trim())) score += 10;
  if (profile.projects.length > 0) score += 15;
  if ((profile.documents?.length ?? 0) > 0) score += 5;
  if (profile.consentGiven && profile.isPublic) score += 5;

  return Math.min(100, Math.max(0, score));
}

export function toPublicProfileDTO(
  profile: ProfileWithPublicRelations,
): PublicProfileDTO {
  return {
    id: profile.id,
    slug: profile.slug,
    fullName: profile.fullName,
    headline: profile.headline,
    bio: profile.bio,
    schoolName: profile.showSchool ? (profile.schoolName ?? null) : null,
    grade: profile.showGrade ? (profile.grade ?? null) : null,
    location: profile.showLocation ? (profile.location ?? null) : null,
    email: profile.showEmail ? profile.user.email : null,
    skills: [...profile.skills],
    subjects: [...profile.subjects],
    researchInterests: [...profile.researchInterests],
    researchExperience: normalizeResearchExperience(profile.researchExperience),
    projects: profile.projects.map(toPublicProjectDTO),
    publicLinks: normalizePublicLinks(profile.publicLinks),
    isResearcher: profile.isResearcher,
    isDemo: profile.isDemo,
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export function toPrivateProfileDTO(
  profile: ProfileWithPrivateRelations,
): PrivateProfileDTO {
  return {
    id: profile.id,
    userId: profile.userId,
    slug: profile.slug,
    fullName: profile.fullName,
    headline: profile.headline,
    bio: profile.bio,
    schoolName: profile.schoolName ?? null,
    grade: profile.grade ?? null,
    location: profile.location ?? null,
    email: profile.user.email,
    skills: [...profile.skills],
    subjects: [...profile.subjects],
    researchInterests: [...profile.researchInterests],
    researchExperience: normalizeResearchExperience(profile.researchExperience),
    projects: profile.projects.map(toPublicProjectDTO),
    publicLinks: normalizePublicLinks(profile.publicLinks),
    isResearcher: profile.isResearcher,
    isDemo: profile.isDemo,
    updatedAt: profile.updatedAt.toISOString(),
    consentGiven: profile.consentGiven,
    consentAt: profile.consentAt ? profile.consentAt.toISOString() : null,
    isPublic: profile.isPublic,
    showSchool: profile.showSchool,
    showGrade: profile.showGrade,
    showEmail: profile.showEmail,
    showLocation: profile.showLocation,
    documents: (profile.documents ?? []).map(toDocumentMetadataDTO),
    completeness: calculateProfileCompleteness(profile),
  };
}

export function toAdminProfileSummaryDTO(
  profile: Profile & { user: { email: string } },
): AdminProfileSummaryDTO {
  return {
    id: profile.id,
    userId: profile.userId,
    email: profile.user.email,
    slug: profile.slug,
    fullName: profile.fullName,
    schoolName: profile.schoolName ?? null,
    grade: profile.grade ?? null,
    isPublic: profile.isPublic,
    consentGiven: profile.consentGiven,
    isResearcher: profile.isResearcher,
    isDemo: profile.isDemo,
    updatedAt: profile.updatedAt.toISOString(),
  };
}
