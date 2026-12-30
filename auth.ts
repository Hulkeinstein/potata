import { cache } from "react";
import NextAuth, { type Session } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { authLogger } from "@/lib/auth-logger";
import { authorizeCredentials, refreshSessionToken, signInSessionToken, syncOAuthUser } from "@/lib/auth-providers";
import { clientIp } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { isLegalSignupReady } from "@/lib/onboarding";
import { isPrelaunchOnboardingUser } from "@/lib/prelaunch-access";
import { isSessionCheckUnavailable, SessionCheckUnavailableError, unavailableSession } from "@/lib/session-check";

const nextAuth = NextAuth({
  logger: authLogger,
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
    }),
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: (credentials, request) =>
        authorizeCredentials(
          credentials?.email as string | undefined,
          credentials?.password as string | undefined,
          clientIp(request)
        ),
    }),
  ],
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login",
    error: "/login/error",
  },
  callbacks: {
    // Google 로그인: DB에 유저를 멱등 동기화(없으면 생성, 있으면 갱신).
    // 동일 이메일의 기존 이메일가입 유저가 있으면 그 레코드로 자연 연결됨.
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        // 이메일로 기존 회원과 연결하므로 Google이 확인한 이메일만 받는다.
        if (!user.email || profile?.email_verified !== true) return false;
        if (!isLegalSignupReady()) {
          const existing = await prisma.user.findUnique({
            where: { email: user.email },
            select: { onboardingCompletedAt: true, email: true, emailVerified: true },
          });
          if (!existing?.onboardingCompletedAt && !isPrelaunchOnboardingUser(existing)) return false;
        }
        await syncOAuthUser({
          email: user.email,
          name: user.name,
          image: user.image,
        });
      }
      return true;
    },
    // 판정은 lib/auth-providers.ts에 있다. null을 돌려주면 Auth.js가 로그인되지 않은 것으로 처리하고 cookie를 지운다.
    // NOTE: session callback은 거부 지점으로 쓰지 않는다 — 빈 값을 돌려주면 next-auth가 token을 user로 채운다.
    async jwt({ token, user, account, trigger }) {
      if (user) return signInSessionToken(token, user, account);
      return refreshSessionToken(token, trigger);
    },
    async session({ session, token }) {
      // 확인하지 못한 요청에는 회원 정보를 하나도 싣지 않는다.
      if (token.checkUnavailable) return unavailableSession(session.expires);
      if (session.user && token.id) {
        session.user.id = token.id as string;
        session.user.image = token.picture;
      }
      session.googleAuthTime = typeof token.googleAuthTime === "number" ? token.googleAuthTime : undefined;
      return session;
    },
  },
});

export const { handlers, signIn, signOut } = nextAuth;

/** middleware 전용 — 요청을 감싸는 원래 형태. 확인하지 못한 요청은 middleware가 맨 앞에서 가른다. */
export const authMiddleware = nextAuth.auth;

/**
 * 서버 화면과 API의 로그인 확인. 로그인되지 않았으면 null, 확인하지 못했으면 던진다 —
 * 호출부가 판정을 빠뜨려도 확인하지 못한 요청이 로그인된 것으로 처리되지 않는다.
 * 같은 화면을 그리는 동안의 중복 확인은 cache()가 한 번으로 줄인다.
 */
export const auth = cache(async (): Promise<Session | null> => {
  const session = await nextAuth.auth();
  if (isSessionCheckUnavailable(session)) throw new SessionCheckUnavailableError();
  return session;
});
