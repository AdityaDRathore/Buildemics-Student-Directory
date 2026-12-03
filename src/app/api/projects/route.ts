import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toPublicProjectDTO } from "@/lib/privacy";
import { ProjectCreateSchema } from "@/lib/validations";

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
      select: { id: true },
    });

    if (!profile) {
      return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    }

    const projects = await prisma.project.findMany({
      where: { profileId: profile.id },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(
      { projects: projects.map(toPublicProjectDTO) },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to load projects." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireSessionUser();

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 },
      );
    }

    const parsed = ProjectCreateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const profile = await prisma.profile.findUnique({
      where: { userId: session.userId },
      select: { id: true, slug: true, isPublic: true },
    });

    if (!profile) {
      return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    }

    const { title, description, projectUrl, category, technologies } = parsed.data;

    const project = await prisma.project.create({
      data: {
        profileId: profile.id,
        title,
        description,
        projectUrl,
        category,
        technologies,
      },
    });

    if (profile.isPublic) {
      safeRevalidate([
        "/directory",
        `/students/${profile.slug}`,
        "/llms.txt",
      ]);
    }

    return NextResponse.json(
      { project: toPublicProjectDTO(project) },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to create project." },
      { status: 500 },
    );
  }
}
