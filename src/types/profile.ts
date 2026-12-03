export type UserRole = "STUDENT" | "ADMIN";

export interface AuthUserDTO {
  userId: string;
  email: string;
  role: UserRole;
}

export interface ResearchExperienceItem {
  title: string;
  organization: string;
  description: string;
  duration?: string | null;
}

export interface PublicLinks {
  github?: string | null;
  linkedin?: string | null;
  portfolio?: string | null;
  website?: string | null;
}

export interface PublicProjectDTO {
  id: string;
  title: string;
  description: string;
  projectUrl: string | null;
  category: string;
  technologies: string[];
}

export interface PublicProfileDTO {
  id: string;
  slug: string;
  fullName: string;
  headline: string;
  bio: string;
  schoolName: string | null;
  grade: string | null;
  location: string | null;
  email: string | null;
  skills: string[];
  subjects: string[];
  researchInterests: string[];
  researchExperience: ResearchExperienceItem[];
  projects: PublicProjectDTO[];
  publicLinks: PublicLinks;
  isResearcher: boolean;
  isDemo: boolean;
  updatedAt: string;
}

export interface DocumentMetadataDTO {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  documentType: string;
  hasExtractedText: boolean;
  createdAt: string;
}

export interface PrivateProfileDTO extends PublicProfileDTO {
  userId: string;
  consentGiven: boolean;
  consentAt: string | null;
  isPublic: boolean;
  showSchool: boolean;
  showGrade: boolean;
  showEmail: boolean;
  showLocation: boolean;
  documents: DocumentMetadataDTO[];
  completeness: number;
}

export interface AiGeneratedProjectDraft {
  title: string;
  description: string;
  category: string;
  technologies: string[];
  url: string | null;
}

export interface AiGeneratedProfileDraft {
  fullName: string | null;
  headline: string | null;
  bio: string | null;
  school: string | null;
  grade: string | null;
  skills: string[];
  subjects: string[];
  researchInterests: string[];
  projects: AiGeneratedProjectDraft[];
  researchExperience: ResearchExperienceItem[];
  links: PublicLinks;
}

export interface AiGenerateResponse {
  draft: AiGeneratedProfileDraft;
  mode: "llm" | "deterministic";
  provider: string;
  warnings: string[];
}

export type DirectorySortOption = "featured" | "recent" | "name";

export interface DirectoryQueryParams {
  q?: string;
  skill?: string;
  subject?: string;
  grade?: string;
  featured?: boolean;
  sort?: DirectorySortOption;
  page?: number;
  limit?: number;
}

export interface DirectoryFacets {
  skills: string[];
  subjects: string[];
  grades: string[];
}

export interface DirectoryResponse {
  items: PublicProfileDTO[];
  total: number;
  page: number;
  limit: number;
  facets: DirectoryFacets;
}

export interface AdminProfileSummaryDTO {
  id: string;
  userId: string;
  email: string;
  slug: string;
  fullName: string;
  schoolName: string | null;
  grade: string | null;
  isPublic: boolean;
  consentGiven: boolean;
  isResearcher: boolean;
  isDemo: boolean;
  updatedAt: string;
}

export interface ApiErrorResponse {
  error: string;
  details?: unknown;
}

export interface HealthResponse {
  ok: boolean;
  db: "connected" | "error";
}
