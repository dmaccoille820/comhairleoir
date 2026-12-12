import { existsSync } from "node:fs";
import { defineConfig, env } from "prisma/config";


// Prisma 7 skips automatic .env loading when prisma.config.ts is present.
// Load .env locally when present (Node 20.12+ / 22+ built-in) without failing in CI/prod.
if (existsSync(".env")) {
  process.loadEnvFile?.(".env");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
