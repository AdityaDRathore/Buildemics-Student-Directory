import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  outputFileTracingRoot: rootDir,
  serverExternalPackages: ["pdf-parse", "bcryptjs"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
