import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toDocumentMetadataDTO } from "@/lib/privacy";
import {
  deletePrivateFile,
  resolvePrivateFilePath,
  savePrivateFile,
} from "@/lib/storage";

export const runtime = "nodejs";

const MAX_RESUME_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_EXTRACTED_TEXT_CHARS = 200_000;
const execFileAsync = promisify(execFile);

type PdfParseFn = (
  dataBuffer: Buffer,
  options?: { max?: number },
) => Promise<{ text?: string; numpages?: number }>;

function sanitizeExtractedText(raw: string): string | null {
  const cleaned = raw
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_EXTRACTED_TEXT_CHARS);

  return cleaned.length > 0 ? cleaned : null;
}

async function extractWithPdfParse(buffer: Buffer): Promise<string> {
  const mod = (await import("pdf-parse")) as unknown as
    | PdfParseFn
    | { default?: PdfParseFn };
  const parsePdf = typeof mod === "function" ? mod : mod.default;
  if (typeof parsePdf !== "function") {
    throw new Error("pdf-parse module did not export a callable function.");
  }

  let timeoutId: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      parsePdf(buffer),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error("pdf-parse timed out.")),
          15_000,
        );
      }),
    ]);
    return typeof result?.text === "string" ? result.text : "";
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

async function extractWithPdftotext(filePath: string): Promise<string> {
  const { stdout } = await execFileAsync(
    "pdftotext",
    ["-enc", "UTF-8", "-nopgbrk", filePath, "-"],
    {
      timeout: 10_000,
      maxBuffer: 5 * 1024 * 1024,
    },
  );
  return typeof stdout === "string" ? stdout : "";
}

async function extractPdfTextSafely(
  buffer: Buffer,
  privateFilePath: string,
): Promise<string | null> {
  try {
    const raw = await extractWithPdfParse(buffer);
    const cleaned = sanitizeExtractedText(raw);
    if (cleaned) {
      return cleaned;
    }
  } catch {
    // Fall through to pdftotext fallback
  }

  try {
    const raw = await extractWithPdftotext(privateFilePath);
    return sanitizeExtractedText(raw);
  } catch {
    return null;
  }
}

function sanitizeDisplayFileName(rawName: string): string {
  const base = path.basename(rawName || "").replace(/\u0000/g, "").trim();
  if (!base) {
    return "resume.pdf";
  }
  return base.slice(0, 180);
}

export async function POST(req: NextRequest) {
  let savedStoragePath: string | null = null;

  try {
    const session = await requireSessionUser();

    const profile = await prisma.profile.findUnique({
      where: { userId: session.userId },
      select: { id: true },
    });

    if (!profile) {
      return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Invalid multipart form data." },
        { status: 400 },
      );
    }

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      return NextResponse.json(
        { error: "A PDF resume file is required under field 'file'." },
        { status: 400 },
      );
    }

    if (fileEntry.size <= 0) {
      return NextResponse.json(
        { error: "Uploaded file is empty." },
        { status: 400 },
      );
    }

    if (fileEntry.size > MAX_RESUME_BYTES) {
      return NextResponse.json(
        { error: "Resume file size must be 10 MB or less." },
        { status: 400 },
      );
    }

    const normalizedMime = fileEntry.type.toLowerCase().split(";")[0]?.trim() ?? "";
    if (normalizedMime !== "application/pdf") {
      return NextResponse.json(
        { error: "Only PDF resumes (application/pdf) are accepted." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    if (buffer.length <= 0 || buffer.length > MAX_RESUME_BYTES) {
      return NextResponse.json(
        { error: "Invalid PDF file size." },
        { status: 400 },
      );
    }

    const hasPdfMagicBytes =
      buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    if (!hasPdfMagicBytes) {
      return NextResponse.json(
        { error: "File content is not a valid PDF document (%PDF- header missing)." },
        { status: 400 },
      );
    }

    const displayFileName = sanitizeDisplayFileName(fileEntry.name);
    const saved = await savePrivateFile(session.userId, displayFileName, buffer);
    savedStoragePath = saved.storagePath;

    const resolvedDiskPath = resolvePrivateFilePath(savedStoragePath);
    const extractedText = await extractPdfTextSafely(buffer, resolvedDiskPath);

    const priorResumes = await prisma.document.findMany({
      where: {
        userId: session.userId,
        profileId: profile.id,
        documentType: "RESUME",
      },
      select: { id: true, storagePath: true },
    });

    const createdDocument = await prisma.$transaction(async (tx) => {
      if (priorResumes.length > 0) {
        await tx.document.deleteMany({
          where: {
            id: { in: priorResumes.map((doc) => doc.id) },
          },
        });
      }

      return tx.document.create({
        data: {
          userId: session.userId,
          profileId: profile.id,
          fileName: displayFileName,
          storagePath: savedStoragePath!,
          mimeType: "application/pdf",
          sizeBytes: buffer.length,
          documentType: "RESUME",
          extractedText,
        },
      });
    });

    // Clear savedStoragePath so error handler does not delete the committed file
    savedStoragePath = null;

    if (priorResumes.length > 0) {
      await Promise.allSettled(
        priorResumes.map((doc) => deletePrivateFile(doc.storagePath)),
      );
    }

    return NextResponse.json(
      { document: toDocumentMetadataDTO(createdDocument) },
      { status: 201 },
    );
  } catch (error) {
    if (savedStoragePath) {
      await deletePrivateFile(savedStoragePath).catch(() => {});
    }

    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json(
      { error: "Unable to process resume upload." },
      { status: 500 },
    );
  }
}
