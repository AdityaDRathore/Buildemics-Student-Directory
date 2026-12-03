import { NextRequest, NextResponse } from "next/server";
import { setSessionCookie, verifyPassword, type SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toPrivateProfileDTO } from "@/lib/privacy";
import { generateUniqueSlug } from "@/lib/slug";
import { LoginSchema } from "@/lib/validations";
import type { UserRole } from "@/types/profile";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 },
      );
    }

    const parsed = LoginSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const { email, password } = parsed.data;

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        profile: {
          include: {
            user: { select: { email: true } },
            projects: { orderBy: { createdAt: "desc" } },
            documents: { orderBy: { createdAt: "desc" } },
          },
        },
      },
    });

    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 },
      );
    }

    let profile = user.profile;
    if (!profile) {
      const fallbackName = user.email.split("@")[0] || "student";
      const slug = await generateUniqueSlug(fallbackName);
      profile = await prisma.profile.create({
        data: {
          userId: user.id,
          fullName: "",
          slug,
          headline: "",
          bio: "",
          consentGiven: false,
          consentAt: null,
          isPublic: false,
          isResearcher: false,
          isDemo: false,
          showSchool: true,
          showGrade: true,
          showEmail: false,
          showLocation: false,
        },
        include: {
          user: { select: { email: true } },
          projects: { orderBy: { createdAt: "desc" } },
          documents: { orderBy: { createdAt: "desc" } },
        },
      });
    }

    const role: UserRole = user.role === "ADMIN" ? "ADMIN" : "STUDENT";
    const sessionUser: SessionUser = {
      userId: user.id,
      email: user.email,
      role,
    };

    await setSessionCookie(sessionUser);

    return NextResponse.json(
      {
        user: sessionUser,
        profile: toPrivateProfileDTO(profile),
      },
      { status: 200 },
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to complete login." },
      { status: 500 },
    );
  }
}
