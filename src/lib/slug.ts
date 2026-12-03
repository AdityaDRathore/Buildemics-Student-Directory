import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { RESERVED_SLUGS, SlugSchema } from "@/lib/validations";

const MAX_BASE_SLUG_LENGTH = 64;

export function slugifyName(input: string): string {
  const normalized = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");

  let slug = normalized.slice(0, MAX_BASE_SLUG_LENGTH).replace(/-+$/g, "");

  if (slug.length === 0) {
    slug = "student";
  } else if (slug.length < 3) {
    slug = `${slug}-student`;
  }

  if (RESERVED_SLUGS.has(slug)) {
    slug = `${slug.slice(0, MAX_BASE_SLUG_LENGTH - 8)}-student`.replace(/^-+|-+$/g, "");
  }

  const parsed = SlugSchema.safeParse(slug);
  if (parsed.success) {
    return parsed.data;
  }

  return `student-${crypto.randomBytes(3).toString("hex")}`;
}

export async function generateUniqueSlug(
  nameOrHint: string,
  excludeProfileId?: string,
): Promise<string> {
  const base = slugifyName(nameOrHint);

  const existing = await prisma.profile.findMany({
    where: {
      slug: { startsWith: base },
      ...(excludeProfileId ? { id: { not: excludeProfileId } } : {}),
    },
    select: { slug: true },
  });

  const taken = new Set(existing.map((entry) => entry.slug));

  if (!taken.has(base) && !RESERVED_SLUGS.has(base)) {
    return base;
  }

  for (let suffix = 2; suffix <= 100; suffix += 1) {
    const candidate = `${base.slice(0, 72)}-${suffix}`;
    if (!taken.has(candidate) && SlugSchema.safeParse(candidate).success) {
      return candidate;
    }
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = `${base.slice(0, 64)}-${crypto.randomBytes(3).toString("hex")}`;
    if (!taken.has(candidate) && SlugSchema.safeParse(candidate).success) {
      return candidate;
    }
  }

  return `student-${crypto.randomBytes(6).toString("hex")}`;
}
