import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  resolve: {
    // server-only는 Next 빌드가 해석한다 — 테스트에서는 빈 모듈로 대체(stub 파일의 주석 참고).
    alias: { "server-only": fileURLToPath(new URL("./test/stubs/server-only.ts", import.meta.url)) },
  },
  test: {
    // Reservation expiry is a database-wide sweep. Serialize CI files so the
    // shared disposable PostgreSQL fixtures cannot affect another suite.
    fileParallelism: !(process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true"),
    environment: "jsdom",
    setupFiles: [fileURLToPath(new URL("./test/setup.ts", import.meta.url))],
    globals: true,
    include: ["**/*.test.{ts,tsx}"],
    // next-auth는 확장자 없는 `next/server`를 import한다 — Vite가 해석하도록 묶어야 mock 없이 불러올 수 있다.
    server: { deps: { inline: [/next-auth/] } },
  },
});
