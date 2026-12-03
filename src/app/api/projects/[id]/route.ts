import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toPublicProjectDTO } from "@/lib/privacy";
import { ProjectUpdateSchema } from "@/lib/validations";

export const runtime = "nodejs";

function safeRevalidate(paths: string[]) {
  for (const p of paths) {
    try {
      revalidatePath(p);
    } catch {
      // Ignore revalidation errors outside active Next cache context
    }
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSessionUser();
    const { id } = await context.params;

    if (!id || id.trim().length === 0) {
      return NextResponse.json({ error: "Invalid project ID." }, { status: 400 });
    }

    const existing = await prisma.project.findUnique({
      where: { id },
      include: {
        profile: {
          select: { id: true, userId: true, slug: true, isPublic: true },
        },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    if (existing.profile.userId !== session.userId) {
      return NextResponse.json(
        { error: "You do not have permission to modify this project." },
        { status: 403 },
      );
    }

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 },
      );
    }

    const parsed = ProjectUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const data = parsed.data;
    const updateData: Prisma.ProjectUpdateInput = {};
    if (data.title !== undefined) updateData.title = data.title;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.projectUrl !== undefined) updateData.projectUrl = data.projectUrl;
    if (data.category !== undefined) updateData.category = data.category;
    if (data.technologies !== undefined) {
      updateData.technologies = data.technologies;
    }

    const updated = await prisma.project.update({
      where: { id: existing.id },
      data: updateData,
    });

    if (existing.profile.isPublic) {
      safeRevalidate([
        "/directory",
        `/students/${existing.profile.slug}`,
        "/llms.txt",
      ]);
    }

    return NextResponse.json(
      { project: toPublicProjectDTO(updated) },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to update project." },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSessionUser();
    const { id } = await context.params;

    if (!id || id.trim().length === 0) {
      return NextResponse.json({ error: "Invalid project ID." }, { status: 400 });
    }

    const existing = await prisma.project.findUnique({
      where: { id },
      include: {
        profile: {
          select: { id: true, userId: true, slug: true, isPublic: true },
        },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    if (existing.profile.userId !== session.userId) {
      return NextResponse.json(
        { error: "You do not have permission to delete this project." },
        { status: 403 },
      );
    }

    await prisma.project.delete({
      where: { id: existing.id },
    });

    if (existing.profile.isPublic) {
      safeRevalidate([
        "/directory",
        `/students/${existing.profile.slug}`,
        "/llms.txt",
      ]);
    }

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to delete project." },
      { status: 500 },
    );
  }
}
