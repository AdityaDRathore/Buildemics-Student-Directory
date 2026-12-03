import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { deletePrivateFile } from "@/lib/storage";

export const runtime = "nodejs";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSessionUser();
    const { id } = await context.params;

    if (!id || id.trim().length === 0) {
      return NextResponse.json({ error: "Invalid document ID." }, { status: 400 });
    }

    const doc = await prisma.document.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        storagePath: true,
      },
    });

    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    if (doc.userId !== session.userId) {
      return NextResponse.json(
        { error: "You do not have permission to delete this document." },
        { status: 403 },
      );
    }

    await prisma.document.delete({
      where: { id: doc.id },
    });

    await deletePrivateFile(doc.storagePath);

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Unable to delete document." },
      { status: 500 },
    );
  }
}
