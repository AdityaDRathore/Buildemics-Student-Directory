import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toPrivateProfileDTO } from "@/lib/privacy";
import { PublishSchema } from "@/lib/validations";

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

    const parsed = PublishSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const existing = await prisma.profile.findUnique({
      where: { userId: session.userId },
      select: {
        id: true,
        slug: true,
        consentGiven: true,
        fullName: true,
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    }

    const { isPublic } = parsed.data;

    if (isPublic) {
      if (!existing.consentGiven) {
        return NextResponse.json(
          {
            error:
              "Explicit directory consent is required before publishing your profile.",
          },
          { status: 400 },
        );
      }
      if (!existing.fullName || existing.fullName.trim().length === 0) {
        return NextResponse.json(
          {
            error: "Full name is required before publishing your profile.",
          },
          { status: 400 },
        );
      }
    }

    const updated = await prisma.profile.update({
      where: { id: existing.id },
      data: { isPublic },
      include: {
        user: { select: { email: true } },
        projects: { orderBy: { createdAt: "desc" } },
        documents: { orderBy: { createdAt: "desc" } },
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
      { profile: toPrivateProfileDTO(updated) },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to update publish status." },
      { status: 500 },
    );
  }
}
