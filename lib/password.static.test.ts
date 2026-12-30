import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * passwordHash에는 bcrypt hash가 아닌 값도 들어갈 수 있다. 값이 있는지만 보고 "비밀번호가 있다"고
 * 판단하는 코드를 막고 lib/password.ts의 hasPassword()를 쓰게 한다.
 */
const ROOT = join(__dirname, "..");
const HELPER_FILE = join("lib", "password.ts");
const LOGICAL = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken]);
const EQUALITY = new Set([
  ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

function unwrap(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) || ts.isAsExpression(node) ? unwrap(node.expression) : node;
}
function isHash(node: ts.Expression): boolean {
  const value = unwrap(node);
  return (ts.isIdentifier(value) && value.text === "passwordHash") || (ts.isPropertyAccessExpression(value) && value.name.text === "passwordHash");
}
function isDirectCheck(node: ts.Node): boolean {
  if (ts.isConditionalExpression(node)) return isHash(node.condition);
  if (ts.isIfStatement(node) || ts.isWhileStatement(node)) return isHash(node.expression);
  if (ts.isPrefixUnaryExpression(node)) return node.operator === ts.SyntaxKind.ExclamationToken && isHash(node.operand);
  if (ts.isCallExpression(node)) return ts.isIdentifier(node.expression) && node.expression.text === "Boolean" && node.arguments.some(isHash);
  if (!ts.isBinaryExpression(node)) return false;
  if (LOGICAL.has(node.operatorToken.kind)) return isHash(node.left) || isHash(node.right);
  // 잠금 전후의 해시 값끼리 엄격히 비교하는 것은 비밀번호 유무 판단이 아니다.
  if ((node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
       node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) &&
      isHash(node.left) && isHash(node.right)) return false;
  return EQUALITY.has(node.operatorToken.kind) && (isHash(node.left) || isHash(node.right));
}

function findDirectChecks(fileName: string, text: string): string[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (isDirectCheck(node)) found.push(`${fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [path] : [];
  });
}

describe("비밀번호 유무 판단 정적 검사", () => {
  it.each([
    'const a = user.passwordHash !== "";', "const a = null !== user.passwordHash;", "const a = passwordHash === undefined;",
    'const a = user?.passwordHash ? "PASSWORD" : "GOOGLE";', "if (!user.passwordHash) return;", "if (user.passwordHash) run();",
    "const a = !!user.passwordHash;", "const a = Boolean(user.passwordHash);", "const a = user && user.passwordHash;",
    "const a = passwordHash || other;", "const a = user.passwordHash === null;", "const a = undefined != passwordHash;", "const a = (user.passwordHash!) ? 1 : 2;",
  ])("잡는다: %s", (code) => {
    expect(findDirectChecks("fixture.ts", code)).not.toEqual([]);
  });
  it.each([
    "const changed = member.passwordHash !== confirmed.passwordHash;", "const same = entry.passwordHash === pending.passwordHash;",
    'const a = passwordHash ?? "";', "const a = existing ? { passwordHash: null } : {};", "type A = { passwordHash?: string | null };",
    "run(user.passwordHash!);", "const a = hasPassword(user.passwordHash) ? 1 : 2;", "const a = { select: { passwordHash: true } };",
  ])("통과시킨다: %s", (code) => {
    expect(findDirectChecks("fixture.ts", code)).toEqual([]);
  });
  it("hasPassword() 밖에서 직접 판단하는 코드가 없다", () => {
    const files = [...["app", "lib", "components"].flatMap((dir) => sourceFiles(join(ROOT, dir))), join(ROOT, "auth.ts"), join(ROOT, "middleware.ts")];
    const found = files.map((path) => relative(ROOT, path)).filter((file) => file !== HELPER_FILE)
      .flatMap((file) => findDirectChecks(file.split(sep).join("/"), readFileSync(join(ROOT, file), "utf8")));
    expect(found).toEqual([]);
  });
});
