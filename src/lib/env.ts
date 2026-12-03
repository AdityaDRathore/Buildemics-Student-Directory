import crypto from "node:crypto";

const globalForEnv = globalThis as unknown as {
  __buildemicsDevAuthSecret?: string;
};

function readNonEmptyEnv(name: string): string | null {
  const raw = process.env[name];
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function hasDatabaseUrl(): boolean {
  return readNonEmptyEnv("DATABASE_URL") !== null;
}

export function hasAuthSecret(): boolean {
  return readNonEmptyEnv("AUTH_SECRET") !== null;
}

export function hasGeminiKey(): boolean {
  return readNonEmptyEnv("GEMINI_API_KEY") !== null;
}

export function hasOpenAiKey(): boolean {
  return readNonEmptyEnv("OPENAI_API_KEY") !== null;
}

export function hasAnthropicKey(): boolean {
  return readNonEmptyEnv("ANTHROPIC_API_KEY") !== null;
}

export function hasNvidiaKey(): boolean {
  return readNonEmptyEnv("NVIDIA_API_KEY") !== null;
}

export function getEnvDiagnostics() {
  return {
    hasDatabaseUrl: hasDatabaseUrl(),
    hasAuthSecret: hasAuthSecret(),
    hasGeminiKey: hasGeminiKey(),
    hasOpenAiKey: hasOpenAiKey(),
    hasAnthropicKey: hasAnthropicKey(),
    hasNvidiaKey: hasNvidiaKey(),
    nodeEnv: process.env.NODE_ENV ?? "development",
  };
}

export function getAdminEmails(): string[] {
  const raw = readNonEmptyEnv("ADMIN_EMAILS");
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

export function getAppUrl(): string {
  const raw = readNonEmptyEnv("NEXT_PUBLIC_APP_URL") ?? "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export function getAuthSecret(): string {
  const configured = readNonEmptyEnv("AUTH_SECRET");
  if (configured) return configured;

  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET environment variable is required in production.");
  }

  if (!globalForEnv.__buildemicsDevAuthSecret) {
    globalForEnv.__buildemicsDevAuthSecret = crypto.randomBytes(32).toString("base64");
  }
  return globalForEnv.__buildemicsDevAuthSecret;
}

export function getGeminiApiKey(): string | null {
  return readNonEmptyEnv("GEMINI_API_KEY");
}

export function getOpenAiApiKey(): string | null {
  return readNonEmptyEnv("OPENAI_API_KEY");
}

export function getAnthropicApiKey(): string | null {
  return readNonEmptyEnv("ANTHROPIC_API_KEY");
}

export function getNvidiaApiKey(): string | null {
  return readNonEmptyEnv("NVIDIA_API_KEY");
}
