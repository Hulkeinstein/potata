/**
 * NextAuth provider 보조 로직 (auth.ts 설정에서 분리).
 *
 * 왜 분리하나: auth.ts의 인라인 콜백/authorize는 단위 테스트가 어렵다.
 * P0 인증 경로는 테스트 동반이 필수(CLAUDE.md)이므로, 순수하게 호출 가능한
 * 함수로 추출해 prisma mock으로 검증한다.
 */
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Account, User } from "next-auth";
import type { JWT } from "next-auth/jwt";
import { DEFAULT_MEMBER_NAME } from "@/lib/auth-constants";
import { readGoogleAuthTime } from "@/lib/benefits/google-reauth";
import { normalizeEmail } from "@/lib/normalize";
import { hasPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/rate-limit";
import { logServerError } from "@/lib/server-log";
import { isSameSessionStamp, sessionStamp } from "@/lib/session-stamp";

const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_LIMIT_PER_EMAIL = 10;
// 발신지 전체 한도 — 이메일을 바꿔 가며 대입하는 것을 막는다. 같은 회사·학교 NAT 뒤 여러 사람의 정상 로그인은 넉넉히 허용.
const LOGIN_LIMIT_PER_SOURCE = 50;
/** 계속 쓰더라도 한 번의 로그인이 유지되는 최대 기간(2026-12-25 사용자 결정). 지나면 다시 로그인한다. */
export const SESSION_MAX_LIFETIME_SECONDS = 90 * 24 * 60 * 60;

export interface AuthorizedUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  /** 비밀번호를 비교한 바로 그 행으로 만든 값. jwt callback이 token에 싣는다. */
  sessionStamp: string;
}

/**
 * Credentials(이메일+비밀번호) 검증. 실패 시 null.
 * - 미인증(emailVerified=false) 차단
 * - OAuth 전용 유저(passwordHash=null)는 Credentials 로그인 불가
 */
export async function authorizeCredentials(
  email: string | undefined,
  password: string | undefined,
  ip: string
): Promise<AuthorizedUser | null> {
  if (!email || !password) return null;
  const normalizedEmail = normalizeEmail(email); // 가입이 저장하는 형태와 같아야 찾을 수 있다

  // 무제한 비밀번호 대입을 막는다. 한도를 넘으면 비밀번호가 맞아도 실패로 돌려보낸다(성공/실패 구분 없음).
  // 발신지 버킷을 먼저 본다 — 이메일을 바꿔 가며 보내는 대입과, 그때마다 새 이메일 버킷(공유 저장소의 행)이 생기는 것을 막는다.
  // prefix 를 "login-ip:" 로 따로 둬 이메일 키("login:<email>")와 겹치지 않는다.
  if (
    !(await consumeRateLimit(`login-ip:${ip}`, LOGIN_LIMIT_PER_SOURCE, LOGIN_WINDOW_MS)) ||
    !(await consumeRateLimit(`login:${normalizedEmail}`, LOGIN_LIMIT_PER_EMAIL, LOGIN_WINDOW_MS))
  ) return null;

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, email: true, name: true, avatar: true, passwordHash: true, emailVerified: true },
  });
  if (!user) return null;
  if (!user.emailVerified) return null;
  if (!hasPassword(user.passwordHash)) return null; // OAuth 전용 유저 — 비밀번호 로그인 불가

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return null;

  // 다시 읽지 않는다 — 비교와 발급 사이에 값이 바뀌었다면 이 로그인은 다음 확인에서 통과하지 못해야 한다.
  return { id: user.id, email: user.email, name: user.name, image: user.avatar, sessionStamp: sessionStamp(user.id, user.passwordHash) };
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

function startSession(token: JWT, userId: string, stamp: string): JWT {
  token.id = userId;
  token.sessionStamp = stamp;
  token.signedInAt = nowSeconds();
  token.signInId = randomUUID(); // 로그인 단위로 횟수를 세기 위한 식별자
  return token;
}

/**
 * 로그인 직후 token에 회원 id와 그때의 상태를 싣는다. 실을 수 없으면 null(로그인되지 않음).
 */
export async function signInSessionToken(
  token: JWT,
  user: Pick<User, "id" | "email" | "sessionStamp">,
  account: Pick<Account, "provider" | "id_token"> | null | undefined
): Promise<JWT | null> {
  if (account?.provider === "google") {
    if (!user.email) return null;
    // 어댑터 미사용이라 OAuth user.id는 Google의 sub다.
    // 주문/마이페이지가 쓰는 DB user.id로 교정한다.
    const member = await prisma.user.findUnique({
      where: { email: user.email },
      select: { id: true, name: true, avatar: true, passwordHash: true },
    });
    if (!member) return null; // id 없는 token을 남기지 않는다
    // 관리자 step-up이 "방금 Google에서 본인 확인을 했는가"를 판정할 근거.
    // auth_time은 재로그인을 강제할 때(max_age=0) Google이 넣어준다. 없으면 이번 로그인 시각을 쓴다
    // — 어느 쪽이든 Google 계정을 실제로 통과해야만 갱신되므로, 세션 쿠키만으로는 만들 수 없다.
    token.googleAuthTime = readGoogleAuthTime(account.id_token) ?? nowSeconds();
    token.name = member.name;
    token.picture = member.avatar;
    return startSession(token, member.id, sessionStamp(member.id, member.passwordHash));
  }
  // credentials: authorize가 DB id와, 비교한 행의 상태 값을 이미 반환했다
  if (account?.provider === "credentials" && user.id && user.sessionStamp) return startSession(token, user.id, user.sessionStamp);
  return null;
}

const MEMBER_UNAVAILABLE = Symbol("member unavailable");

async function readSessionMember(id: string) {
  try {
    return await prisma.user.findUnique({ where: { id }, select: { name: true, avatar: true, passwordHash: true } });
  } catch (error) {
    // 던지면 Auth.js가 오류 전체를 기록하고 cookie를 지우므로 여기서 종류와 코드만 남긴다.
    logServerError("[auth] session check failed:", error);
    return MEMBER_UNAVAILABLE;
  }
}

/**
 * 로그인이 아닌 모든 확인에서 token을 회원의 현재 상태와 대조한다. 통과하지 못하면 null(로그인되지 않음).
 * 회원을 조회하지 못하면 로그인이 끝난 것이 아니므로 token은 돌려주되 checkUnavailable을 단다 —
 * 이 표시가 있는 요청은 로그인된 것으로 처리되지 않는다(auth.ts).
 * NOTE: 상태 값·로그인 시각·식별자는 여기서 새로 쓰지 않는다 — 로그인할 때만 정해진다.
 */
export async function refreshSessionToken(token: JWT, trigger?: string): Promise<JWT | null> {
  // 표시는 이번 확인의 결과만 뜻한다. 받은 값은 먼저 지우고 이번 조회가 실패했을 때만 다시 단다.
  delete token.checkUnavailable;
  const { id, sessionStamp: stamp, signedInAt, signInId } = token;
  if (typeof id !== "string" || typeof stamp !== "string" || typeof signedInAt !== "number" || typeof signInId !== "string" || !signInId) return null;
  if (!(nowSeconds() - signedInAt < SESSION_MAX_LIFETIME_SECONDS)) return null;
  const member = await readSessionMember(id);
  if (member === MEMBER_UNAVAILABLE) {
    token.checkUnavailable = true;
    return token;
  }
  try {
    if (!member || !isSameSessionStamp(stamp, sessionStamp(id, member.passwordHash))) return null;
  } catch (error) {
    // 비교할 값을 만들 수 없으면 통과시키지 않는다.
    logServerError("[auth] session check failed:", error);
    return null;
  }
  if (trigger === "update") {
    token.name = member.name;
    token.picture = member.avatar;
  }
  return token;
}

export interface OAuthProfile {
  email: string;
  name?: string | null;
  image?: string | null;
}

export type OAuthSyncResult = {
  readonly userId: string;
  readonly created: boolean;
  readonly needsOnboarding: boolean;
};

/**
 * OAuth(Google) 유저를 DB에 멱등 upsert 하고 DB user id 반환.
 * - 동일 이메일의 기존(이메일가입) 유저가 있으면 그 레코드를 그대로 사용 = 자연스러운 계정 연결.
 * - 이미 인증된 유저의 passwordHash는 보존 — 비밀번호 로그인 유지.
 * - 아직 인증되지 않은 유저의 passwordHash는 폐기한다. 누구든 남의 이메일로 가입 요청만 하면
 *   그 비밀번호가 남는데, 여기서 emailVerified=true로 승격되는 순간 그 비밀번호로 로그인이
 *   가능해지기 때문이다(계정 탈취). 인증받지 못한 비밀번호는 신뢰하지 않는다.
 * - Google이 이메일 소유를 검증하므로 emailVerified=true.
 */
export async function syncOAuthUser(profile: OAuthProfile): Promise<OAuthSyncResult> {
  const existing = await prisma.user.findUnique({
    where: { email: profile.email },
    select: { id: true, onboardingCompletedAt: true, name: true, avatar: true, emailVerified: true },
  });
  const user = await prisma.user.upsert({
    where: { email: profile.email },
    update: existing && !existing.emailVerified ? { emailVerified: true, passwordHash: null } : { emailVerified: true },
    create: {
      email: profile.email,
      name: profile.name ?? DEFAULT_MEMBER_NAME,
      avatar: profile.image ?? null,
      emailVerified: true,
    },
    select: { id: true, onboardingCompletedAt: true },
  });
  return { userId: user.id, created: existing === null, needsOnboarding: user.onboardingCompletedAt === null };
}
