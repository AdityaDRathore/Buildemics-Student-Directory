import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const STORAGE_ROOT = path.resolve(process.cwd(), ".storage", "uploads");

function sanitizeSegment(raw: string, fallback: string, maxLen = 80): string {
  const cleaned = path
    .basename(raw)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, maxLen);

  if (!cleaned || cleaned === "." || cleaned === "..") {
    return fallback;
  }
  return cleaned;
}

export function resolveSafeStoragePath(storagePath: string): string {
  if (
    !storagePath ||
    typeof storagePath !== "string" ||
    storagePath.includes("\0") ||
    path.isAbsolute(storagePath)
  ) {
    throw new Error("Invalid storage path.");
  }

  const normalized = path.posix.normalize(storagePath.replace(/\\/g, "/"));
  if (
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.startsWith("/")
  ) {
    throw new Error("Invalid storage path traversal attempt.");
  }

  const resolved = path.resolve(STORAGE_ROOT, normalized);
  if (!resolved.startsWith(`${STORAGE_ROOT}${path.sep}`)) {
    throw new Error("Storage path escapes storage root.");
  }

  return resolved;
}

export function resolvePrivateFilePath(storagePath: string): string {
  return resolveSafeStoragePath(storagePath);
}

export async function savePrivateFile(
  userId: string,
  fileName: string,
  buffer: Buffer,
): Promise<{ storagePath: string }> {
  const safeUser = sanitizeSegment(userId, "user", 64);
  const safeFile = sanitizeSegment(fileName, "document.pdf", 100);
  const uniqueName = `${Date.now()}-${crypto.randomUUID()}-${safeFile}`;
  const storagePath = path.posix.join(safeUser, uniqueName);
  const fullPath = resolveSafeStoragePath(storagePath);

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);

  return { storagePath };
}

export async function readPrivateFile(storagePath: string): Promise<Buffer> {
  const fullPath = resolveSafeStoragePath(storagePath);
  return fs.readFile(fullPath);
}

export async function deletePrivateFile(storagePath: string): Promise<void> {
  const fullPath = resolveSafeStoragePath(storagePath);
  try {
    await fs.unlink(fullPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return;
    }
    throw error;
  }
}
