import { readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const MODELS = new Set([
  "User", "UserSettings", "WishlistItem", "CartItem", "RecentTryOn", "OOTDPost", "OOTDComment",
  "OOTDLike", "Follow", "Notification", "Review", "Question", "Answer", "UserConsent", "Order",
  "PaymentAttempt", "UserCouponGrant", "PointLedgerEntry", "CouponIssuanceBatch", "AdminStepUpProof", "VerificationCode",
]);
const WRITES = new Set(["create", "createMany", "update", "updateMany", "upsert", "delete", "deleteMany"]);
const NESTED_WRITES = [...WRITES, "connectOrCreate", "connect", "disconnect", "set"];
const BOTH = new Set(["Follow", "OOTDComment", "OOTDLike", "Answer"]);
const RAW = /^\$(?:query|execute)Raw(?:Unsafe)?$/;

// 같은 함수 안의 다른 종류의 저장도 검사한다.
const EXCEPTIONS = new Map([
  ["app/api/auth/signup/route.ts:createApplicant:User.createMany", "중복을 건너뛰며 새 회원만 만든다."],
  ["app/api/auth/signup/route.ts:createApplicant:savePending.VerificationCode.create", "새 회원을 만든 연결에서 브라우저별 대기를 만든다."],
  ["app/api/auth/signup/route.ts:createApplicant:savePending.VerificationCode.deleteMany", "회원과 무관하게 기한이 지난 대기만 지운다."],
  ["app/api/auth/verify/route.ts:POST:VerificationCode.updateMany", "기존 대기 id의 인증 시도 횟수만 올린다."],
  ["app/api/auth/resend/route.ts:POST:VerificationCode.updateMany", "기존 대기 id의 번호와 만료만 바꾸므로 사라진 대기는 되살릴 수 없다."],
  ["lib/auth-providers.ts:syncOAuthUser:User.upsert", "Google 가입은 원래 이메일로만 연결하며 탈퇴 뒤에는 새 회원을 만든다."],
  ["lib/benefits/admin-service.ts:revokeCoupon:UserCouponGrant.updateMany", "관리자가 기존 쿠폰의 회수 기록만 남긴다."],
  ["lib/benefits/admin-service.ts:reversePoints:PointLedgerEntry.create", "관리자가 기존 지급 건의 반대 분개만 남긴다."],
  ["lib/payment-service.ts:bindProviderPayment:PaymentAttempt.update", "결제사가 발급한 결제 번호를 연결한다."],
  ["lib/payment-service.ts:processVerifiedPaymentEvent:PaymentAttempt.update", "검증된 결제사 결과를 기록한다."],
  ["lib/payment-service.ts:processVerifiedPaymentEvent:Order.updateMany", "결제사 승인에 따라 주문을 확정한다."],
  ["lib/payment-service.ts:processVerifiedPaymentEvent:releaseInTransaction", "결제사 결과에 따라 예약을 반환한다."],
  ["lib/payment-review-service.ts:recordPaymentReview:PaymentAttempt.updateMany", "관리자가 결제 검토 상태를 정정한다."],
  ["lib/order-service.ts:expireOrderReservations:releaseInTransaction", "만료 작업이 예약을 반환한다."],
]);

type Access = ts.PropertyAccessExpression | ts.ElementAccessExpression;
type Fn = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;
type Sources = Record<string, string>;

function isAccess(node: ts.Node): node is Access {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
}

function key(node: Access) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : undefined;
}

function enclosing(node: ts.Node): Fn | undefined {
  return ts.findAncestor(node.parent, (n): n is Fn =>
    ts.isFunctionDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isMethodDeclaration(n));
}

function nameOf(fn: Fn) {
  return ts.isVariableDeclaration(fn.parent) ? fn.parent.name : fn.name;
}

function walk(node: ts.Node, visit: (child: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, child => walk(child, visit));
}

// 관계 이름은 모델 이름과 다르므로 중첩 저장의 대상은 실제 스키마에서 가져온다.
const RELATIONS = new Map<string, string>();
const DELEGATES = new Map<string, string>();
const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf8");
for (const [, model, body] of schema.matchAll(/^model (\w+)\s*\{([^}]+)\}/gm)) {
  DELEGATES.set(model[0].toLowerCase() + model.slice(1), model);
  for (const [, field, type] of body.matchAll(/^\s*(\w+)\s+(\w+)/gm)) {
    if (MODELS.has(type)) RELATIONS.set(field, type);
  }
}

// 파일별 문자열 비교로는 import 별칭과 같은 이름의 지역 변수를 구분할 수 없다.
function programFor(sources: Sources) {
  const options: ts.CompilerOptions = { noLib: true, types: [], allowJs: true, strictNullChecks: true, target: ts.ScriptTarget.Latest };
  const host = ts.createCompilerHost(options);
  host.getCurrentDirectory = () => "/";
  host.getSourceFile = file => Object.hasOwn(sources, file)
    ? ts.createSourceFile(file, sources[file], ts.ScriptTarget.Latest, true) : undefined;
  host.resolveModuleNames = (names, file) => names.map(name => {
    const base = name.startsWith("@/") ? name.slice(2) : posix.join(posix.dirname(file), name);
    const resolvedFileName = [base, base + ".ts", base + ".tsx", base + "/index.ts"].find(path => Object.hasOwn(sources, path));
    return resolvedFileName ? { resolvedFileName } : undefined;
  });
  return ts.createProgram(Object.keys(sources), options, host);
}

function scan(sources: Sources, exceptions = new Map<string, string>()) {
  const program = programFor(sources);
  const checker = program.getTypeChecker();
  const violations: string[] = [];
  const unused = new Set(exceptions.keys());
  const identifiers = new Map<string, ts.Identifier[]>();
  const imported = new Map<ts.Node, Set<string>>();
  const wrappers = new Map<ts.Node, number>();
  const accesses: Access[] = [];

  function declaration(node: ts.Node) {
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    if (!symbol) return;
    return (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).valueDeclaration;
  }

  function resolve(node: ts.Expression, seen = new Set<ts.Node>()): ts.Expression {
    while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)
      || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node)) node = node.expression;
    const decl = ts.isIdentifier(node) && declaration(node);
    if (decl && ts.isVariableDeclaration(decl) && decl.initializer && !seen.has(decl)) {
      return resolve(decl.initializer, seen.add(decl));
    }
    return node;
  }

  function references(decl: ts.Node, name: ts.Node) {
    const names = new Set([name.getText(), ...(imported.get(decl) ?? [])]);
    return [...names].flatMap(n => identifiers.get(n) ?? []).filter(id => id !== name && declaration(id) === decl);
  }

  function guard(call: ts.CallExpression, name: string) {
    const fn = declaration(call.expression);
    return fn && ts.isFunctionDeclaration(fn) && fn.name?.text === name && fn.getSourceFile().fileName === "lib/member-write.ts";
  }

  function isTransaction(access: Access) {
    if (key(access) !== "$transaction") return false;
    const client = declaration(access.expression);
    return client && ts.isVariableDeclaration(client) && client.name.getText() === "prisma"
      && client.getSourceFile().fileName === "lib/prisma.ts";
  }

  function report(node: ts.Node, reason: string) {
    const file = node.getSourceFile();
    const { line } = file.getLineAndCharacterOfPosition(node.getStart());
    violations.push(`${file.fileName}:${line + 1} ${reason}`);
  }

  function excepted(node: ts.Node, action: string) {
    for (let fn = enclosing(node); fn; fn = enclosing(fn)) {
      const name = nameOf(fn);
      if (!name) continue;
      const id = `${node.getSourceFile().fileName}:${name.getText()}:${action}`;
      if (!exceptions.has(id)) return false;
      unused.delete(id);
      return true;
    }
    return false;
  }

  for (const source of program.getSourceFiles()) {
    walk(source, node => {
      if (isAccess(node)) accesses.push(node);
      if (ts.isImportSpecifier(node) && node.propertyName) {
        const decl = declaration(node.name);
        if (decl) imported.set(decl, (imported.get(decl) ?? new Set()).add(node.name.text));
      }
      if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
        const owner = node.parent.parent;
        const field = (node.propertyName ?? node.name).getText();
        if (ts.isVariableDeclaration(owner) && owner.initializer) {
          const value = resolve(owner.initializer);
          if (RAW.test(field) || (WRITES.has(field) && isAccess(value) && MODELS.has(DELEGATES.get(key(value) ?? "") ?? ""))) {
            report(node, "분리한 저장 함수의 연결 확인 불가");
          }
        }
      }
      if (!ts.isIdentifier(node) || ts.isImportSpecifier(node.parent) || ts.isExportSpecifier(node.parent)) return;
      const refs = identifiers.get(node.text) ?? [];
      refs.push(node);
      identifiers.set(node.text, refs);
    });
  }

  // 재시도 함수는 받은 콜백을 그대로 transaction에만 넘길 때만 인정한다.
  for (const access of accesses) {
    const call = access.parent;
    if (!isTransaction(access) || !ts.isCallExpression(call)) continue;
    const fn = enclosing(call);
    const arg = call.arguments[0];
    if (!fn || !arg || !ts.isIdentifier(arg)) continue;
    const param = declaration(arg);
    if (!param || !ts.isParameter(param) || references(param, param.name).length !== 1) continue;
    const index = fn.parameters.indexOf(param);
    if (index >= 0) wrappers.set(ts.isVariableDeclaration(fn.parent) ? fn.parent : fn, index);
  }

  function field(object: ts.Expression, name: string): ts.Expression | undefined {
    const value = resolve(object);
    if (!ts.isObjectLiteralExpression(value)) return;
    const prop = value.properties.findLast(p => ts.isSpreadAssignment(p) || p.name?.getText().replace(/["']/g, "") === name);
    if (prop && ts.isPropertyAssignment(prop)) return prop.initializer;
    if (prop && ts.isShorthandPropertyAssignment(prop)) return prop.name;
  }

  function hasMemberId(id: ts.Expression): boolean {
    const value = resolve(id);
    // 초기값이 문자열이어도 호출 전에 undefined가 대입될 수 있다.
    for (const node of [id, value]) {
      const type = checker.getTypeAtLocation(node);
      if (checker.getNonNullableType(type) !== type || type.flags & ts.TypeFlags.Unknown) return false;
    }
    if (ts.isConditionalExpression(value)) return hasMemberId(value.whenTrue) && hasMemberId(value.whenFalse);
    if (ts.isIdentifier(value)) {
      const decl = declaration(value);
      return value.text !== "undefined" && !(decl && ts.isParameter(decl) && decl.questionToken);
    }
    return ts.isStringLiteralLike(value) || (isAccess(value) && !ts.isOptionalChain(value));
  }

  // 답변은 질문을 찾지 못한 경우에만 빈 배열을 넘기고 저장 전에 반환한다.
  function hasAnswerTarget(targets: ts.Expression, fn: Fn, client: ts.Expression) {
    if (!ts.isConditionalExpression(targets) || !ts.isIdentifier(targets.condition) ||
        !ts.isArrayLiteralExpression(targets.whenFalse) || targets.whenFalse.elements.length ||
        !ts.isArrayLiteralExpression(targets.whenTrue) || targets.whenTrue.elements.length !== 1 ||
        !fn.body || !ts.isBlock(fn.body)) return false;
    const target = targets.condition.text;
    const field = targets.whenTrue.elements[0].getText();
    if (field !== target + ".userId" && field !== target + ".question.userId") return false;
    return fn.body.statements.some(statement => {
      if (statement.end > client.getStart() || !ts.isIfStatement(statement) || !ts.isReturnStatement(statement.thenStatement)) return false;
      let guard = statement.expression;
      while (ts.isBinaryExpression(guard) && guard.operatorToken.kind === ts.SyntaxKind.BarBarToken) guard = guard.left;
      if (!ts.isPrefixUnaryExpression(guard) || guard.operator !== ts.SyntaxKind.ExclamationToken) return false;
      const check = guard.operand;
      return check.getText() === target || (ts.isCallExpression(check) &&
        check.expression.getText() === "matchesAnswer" && check.arguments[0]?.getText() === target);
    });
  }

  function covers(options: ts.Expression | undefined, model: string, method: string, fn: Fn, client: ts.Expression) {
    if (!options) return false;
    const self = field(options, "self");
    const others = field(options, "others");
    const hasSelf = !!self && hasMemberId(self);
    if (self && !hasSelf) return false;
    const targets = others && resolve(others);
    const hasOthers = !!targets && !["undefined", "null"].includes(targets.getText()) &&
      (!ts.isArrayLiteralExpression(targets) || targets.elements.length > 0);
    if (BOTH.has(model) || model === "Notification" && (method.startsWith("create") || method === "upsert")) {
      if (method === "deleteMany" && field(options, "forWithdrawal")?.kind === ts.SyntaxKind.TrueKeyword) return hasSelf;
      return hasSelf && hasOthers && (ts.isArrayLiteralExpression(targets)
        ? targets.elements.some(hasMemberId)
        : model === "Answer" && hasAnswerTarget(targets, fn, client));
    }
    return hasSelf || hasOthers;
  }

  function locked(fn: Fn, param: ts.ParameterDeclaration, model: string, method: string, client: ts.Expression) {
    if (!fn.body || !ts.isBlock(fn.body)) return false;
    const first = fn.body.statements.find(statement => {
      if (!ts.isVariableStatement(statement)) return true;
      let hasCall = false;
      walk(statement, n => {
        if (ts.isCallExpression(n) || ts.isTaggedTemplateExpression(n) || ts.isAwaitExpression(n)) hasCall = true;
      });
      return hasCall;
    });
    if (!first || !ts.isExpressionStatement(first) || !ts.isAwaitExpression(first.expression)) return false;
    const lock = first.expression.expression;
    return ts.isCallExpression(lock) && guard(lock, "lockMembers") && lock.arguments[0] &&
      declaration(lock.arguments[0]) === param && covers(lock.arguments[1], model, method, fn, client);
  }

  function protectedBy(client: ts.Expression, model: string, method: string, path = new Set<ts.Node>()): boolean {
    const param = declaration(client);
    const fn = enclosing(client);
    if (!fn || !param || !ts.isParameter(param) || param.parent !== fn || path.has(fn)) return false;
    if (references(param, param.name).some(ref => ts.isBinaryExpression(ref.parent) && ref.parent.left === ref
      && ref.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken)) return false;
    const index = fn.parameters.indexOf(param);
    const call = fn.parent;
    if (ts.isCallExpression(call)) {
      if (index !== 0) return false;
      if (guard(call, "writeAsMember") && call.arguments[1] === fn) return covers(call.arguments[0], model, method, fn, client);
      const wrapper = declaration(call.expression);
      const position = isAccess(call.expression) && isTransaction(call.expression) ? 0 : wrapper && wrappers.get(wrapper);
      return position !== undefined && call.arguments[position] === fn && !!locked(fn, param, model, method, client);
    }

    // 인자 위치와 선언이 같은 호출을 전부 확인한다. 미사용 함수와 순환 호출은 증명할 수 없다.
    const owner = ts.isVariableDeclaration(fn.parent) ? fn.parent : fn;
    const name = nameOf(fn);
    if (!name) return false;
    const refs = references(owner, name);
    if (!refs.length) return false;
    return refs.every(ref => {
      const callee = ts.isPropertyAccessExpression(ref.parent) && ref.parent.name === ref ? ref.parent : ref;
      const site = callee.parent;
      if (!ts.isCallExpression(site) || site.expression !== callee) return false;
      const arg = site.arguments[index];
      if (!arg) return false;
      if (protectedBy(arg, model, method, new Set(path).add(fn))) return true;
      const first = enclosing(site)?.parameters[0];
      if (first && declaration(arg) === first &&
          (excepted(site, `${name.getText()}.${model}.${method}`) || excepted(site, name.getText()))) return true;
      report(site, `${name.getText()} 호출에 보호된 연결이 없음`);
      return false;
    });
  }

  function check(node: ts.Node, client: ts.Expression, model: string, method: string) {
    const action = `${model}.${method}`;
    if (!protectedBy(client, model, method) && !excepted(node, action)) report(node, action);
  }

  function checkRaw(access: Access) {
    const call = access.parent;
    let sql = ts.isTaggedTemplateExpression(call) ? call.template : ts.isCallExpression(call) ? call.arguments[0] : undefined;
    if (sql) sql = resolve(sql);
    if (sql && ts.isTaggedTemplateExpression(sql)) sql = sql.template;
    if (!sql || !ts.isStringLiteralLike(sql) && !ts.isTemplateExpression(sql)) {
      report(access, "SQL 확인 불가");
      return;
    }
    const text = ts.isTemplateExpression(sql) ? sql.head.text + sql.templateSpans.map(s => "?" + s.literal.text).join("") : sql.text;
    const clean = text.replace(/\/\*[\s\S]*?\*\/|--[^\n]*|"/g, " ").replace(/\b(?:FOR(?: NO KEY)?|DO)\s+UPDATE\b/gi, "");
    if (/^\s*\?/.test(clean)) report(access, "SQL 명령 확인 불가");
    const writes = /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|MERGE\s+INTO)\s+(?:ONLY\s+)?(?:\w+\s*\.\s*)?(\w+|\?)/gi;
    for (const [, verb, table] of clean.matchAll(writes)) {
      const model = [...MODELS].find(m => m.toLowerCase() === table.toLowerCase());
      if (table === "?") report(access, "SQL 대상 확인 불가");
      if (model) check(access, access.expression, model, /^insert/i.test(verb) ? "create" : verb.toLowerCase());
    }
  }

  function checkNested(node: ts.Expression, access: Access, seen = new Set<ts.Node>()) {
    const value = resolve(node);
    if (seen.has(value)) return;
    seen.add(value);
    if (ts.isConditionalExpression(value)) {
      checkNested(value.whenTrue, access, seen);
      checkNested(value.whenFalse, access, seen);
    }
    if (ts.isArrayLiteralExpression(value)) {
      for (const item of value.elements) checkNested(item, access, seen);
    }
    if (!ts.isObjectLiteralExpression(value)) return;
    for (const prop of value.properties) {
      if (ts.isSpreadAssignment(prop)) checkNested(prop.expression, access, seen);
      if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue;
      const data = ts.isPropertyAssignment(prop) ? prop.initializer : prop.name;
      const target = RELATIONS.get(prop.name.getText().replace(/["']/g, ""));
      if (target) {
        if (!ts.isObjectLiteralExpression(resolve(data))) report(prop, `${target} 중첩 저장 확인 불가`);
        for (const op of NESTED_WRITES) {
          if (field(data, op)) check(prop, access.expression, target, op);
        }
      }
      checkNested(data, access, seen);
    }
  }

  for (const access of accesses) {
    const method = key(access);
    const target = method && DELEGATES.get(method);
    if (target && MODELS.has(target) && !isAccess(access.parent) && !ts.isVariableDeclaration(access.parent)) {
      const receiver = declaration(access.expression);
      if (receiver?.getSourceFile().fileName === "lib/prisma.ts" || ["tx", "db", "prisma"].includes(access.expression.getText())) {
        report(access, `${target} 모델을 분리해 전달함`);
      }
    }
    if (method && RAW.test(method)) {
      checkRaw(access);
      continue;
    }
    if (method && !WRITES.has(method)) continue;
    const delegate = resolve(access.expression);
    const binding = ts.isIdentifier(delegate) && declaration(delegate);
    if (binding && ts.isBindingElement(binding) && method && ts.isCallExpression(access.parent)) {
      const target = DELEGATES.get((binding.propertyName ?? binding.name).getText());
      if (target && MODELS.has(target)) report(access, `${target} 분리한 모델의 연결 확인 불가`);
    }
    if (!isAccess(delegate)) continue;
    const name = key(delegate);
    const model = name && DELEGATES.get(name);
    if (!model) {
      if (!name && method && ts.isCallExpression(access.parent)) report(access, "저장 모델 확인 불가");
      continue;
    }
    const call = access.parent;
    if (!method || !ts.isCallExpression(call) || call.expression !== access) {
      if (MODELS.has(model)) report(access, `${model} 간접 저장 확인 불가`);
      continue;
    }
    if (MODELS.has(model)) check(access, delegate.expression, model, method);
    const options = call.arguments[0];
    if (!options) continue;
    for (const key of method === "upsert" ? ["create", "update"] : ["data"]) {
      const payload = field(options, key);
      if (payload) checkNested(payload, delegate);
    }
  }
  return { violations, unused: [...unused] };
}

const GUARDS = {
  "lib/member-write.ts": "export function writeAsMember() {} export function lockMembers() {}",
  "lib/prisma.ts": "export const prisma = {};",
};
const ROUTE = "app/api/new/route.ts";
function fixture(body: string) {
  const imports = 'import { prisma } from "@/lib/prisma"; import { writeAsMember, lockMembers } from "@/lib/member-write";';
  return scan({ ...GUARDS, [ROUTE]: imports + "\n" + body }).violations;
}

describe("탈퇴 뒤 회원 자료를 되살리는 저장 방지", () => {
  it.each([
    "prisma.userSettings.upsert({})",
    "prisma.adminStepUpProof.create({})",
    "prisma.verificationCode.updateMany({})",
    "prisma.$executeRaw`DELETE FROM \"VerificationCode\"`",
    "writeAsMember({ self }, tx => tx.answer.create({}))",
    "writeAsMember({ self, others: [] }, tx => tx.answer.update({}))",
    "writeAsMember({ self, others: [undefined] }, tx => tx.answer.update({}))",
    "writeAsMember({ self, others: question ? [question.userId] : [] }, tx => tx.answer.delete({}))",
    "function save(id?: string) { writeAsMember({ self: id }, tx => tx.user.update({})) }",
    "let id: string | undefined = 'u'; id = undefined; writeAsMember({ self: id }, tx => tx.user.update({}))",
    "function save(tx) { tx.verificationCode.create({}) } function retry(id?: string) { writeAsMember({ self: id }, tx => save(tx)) }",
    "function save(id: string | undefined) { writeAsMember({ self: id! }, tx => tx.user.update({})) }",
    "const id = user?.id; writeAsMember({ self: id }, tx => tx.user.update({}))",
    "writeAsMember({ self: ready ? userId : undefined, others: [other] }, tx => tx.user.update({}))",
    "prisma.$transaction(async tx => { await lockMembers(tx, { self: member?.id }); return tx.order.create({}) })",
    "writeAsMember({ self }, tx => tx.user.update({})); prisma.cartItem.createMany({})",
    "writeAsMember({ self }, tx => prisma.user.update({}))",
    "function fake(writeAsMember) { writeAsMember({ self }, tx => tx.user.update({})) }",
    "other.$transaction(async tx => { await lockMembers(tx, { self }); return tx.user.update({}) })",
    "prisma.$transaction(async tx => { await tx.user.count(); await lockMembers(tx, { self }); await tx.order.create({}) })",
    "prisma.$transaction(async tx => { await lockMembers(prisma, { self }); await tx.order.create({}) })",
    "writeAsMember({ self }, tx => tx.follow.createMany({}))",
    "writeAsMember({ self }, tx => tx.oOTDComment.create({}))",
    "writeAsMember({ self, others: [] }, tx => tx.oOTDLike.create({}))",
    "const db = prisma; db.review.deleteMany({})",
    "const users = prisma.user; users.update({})",
    "const save = prisma.user.upsert; save({})",
    "const { user: users } = prisma; users.update({})",
    "const { create } = prisma.order; create({})",
    "function save(model) { model.create({}) } save(prisma.review)",
    "prisma.product.update({ data: { reviews: unknownWrites } })",
    "writeAsMember({ self }, tx => { tx = prisma; return tx.user.update({}) })",
    "writeAsMember({ self }, tx => tx.oOTDPost.update({ data: { likes: { create: {} } } }))",
    "prisma.product.update({ data: { reviews: { create: {} } } })",
    "prisma.$executeRaw`INSERT INTO \"CartItem\" VALUES (1)`",
    "prisma.$queryRawUnsafe('UPDATE public.\"User\" SET name = NULL')",
    "prisma.$executeRawUnsafe(sql)",
    "function save(tx) { tx.user.update({}) } writeAsMember({ self }, tx => save(tx)); save(prisma)",
    "function orphan(tx) { tx.user.delete({}) }",
  ])("보호 누락을 파일과 줄로 알린다 — %s", body => {
    expect(fixture(body)).toContainEqual(expect.stringContaining(ROUTE + ":2 "));
  });

  it("같은 연결을 전달하는 모든 경로와 양쪽 잠금을 인정한다", () => {
    expect(fixture([
      "function save(id, db) { return db.follow.create({}) }",
      "const members = { self, others: [target] };",
      "const t = labels[locale]; const button = t.create;",
      "writeAsMember(members, tx => save(id, tx));",
      "writeAsMember(members, tx => tx.answer.create({}));",
      "writeAsMember(members, tx => tx.$executeRaw`INSERT INTO \"Follow\" VALUES (1)`);",
      "prisma.$queryRaw`SELECT id FROM \"User\" FOR UPDATE`;",
      "prisma.$transaction(async tx => { await lockMembers(tx, members); return save(id, tx) });",
    ].join("\n"))).toEqual([]);
  });

  it("모든 대상 모델의 단건·일괄 저장을 빠짐없이 검사한다", () => {
    const writes = [...MODELS].flatMap(model => [...WRITES].map(method =>
      `prisma.${model[0].toLowerCase() + model.slice(1)}.${method}({});`));
    expect(fixture(writes.join("\n"))).toHaveLength(writes.length);
  });

  it("다른 파일의 별칭 호출도 모두 검사하고 사라진 예외는 남긴다", () => {
    const sources = {
      ...GUARDS,
      "lib/save.ts": "export function save(tx) { return tx.user.update({}) }",
      [ROUTE]: 'import { save as store } from "@/lib/save"; import { writeAsMember as run } from "@/lib/member-write"; run({ self }, tx => store(tx));',
    };
    expect(scan(sources, new Map([["old", "사라진 예외"]]))).toEqual({ violations: [], unused: ["old"] });
    expect(scan({ ...sources, [ROUTE]: sources[ROUTE] + "store(prisma);" }).violations).toContain("lib/save.ts:1 User.update");
  });

  it("app과 lib의 모든 회원 저장이 보호되고 불필요한 예외가 없다", () => {
    const sources: Sources = {};
    for (const dir of ["app", "lib"]) {
      const files = ts.sys.readDirectory(join(ROOT, dir), [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts"]);
      for (const file of files) {
        const path = relative(ROOT, file).split(sep).join("/");
        if (!/\.test\.[cm]?[jt]sx?$|\/__tests__\//.test(path)) sources[path] = readFileSync(file, "utf8");
      }
    }
    expect(Object.keys(sources).some(file => file.startsWith("app/"))).toBe(true);
    expect(scan(sources, EXCEPTIONS)).toEqual({ violations: [], unused: [] });
  }, 30000);
});
