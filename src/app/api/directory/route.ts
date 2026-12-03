import { NextRequest, NextResponse } from "next/server";
import {
  parseDirectoryQueryParams,
  queryPublicDirectory,
} from "@/lib/queries/public-profiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const params = parseDirectoryQueryParams(req.nextUrl.searchParams);
    const result = await queryPublicDirectory(params);
    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Unable to query public directory." },
      { status: 500 },
    );
  }
}
