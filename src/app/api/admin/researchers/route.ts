import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireAdminUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toAdminProfileSummaryDTO } from "@/lib/privacy";
import { AdminResearcherToggleSchema } from "@/lib/validations";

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
    await requireAdminUser();

    const profiles = await prisma.profile.findMany({
      include: {
        user: { select: { email: true } },
      },
      orderBy: [
        { isResearcher: "desc" },
        { isPublic: "desc" },
        { updatedAt: "desc" },
      ],
    });

    return NextResponse.json(
      {
        profiles: profiles.map(toAdminProfileSummaryDTO),
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to load researcher profiles." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdminUser();

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 },
      );
    }

    const parsed = AdminResearcherToggleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const { profileId, isResearcher } = parsed.data;

    const existing = await prisma.profile.findUnique({
      where: { id: profileId },
      select: { id: true, slug: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Profile not found." },
        { status: 404 },
      );
    }

    const updated = await prisma.profile.update({
      where: { id: existing.id },
      data: { isResearcher },
      include: {
        user: { select: { email: true } },
      },
    });

    safeRevalidate([
      "/",
      "/directory",
      `/students/${updated.slug}`,
      "/sitemap.xml",
      "/llms.txt",
    ]);

    return NextResponse.json(
      { profile: toAdminProfileSummaryDTO(updated) },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to update researcher status." },
      { status: 500 },
    );
  }
}
