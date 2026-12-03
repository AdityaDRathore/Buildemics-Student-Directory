import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { hashPassword, setSessionCookie, type SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toPrivateProfileDTO } from "@/lib/privacy";
import { generateUniqueSlug } from "@/lib/slug";
import { SignupSchema } from "@/lib/validations";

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

    const parsed = SignupSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const { email, password, fullName } = parsed.data;

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingUser) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 },
      );
    }

    const [passwordHash, slug] = await Promise.all([
      hashPassword(password),
      generateUniqueSlug(fullName),
    ]);

    const createdUser = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role: "STUDENT",
        profile: {
          create: {
            fullName,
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
        },
      },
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

    if (!createdUser.profile) {
      return NextResponse.json(
        { error: "Failed to initialize student profile." },
        { status: 500 },
      );
    }

    const sessionUser: SessionUser = {
      userId: createdUser.id,
      email: createdUser.email,
      role: "STUDENT",
    };

    await setSessionCookie(sessionUser);

    return NextResponse.json(
      {
        user: sessionUser,
        profile: toPrivateProfileDTO(createdUser.profile),
      },
      { status: 201 },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 },
      );
    }

    return NextResponse.json(
      { error: "Unable to complete signup." },
      { status: 500 },
    );
  }
}
