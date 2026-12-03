import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { HealthResponse } from "@/types/profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const body: HealthResponse = { ok: true, db: "connected" };
    return NextResponse.json(body, { status: 200 });
  } catch {
    const body: HealthResponse = { ok: false, db: "error" };
    return NextResponse.json(body, { status: 503 });
  }
}
