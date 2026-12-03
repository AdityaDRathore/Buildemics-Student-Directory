import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toPrivateProfileDTO } from "@/lib/privacy";
import { ProfileUpdateSchema } from "@/lib/validations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeRevalidate(paths: string[]) {
  for (const p of paths) {
    try {
      revalidatePath(p);
    } catch {
      // Ignore revalidation errors outside active Next cache context
    }
  }
}

export async function GET() {
  try {
    const session = await requireSessionUser();

    const profile = await prisma.profile.findUnique({
      where: { userId: session.userId },
      include: {
        user: { select: { email: true } },
        projects: { orderBy: { createdAt: "desc" } },
        documents: { orderBy: { createdAt: "desc" } },
      },
    });

    if (!profile) {
      return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    }

    return NextResponse.json(
      { profile: toPrivateProfileDTO(profile) },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to load profile." },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await requireSessionUser();

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 },
      );
    }

    // Pass rawBody directly to strict schema so privileged/unknown fields are rejected with 400
    const parsed = ProfileUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const existing = await prisma.profile.findUnique({
      where: { userId: session.userId },
      select: { id: true, slug: true, isPublic: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    }

    const data = parsed.data;

    if (data.slug !== undefined && data.slug !== existing.slug) {
      const conflict = await prisma.profile.findFirst({
        where: {
          slug: data.slug,
          id: { not: existing.id },
        },
        select: { id: true },
      });
      if (conflict) {
        return NextResponse.json(
          { error: "This profile URL slug is already taken." },
          { status: 409 },
        );
      }
    }

    const updateData: Prisma.ProfileUpdateInput = {};
    if (data.fullName !== undefined) updateData.fullName = data.fullName;
    if (data.slug !== undefined) updateData.slug = data.slug;
    if (data.headline !== undefined) updateData.headline = data.headline;
    if (data.bio !== undefined) updateData.bio = data.bio;
    if (data.schoolName !== undefined) updateData.schoolName = data.schoolName;
    if (data.grade !== undefined) updateData.grade = data.grade;
    if (data.location !== undefined) updateData.location = data.location;
    if (data.skills !== undefined) updateData.skills = data.skills;
    if (data.subjects !== undefined) updateData.subjects = data.subjects;
    if (data.researchInterests !== undefined) {
      updateData.researchInterests = data.researchInterests;
    }
    if (data.researchExperience !== undefined) {
      updateData.researchExperience =
        data.researchExperience as unknown as Prisma.InputJsonValue;
    }
    if (data.publicLinks !== undefined) {
      updateData.publicLinks =
        data.publicLinks as unknown as Prisma.InputJsonValue;
    }
    if (data.showSchool !== undefined) updateData.showSchool = data.showSchool;
    if (data.showGrade !== undefined) updateData.showGrade = data.showGrade;
    if (data.showEmail !== undefined) updateData.showEmail = data.showEmail;
    if (data.showLocation !== undefined) updateData.showLocation = data.showLocation;

    const updated = await prisma.profile.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        user: { select: { email: true } },
        projects: { orderBy: { createdAt: "desc" } },
        documents: { orderBy: { createdAt: "desc" } },
      },
    });

    if (existing.isPublic || updated.isPublic) {
      const paths = [
        "/",
        "/directory",
        `/students/${updated.slug}`,
        "/sitemap.xml",
        "/llms.txt",
      ];
      if (existing.slug !== updated.slug) {
        paths.push(`/students/${existing.slug}`);
      }
      safeRevalidate(paths);
    }

    return NextResponse.json(
      { profile: toPrivateProfileDTO(updated) },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "This profile URL slug is already taken." },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { error: "Unable to update profile." },
      { status: 500 },
    );
  }
}
