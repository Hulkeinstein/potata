import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * DB 연결 관리 정적 검사 — transaction callback 안에서는 넘겨받은 transaction client만 쓴다.
 * 바깥 client를 쓰면 같은 요청이 연결을 하나 더 요구하고, 그 질의는 transaction에 묶이지 않는다.
 * 문자열이 아니라 AST를 본다: callback 본문의 바깥 client 식별자와 assertOrderAllowed의 인자 수.
 * NOTE: callback이 부르는 다른 함수의 본문까지는 따라가지 않는다. db 인자에 기본값을 두는 함수는 여기에 이름을 더한다.
 */
const ROOT = join(__dirname, "..");
const SCAN_DIRS = ["app", "lib"];
const CLIENT_MODULE = "@/lib/prisma";
const DEFAULT_CLIENT_NAME = "prisma";
// 마지막 db 인자를 빠뜨리면 바깥 client로 조회하는 함수와, db까지 채운 인자 수.
const DB_ARGUMENT_COUNTS: ReadonlyMap<string, number> = new Map([["assertOrderAllowed", 3]]);
// operation을 인자로 받아 transaction을 여는 함수가 있어야 하는 파일.
const WRAPPER_FILES = ["lib/order-service.ts", "lib/payment-service.ts"];

type Violation = { readonly file: string; readonly line: number; readonly text: string };
type ScanResult = {
  readonly violations: Violation[];
  readonly directCallbacks: number;
  readonly wrapperNames: string[];
  readonly wrapperCallbacks: number;
  readonly memberCallbacks: number;
};
type FunctionLike = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;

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

function isFunctionLike(node: ts.Node): node is FunctionLike {
  return ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node);
}

function isCallback(node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

function isTransactionCall(node: ts.Node): node is ts.CallExpression {
  return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "$transaction";
}

function enclosingFunction(node: ts.Node): FunctionLike | undefined {
  for (let current = node.parent; current; current = current.parent) {
    if (isFunctionLike(current)) return current;
  }
  return undefined;
}

function functionName(fn: FunctionLike): string | undefined {
  if ((ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) && fn.name && ts.isIdentifier(fn.name)) return fn.name.text;
  if (ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name)) return fn.parent.name.text;
  return undefined;
}

function parameterNames(fn: FunctionLike): Set<string> {
  return new Set(fn.parameters.flatMap((parameter) => (ts.isIdentifier(parameter.name) ? [parameter.name.text] : [])));
}

// import { prisma as db } 처럼 이름을 바꿔 들여와도 같은 client로 본다.
function clientNames(source: ts.SourceFile): Set<string> {
  const names = new Set([DEFAULT_CLIENT_NAME]);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== CLIENT_MODULE) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) bindings.elements.forEach((element) => names.add(element.name.text));
    if (bindings && ts.isNamespaceImport(bindings)) names.add(bindings.name.text);
  }
  return names;
}

// 값으로 읽는 자리만 센다 — tx.prisma 같은 속성 이름이나 { prisma: tx }의 key는 사용이 아니다.
function isValueReference(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false;
  if (ts.isParameter(parent) && parent.name === node) return false;
  return true;
}

export function scanTransactions(fileName: string, text: string): ScanResult {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const outerClients = clientNames(source);
  const violations: Violation[] = [];
  const report = (node: ts.Node, reason: string) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    violations.push({ file: fileName, line: line + 1, text: `${reason}: ${node.getText().slice(0, 100)}` });
  };

  const checkCallback = (callback: ts.ArrowFunction | ts.FunctionExpression) => {
    // callback이 받은 transaction client에 같은 이름을 붙였으면 바깥 client가 가려져 있다.
    const shadowed = parameterNames(callback);
    const visit = (node: ts.Node) => {
      if (ts.isIdentifier(node) && outerClients.has(node.text) && !shadowed.has(node.text) && isValueReference(node)) {
        report(node.parent, "transaction 안에서 바깥 client 사용");
      }
      if (ts.isCallExpression(node) && isMemberWrite(node.expression)) {
        report(node, "transaction 안에서 회원 저장을 다시 호출");
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const required = DB_ARGUMENT_COUNTS.get(node.expression.text);
        if (required !== undefined && node.arguments.length < required) report(node, "transaction 안에서 db 인자 없이 호출");
      }
      ts.forEachChild(node, visit);
    };
    visit(callback.body);
  };

  // 가져온 함수가 파일 안의 감싼 함수 검사를 대신하지 않도록 따로 센다.
  const memberWrites = new Set<string>();
  const memberNamespaces = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (!/(?:^|\/)member-write$/.test(statement.moduleSpecifier.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) memberNamespaces.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if ((element.propertyName ?? element.name).text === "writeAsMember") memberWrites.add(element.name.text);
      }
    }
  }
  const isMemberWrite = (expression: ts.Expression): boolean => {
    if (ts.isIdentifier(expression)) return memberWrites.has(expression.text);
    return ts.isPropertyAccessExpression(expression) && expression.name.text === "writeAsMember"
      && ts.isIdentifier(expression.expression) && memberNamespaces.has(expression.expression.text);
  };

  // 1) transaction을 직접 여는 곳: callback이면 본문 검사, 감싼 함수면 이름 수집.
  const wrapperNames = new Set<string>();
  let directCallbacks = 0;
  const collect = (node: ts.Node) => {
    if (isTransactionCall(node)) {
      const [first] = node.arguments;
      const owner = enclosingFunction(node);
      if (first && isCallback(first)) {
        directCallbacks += 1;
        checkCallback(first);
      } else if (first && ts.isIdentifier(first) && owner && parameterNames(owner).has(first.text)) {
        const name = functionName(owner);
        const exported = ts.canHaveModifiers(owner) && ts.getModifiers(owner)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
        // 다른 파일에서 부르면 그 호출부를 검사하지 못한다 — 감싼 함수는 파일 안에서만 쓴다.
        if (!name || exported) report(node, "이름이 없거나 export된 transaction 감싼 함수");
        else wrapperNames.add(name);
      } else if (!first || !ts.isArrayLiteralExpression(first)) {
        report(node, "검사할 수 없는 transaction 호출 형태");
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(source);

  // 2) 감싼 함수를 부르는 곳: 넘긴 callback 본문 검사.
  let wrapperCallbacks = 0;
  let memberCallbacks = 0;
  const visitWrapperCalls = (node: ts.Node) => {
    if (ts.isCallExpression(node) && isMemberWrite(node.expression)) {
      const operation = node.arguments[1];
      if (operation && isCallback(operation)) {
        memberCallbacks += 1;
        checkCallback(operation);
      } else report(node, "검사할 수 없는 transaction 호출 형태");
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && wrapperNames.has(node.expression.text)) {
      const callbacks = node.arguments.filter(isCallback);
      if (callbacks.length === 0) report(node, "검사할 수 없는 transaction 호출 형태");
      wrapperCallbacks += callbacks.length;
      callbacks.forEach(checkCallback);
    }
    ts.forEachChild(node, visitWrapperCalls);
  };
  visitWrapperCalls(source);

  return { violations, directCallbacks, wrapperNames: [...wrapperNames], wrapperCallbacks, memberCallbacks };
}

function scanRepository(): Map<string, ScanResult> {
  const results = new Map<string, ScanResult>();
  for (const path of SCAN_DIRS.flatMap((dir) => sourceFiles(join(ROOT, dir)))) {
    const file = relative(ROOT, path).split(sep).join("/");
    results.set(file, scanTransactions(file, readFileSync(path, "utf8")));
  }
  return results;
}

const IMPORT = 'import { prisma } from "@/lib/prisma";';

describe("transaction client 정적 검사", () => {
  it("callback 안의 바깥 client 사용을 잡는다", () => {
    const fixture = [
      IMPORT,
      "await prisma.$transaction(async (tx) => {",
      "  await tx.user.update({ where: { id }, data });",
      "  await prisma.user.findUnique({ where: { id } });",
      "  await helper(prisma);",
      "  return items.map((item) => prisma.item.count({ where: { id: item.id } }));",
      "});",
      "await prisma.$transaction(async function (tx) { await save({ db: prisma }); });",
    ].join("\n");
    expect(scanTransactions("fixture.ts", fixture).violations.map((violation) => violation.line)).toEqual([4, 5, 6, 8]);
  });

  it("이름을 바꿔 들여온 바깥 client도 잡는다", () => {
    const fixture = [
      'import { prisma as db } from "@/lib/prisma";',
      "await db.$transaction(async (tx) => { await db.user.count(); });",
    ].join("\n");
    expect(scanTransactions("fixture.ts", fixture).violations).toHaveLength(1);
  });

  it("db 인자 없는 assertOrderAllowed 호출을 transaction 안에서만 잡는다", () => {
    const fixture = [
      IMPORT,
      "await assertOrderAllowed(userId, input);",
      "await prisma.$transaction(async (tx) => {",
      "  await assertOrderAllowed(userId, input);",
      "  await assertOrderAllowed(userId, input, tx);",
      "});",
    ].join("\n");
    expect(scanTransactions("fixture.ts", fixture).violations.map((violation) => violation.line)).toEqual([4]);
  });

  it("operation을 받는 감싼 함수의 호출부 callback도 검사한다", () => {
    const fixture = [
      IMPORT,
      "async function transact<T>(level: string, operation: (tx: Tx) => Promise<T>): Promise<T> {",
      "  return prisma.$transaction(operation, { isolationLevel: level });",
      "}",
      "const serializable = async <T>(operation: (tx: Tx) => Promise<T>) => prisma.$transaction(operation);",
      "await transact('Serializable', async (tx) => { await tx.order.count(); });",
      "await transact('Serializable', async (tx) => { await prisma.order.count(); });",
      "await serializable(async (tx) => { await assertOrderAllowed(userId, input); });",
    ].join("\n");
    const result = scanTransactions("fixture.ts", fixture);
    expect(result.wrapperNames).toEqual(["transact", "serializable"]);
    expect(result.wrapperCallbacks).toBe(3);
    expect(result.violations.map((violation) => violation.line)).toEqual([7, 8]);
  });

  it("다른 파일에서 가져온 writeAsMember도 같은 기준으로 검사한다", () => {
    const fixture = [
      IMPORT,
      'import { writeAsMember, writeAsMember as save } from "@/lib/member-write";',
      'import * as members from "@/lib/member-write";',
      "await writeAsMember({ self }, async (tx) => tx.user.count());",
      "await writeAsMember({ self }, async (tx) => prisma.user.count());",
      "await save({ self }, async (tx) => assertOrderAllowed(self, input));",
      "await members.writeAsMember({ self }, async (tx) => prisma.order.count());",
      "await save({ self }, namedOperation);",
    ].join("\n");
    const result = scanTransactions("fixture.ts", fixture);
    expect(result.memberCallbacks).toBe(4);
    expect(result.wrapperNames).toEqual([]);
    expect(result.wrapperCallbacks).toBe(0);
    expect(result.violations.map((violation) => violation.line)).toEqual([5, 6, 7, 8]);
  });

  it("자기 차례를 기다리게 되는 중첩 회원 저장을 잡는다", () => {
    const fixture = [
      'import { writeAsMember as save } from "@/lib/member-write";',
      'import * as members from "./member-write";',
      "await save({ self }, async () => members.writeAsMember({ self }, async tx => tx.user.count()));",
      "await members.writeAsMember({ self }, async () => save({ self }, async tx => tx.user.count()));",
    ].join("\n");
    expect(scanTransactions("fixture.ts", fixture).violations.map(v => v.line)).toEqual([3, 4]);
  });

  it("검사할 수 없는 형태는 통과시키지 않는다", () => {
    const fixture = [
      IMPORT,
      "await prisma.$transaction(operation);",
      "export async function run<T>(operation: (tx: Tx) => Promise<T>) { return prisma.$transaction(operation); }",
      "async function local<T>(operation: (tx: Tx) => Promise<T>) { return prisma.$transaction(operation); }",
      "await local(namedOperation);",
    ].join("\n");
    expect(scanTransactions("fixture.ts", fixture).violations.map((violation) => violation.line)).toEqual([2, 3, 5]);
  });

  it("허용 형태는 통과시킨다", () => {
    const fixture = [
      IMPORT,
      "const [rows, total] = await prisma.$transaction([prisma.user.findMany(), prisma.user.count()]);",
      "await prisma.$transaction(async (tx) => {",
      "  await tx.user.count();",
      "  await recompute(tx, id);",
      "  return { prisma: tx, value: tx.prisma };",
      "});",
      "await prisma.$transaction(async (prisma) => { await prisma.user.count(); });",
      "await prisma.user.count();",
    ].join("\n");
    const result = scanTransactions("fixture.ts", fixture);
    expect(result.violations).toEqual([]);
    expect(result.directCallbacks).toBe(2);
  });

  it("app과 lib의 transaction callback에 위반이 없다", () => {
    const violations = [...scanRepository().values()].flatMap((result) => result.violations);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it("검사 대상이 실제로 잡힌다", () => {
    const results = scanRepository();
    const direct = [...results.values()].reduce((sum, result) => sum + result.directCallbacks, 0);
    expect(direct).toBeGreaterThan(0);
    // 감싼 함수의 정의나 호출 형태가 바뀌어 검사 대상이 사라지면 여기서 드러난다.
    for (const file of WRAPPER_FILES) {
      const result = results.get(file);
      expect(result?.wrapperNames.length, `${file} 감싼 함수 정의`).toBeGreaterThan(0);
      expect(result?.wrapperCallbacks, `${file} 감싼 함수 호출부`).toBeGreaterThan(0);
    }
  });
});
