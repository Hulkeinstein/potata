import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * 서버 로그 재발 방지 검사 — 서버 쪽 console.error/warn에 error 객체나 그 멤버가 직접 들어가지 않게 한다.
 * 오류 기록은 lib/server-log.ts 헬퍼만 쓴다(오류 종류·코드만 남기는 2026-12-16 사용자 결정).
 * 문자열 존재가 아니라 호출 인자 AST를 본다: 인자는 상수 문자열·숫자, 또는 String(<값>.digest)만 허용한다.
 */
const ROOT = join(__dirname, "..");
const SCAN_DIRS = ["app", "lib"];
const ROOT_FILES = ["instrumentation.ts", "auth.ts", "middleware.ts"];
const HELPER_FILE = join("lib", "server-log.ts");
const LOG_METHODS = new Set(["error", "warn"]);
// 헬퍼는 error·extra를 스스로 거르지만 tag는 그대로 찍는다 — 첫 인자가 상수 문자열인지 여기서 강제한다.
const HELPER_FUNCTIONS = new Set(["logServerError", "logServerWarn", "logServerInfo"]);

function isConstantString(node: ts.Expression | undefined): boolean {
  return node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node));
}

// NOTE: 남은 위반을 고칠 때만 줄인다. 새 항목 추가 금지.
const ALLOWLIST: readonly string[] = [];

type Violation = { readonly file: string; readonly line: number; readonly text: string };

function isTestFile(path: string): boolean {
  return /\.test\.(ts|tsx)$/.test(path) || path.split(sep).includes("__tests__");
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !isTestFile(path) ? [path] : [];
  });
}

function isClientModule(source: ts.SourceFile): boolean {
  const first = source.statements[0];
  return Boolean(
    first &&
      ts.isExpressionStatement(first) &&
      ts.isStringLiteral(first.expression) &&
      first.expression.text === "use client",
  );
}

function isAllowedArgument(node: ts.Expression): boolean {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isNumericLiteral(node)) return true;
  // String(error.digest) — digest는 서버 로그 대조용 해시라 허용한다.
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "String" &&
    node.arguments.length === 1
  ) {
    const [arg] = node.arguments;
    return ts.isPropertyAccessExpression(arg) && arg.name.text === "digest";
  }
  return false;
}

export function findLogViolations(fileName: string, text: string): Violation[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  if (isClientModule(source)) return [];
  const violations: Violation[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "console" &&
      LOG_METHODS.has(node.expression.name.text) &&
      !node.arguments.every(isAllowedArgument)
    ) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      violations.push({ file: fileName, line: line + 1, text: node.getText().slice(0, 120) });
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      HELPER_FUNCTIONS.has(node.expression.text) &&
      !isConstantString(node.arguments[0])
    ) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      violations.push({ file: fileName, line: line + 1, text: node.getText().slice(0, 120) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return violations;
}

function scanRepository(): Violation[] {
  const files = [
    ...SCAN_DIRS.flatMap((dir) => sourceFiles(join(ROOT, dir))),
    ...ROOT_FILES.map((file) => join(ROOT, file)).filter((path) => {
      try {
        return statSync(path).isFile();
      } catch {
        return false;
      }
    }),
  ];
  return files
    .map((path) => relative(ROOT, path))
    .filter((file) => file !== HELPER_FILE)
    .flatMap((file) => findLogViolations(file, readFileSync(join(ROOT, file), "utf8")))
    .map((violation) => ({ ...violation, file: violation.file.split(sep).join("/") }));
}

describe("서버 로그 인자 정적 검사", () => {
  it("위반 예시를 실제로 잡는다", () => {
    const fixture = [
      'console.error("[x] failed", error);',
      'console.warn("[x]", error.message);',
      'console.error("[x]", String(error));',
      'console.error(`[x] ${error}`);',
      'console.error("[x]", { error });',
      'console.error(context, cleanupError);',
      'console.error("[x]", emailResult.error);',
      'logServerError(`[x] ${error}`, error);',
      "logServerWarn(tag, error);",
      'logServerInfo("[x] " + email, {});',
    ].join("\n");
    expect(findLogViolations("fixture.ts", fixture)).toHaveLength(10);
  });

  it("허용 형태는 통과시킨다", () => {
    const fixture = [
      'console.error("[x] failed");',
      "console.warn(`[rate-limit] 상수 문장`);",
      'console.error("[x] digest", String(error.digest));',
      'logServerError("[x] failed", error);',
      'console.info("[x]", value);',
    ].join("\n");
    expect(findLogViolations("fixture.ts", fixture)).toEqual([]);
  });

  it("use client 파일은 검사하지 않는다", () => {
    expect(findLogViolations("client.tsx", '"use client";\nconsole.error(error);')).toEqual([]);
  });

  it("서버 코드에 허용 목록 밖 위반이 없다", () => {
    const violations = scanRepository();
    const unexpected = violations.filter((violation) => !ALLOWLIST.includes(violation.file));
    expect(unexpected, JSON.stringify(unexpected, null, 2)).toEqual([]);
  });

  it("허용 목록에 이미 고쳐진 파일이 남아 있지 않다", () => {
    const files = new Set(scanRepository().map((violation) => violation.file));
    expect(ALLOWLIST.filter((file) => !files.has(file))).toEqual([]);
  });
});
