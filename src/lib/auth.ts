import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getAdminEmails, getAppUrl, getAuthSecret } from "@/lib/env";
import type { AuthUserDTO, UserRole } from "@/types/profile";

export const SESSION_COOKIE_NAME = "buildemics_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type SessionUser = AuthUserDTO;

export class AuthError extends Error {
  readonly status: 401 | 403;

  constructor(message: string, status: 401 | 403 = 401) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

function getJwtSecretKey(): Uint8Array {
  return new TextEncoder().encode(getAuthSecret());
}

function shouldUseSecureCookie(): boolean {
  return process.env.NODE_ENV === "production" && getAppUrl().startsWith("https://");
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  if (!password || !passwordHash) {
    return false;
  }
  return bcrypt.compare(password, passwordHash);
}

export async function signSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    email: user.email,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getJwtSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  if (!token || typeof token !== "string") {
    return null;
  }
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey(), {
      algorithms: ["HS256"],
    });
    const userId = payload.sub;
    const email = payload.email;
    const rawRole = payload.role;

    if (
      typeof userId !== "string" ||
      userId.trim().length === 0 ||
      typeof email !== "string" ||
      email.trim().length === 0
    ) {
      return null;
    }

    const role: UserRole = rawRole === "ADMIN" ? "ADMIN" : "STUDENT";
    return {
      userId,
      email: email.toLowerCase(),
      role,
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const token = await signSessionToken(user);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: shouldUseSecureCookie(),
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: shouldUseSecureCookie(),
  });
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  return verifySessionToken(token);
}

export async function requireSessionUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new AuthError("Authentication required.", 401);
  }
  return user;
}

export function isAdminUser(user: SessionUser | null): boolean {
  if (!user) {
    return false;
  }
  if (user.role === "ADMIN") {
    return true;
  }
  return getAdminEmails().includes(user.email.toLowerCase());
}

export async function requireAdminUser(): Promise<SessionUser> {
  const user = await requireSessionUser();
  if (!isAdminUser(user)) {
    throw new AuthError("Admin access required.", 403);
  }
  return user;
}
