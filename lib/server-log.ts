// 서버 오류 로그 헬퍼 — 오류 종류(name)와 형식이 맞는 코드만 남긴다(2026-12-16 사용자 결정).
// NOTE: message·stack·meta 전체·cause.cause·originalMessage·detail·hint는 절대 출력하지 않는다.
// 이 값들에는 `Key (email)=(...)`, 연결 문자열, 토큰 같은 실제 데이터가 들어갈 수 있다.
// Node·Edge 두 runtime(instrumentation onRequestError)에서 쓰이므로 Node 전용 API를 쓰지 않는다.

// extra 문자열은 짧은 상수(예: "compensation-cleanup")만 쓴다. 자유 문장·입력값이 새지 않게
// 출력 직전에 형식으로 다시 거른다(형식이 맞지 않는 값은 버린다).
export type ServerLogExtra = Readonly<Record<string, number | boolean | string>>;

export type SafeErrorFields = {
  readonly name: string;
  readonly code?: string;
  readonly dbCode?: string;
  readonly kind?: string;
};

const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
// 숫자로 시작하는 PostgreSQL SQLSTATE(23505·57P01)도 허용한다.
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_]{1,31}$/;
const KIND_PATTERN = /^[A-Za-z]{1,40}$/;
const EXTRA_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
// route 템플릿(`/products/[id]`, `/(shop)/@modal/[...slug]`)까지는 허용하고 공백·따옴표·`=`·`?`는 막는다.
// `@`는 경로 구간 맨 앞(parallel route)에서만 허용한다 — `owner@example.com` 같은 이메일이 통과하지 않게.
const EXTRA_STRING_PATTERN = /^(?!.*[^/]@)[A-Za-z0-9_.:/@[\]()-]{1,96}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function safeCode(value: unknown): string | undefined {
  return typeof value === "string" && CODE_PATTERN.test(value) ? value : undefined;
}

function readField(record: Record<string, unknown>, key: string): unknown {
  // getter가 던지는 오류 객체에서도 로그가 실패하지 않게 한다.
  try {
    return record[key];
  } catch {
    return undefined;
  }
}

export function safeErrorFields(error: unknown): SafeErrorFields {
  if (!isRecord(error)) return { name: error === null ? "null" : typeof error };

  const rawName = error instanceof Error ? readField(error, "name") : undefined;
  const name = typeof rawName === "string" && NAME_PATTERN.test(rawName) ? rawName : error instanceof Error ? "Error" : "object";

  // 1) PrismaClientKnownRequestError P-code·Node errno, 2) PrismaClientInitializationError errorCode
  const code = safeCode(readField(error, "code")) ?? safeCode(readField(error, "errorCode"));

  let dbCode: string | undefined;
  let kind: string | undefined;
  // 3) Prisma가 감싼 driver adapter 오류: meta.driverAdapterError.cause.originalCode
  const meta = readField(error, "meta");
  const wrapped = isRecord(meta) ? readField(meta, "driverAdapterError") : undefined;
  // 4) 변환되지 않은 raw DriverAdapterError
  const adapter = isRecord(wrapped) ? wrapped : name === "DriverAdapterError" ? error : undefined;
  if (adapter) {
    const cause = readField(adapter, "cause");
    if (isRecord(cause)) {
      dbCode = safeCode(readField(cause, "originalCode"));
      const rawKind = readField(cause, "kind");
      kind = typeof rawKind === "string" && KIND_PATTERN.test(rawKind) ? rawKind : undefined;
    }
  }

  return {
    name,
    ...(code ? { code } : {}),
    ...(dbCode ? { dbCode } : {}),
    ...(kind ? { kind } : {}),
  };
}

// 오류에서 뽑은 필드 이름은 extra로 쓸 수 없다 — 오류 필드가 없을 때 extra가 그 자리를 채워
// 다른 값(입력값 등)이 code처럼 보이게 되는 것을 막는다.
const RESERVED_KEYS = new Set(["name", "code", "dbCode", "kind"]);

// tag는 호출부의 상수 문자열이어야 한다(정적 검사가 강제). 실수로 오류 문장·입력값이 섞인 tag가
// 들어와도 줄바꿈·이메일·`=`·`?`·지나친 길이가 있으면 출력하지 않고 고정 문자열로 바꾼다.
const TAG_PATTERN = /^(?!.*[^/\s[]@)[^\r\n=?]{1,120}$/;
const INVALID_TAG = "[server-log] invalid tag";

function safeTag(tag: string): string {
  return typeof tag === "string" && TAG_PATTERN.test(tag) ? tag : INVALID_TAG;
}

function safeExtra(extra: ServerLogExtra | undefined): Record<string, number | boolean | string> {
  const result: Record<string, number | boolean | string> = {};
  if (!extra) return result;
  for (const [key, value] of Object.entries(extra)) {
    if (!EXTRA_KEY_PATTERN.test(key) || RESERVED_KEYS.has(key)) continue;
    if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) result[key] = value;
    else if (typeof value === "string" && EXTRA_STRING_PATTERN.test(value)) result[key] = value;
  }
  return result;
}

function payload(error: unknown, extra: ServerLogExtra | undefined) {
  // 오류 필드가 extra보다 우선한다 — extra로 name·code를 덮어쓰지 못하게 한다.
  return { ...safeExtra(extra), ...safeErrorFields(error) };
}

export function logServerError(tag: string, error: unknown, extra?: ServerLogExtra): void {
  console.error(safeTag(tag), payload(error, extra));
}

export function logServerWarn(tag: string, error: unknown, extra?: ServerLogExtra): void {
  console.warn(safeTag(tag), payload(error, extra));
}

export function logServerInfo(tag: string, extra: ServerLogExtra): void {
  console.info(safeTag(tag), safeExtra(extra));
}
