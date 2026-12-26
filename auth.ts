import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { authLogger } from "@/lib/auth-logger";
import { authorizeCredentials, refreshSessionToken, signInSessionToken, syncOAuthUser } from "@/lib/auth-providers";
import { clientIp } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { isLegalSignupReady } from "@/lib/onboarding";
import { isPrelaunchOnboardingUser } from "@/lib/prelaunch-access";

export const { handlers, auth, signIn, signOut } = NextAuth({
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
      if (session.user && token.id) {
        session.user.id = token.id as string;
        session.user.image = token.picture;
      }
      session.googleAuthTime = typeof token.googleAuthTime === "number" ? token.googleAuthTime : undefined;
      return session;
    },
  },
});
