import { NextResponse } from "next/server";
import { clearSessionCookie, getSessionUser, type SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toPrivateProfileDTO } from "@/lib/privacy";
import { generateUniqueSlug } from "@/lib/slug";
import type { UserRole } from "@/types/profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 },
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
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

    if (!user) {
      await clearSessionCookie();
      return NextResponse.json(
        { error: "Authentication required." },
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
    const authUser: SessionUser = {
      userId: user.id,
      email: user.email,
      role,
    };

    return NextResponse.json(
      {
        user: authUser,
        profile: toPrivateProfileDTO(profile),
      },
      { status: 200 },
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to load session." },
      { status: 500 },
    );
  }
}
