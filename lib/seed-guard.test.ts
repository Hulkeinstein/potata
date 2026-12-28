// @vitest-environment node
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const tsx = fileURLToPath(new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url));

/** 닿을 수 없는 주소만 넘긴다. 이 PC의 다른 환경값은 물려주지 않는다. */
function runSeed(catalogSource: string) {
  const { PATH, SystemRoot, TEMP, TMPDIR } = process.env;
  const address = "postgresql://none:none@127.0.0.1:1/none";
  const result = spawnSync(process.execPath, [tsx, "prisma/seed.ts"], {
    cwd: root,
    encoding: "utf8",
    timeout: 60_000,
    env: { PATH, SystemRoot, TEMP, TMPDIR, NODE_ENV: "test", DATABASE_URL: address, DIRECT_URL: address, CATALOG_SOURCE: catalogSource },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

describe("seed", () => {
  it("stops before touching the database when Medusa owns the catalog", () => {
    const { status, output } = runSeed("medusa");
    expect(status).toBe(1);
    expect(output).toContain("CATALOG_SOURCE");
    expect(output).not.toContain("시드 시작");
  }, 70_000);

  it("starts as before when the setting is empty", () => {
    const { status, output } = runSeed("");
    // 주소가 닿지 않으므로 시작한 뒤 연결 오류로 끝나는 것이 정상이다.
    expect(status).toBe(1);
    expect(output).toContain("시드 시작");
    expect(output).not.toContain("CATALOG_SOURCE");
  }, 70_000);
});
