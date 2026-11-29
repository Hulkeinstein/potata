import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Match local app setup; CI/explicit shell variables always take precedence.
config({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  // CLI writes must use the explicitly configured direct connection, never the
  // application's pooler as an implicit fallback. Generate needs no live DB.
  datasource: { url: process.env.DIRECT_URL },
});
