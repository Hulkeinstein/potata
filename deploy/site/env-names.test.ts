import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

function findEnvNames(source: string) {
  return Array.from(source.matchAll(/\b(?:process\.)?env\.([A-Z][A-Z0-9_]*)\b/g), (match) => match[1]);
}

const files = ["auth.ts", "middleware.ts", "next.config.ts", "prisma.config.ts"];
for (const dir of ["app", "lib", "components"]) {
  for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    if (/\.(test|spec)\.|(^|[\\/])__tests__[\\/]/.test(file)) continue;
    files.push(join(dir, file));
  }
}

const names = new Set(files.flatMap((file) => findEnvNames(readFileSync(file, "utf8"))));
// 인증 라이브러리가 직접 읽는 이름은 앱 코드에 나타나지 않는다.
names.add("NEXTAUTH_URL");
names.add("AUTH_TRUST_HOST");
names.delete("NODE_ENV");

it("process.env와 env로 읽는 이름을 모두 찾는다", () => {
  expect(findEnvNames("process.env.A_NAME || env.B_NAME")).toEqual(["A_NAME", "B_NAME"]);
});

it("공개 전 프로필 설정을 허용할 이메일도 코드에서 찾는다", () => {
  expect(names.has("PRELAUNCH_ONBOARDING_EMAIL")).toBe(true);
});

it("설정 표와 코드의 이름이 빠짐없이 일치한다", () => {
  const readme = readFileSync("deploy/site/README.md", "utf8");
  const table = readme.split(/\r?\n\r?\n/).find((block) => block.startsWith("| 설정 이름 |"));
  expect(table).toBeDefined();
  const rows = table!.split(/\r?\n/).slice(2);
  const documented = rows.map((row) => {
    const cells = row.split("|").slice(1, -1).map((cell) => cell.trim());
    expect(cells, row).toEqual([
      expect.stringMatching(/^`[A-Z][A-Z0-9_]*`$/),
      expect.stringMatching(/^(build 때|켤 때|둘 다)$/),
      expect.stringMatching(/.+/),
      expect.stringMatching(/.+/),
    ]);
    return cells[0].slice(1, -1);
  });
  expect(documented.sort()).toEqual([...names].sort());
});
