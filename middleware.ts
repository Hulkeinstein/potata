import { authMiddleware } from "@/auth";
import { isAdmin } from "@/lib/admin";
import { isSessionCheckUnavailable } from "@/lib/session-check";
import type { NextAuthRequest } from "next-auth";
import { NextResponse, type NextRequest } from "next/server";

export default function middleware(request: NextRequest, context: { params: Promise<unknown> }) {
  // next-auth가 공개 주소로 바꾸기 전에 내부 안내 화면에 쓸 서버 주소를 보관한다.
  const originalOrigin = request.nextUrl.origin;
  return authMiddleware((req) => handleRequest(req, originalOrigin))(request, context);
}

function handleRequest(req: NextAuthRequest, originalOrigin: string) {
  const { nextUrl } = req;

  // 로그인 상태를 확인하지 못했으면 로그인 화면으로 보내지 않고 안내 화면을 보여 준다(주소는 그대로라 새로고침으로 다시 확인한다).
  // 다른 판정보다 먼저 본다 — 이 값도 객체라 아래 판정에 닿으면 안 된다.
  if (isSessionCheckUnavailable(req.auth)) {
    return NextResponse.rewrite(new URL("/session-unavailable", originalOrigin));
  }

  const isLoggedIn = !!req.auth?.user;

  // /admin: 로그인 + admin 권한(allowlist) 둘 다 필요. UX 게이트.
  // 참고: API 라우트는 Zero Trust 원칙에 따라 /api/admin 에서도 자체 재검증(PR2).
  if (nextUrl.pathname.startsWith("/admin")) {
    if (!isLoggedIn) {
      const loginUrl = new URL("/login", nextUrl.origin);
      loginUrl.searchParams.set("callbackUrl", nextUrl.pathname);
      return NextResponse.redirect(loginUrl);
    }
    if (!isAdmin(req.auth?.user?.email)) {
      return NextResponse.redirect(new URL("/", nextUrl.origin));
    }
  }

  // 보호 라우트 목록 (로그인만 필요)
  const protectedPaths = ["/mypage", "/liked", "/notifications"];
  const isProtected = protectedPaths.some((path) =>
    nextUrl.pathname.startsWith(path)
  );

  if (isProtected && !isLoggedIn) {
    const loginUrl = new URL("/login", nextUrl.origin);
    loginUrl.searchParams.set("callbackUrl", nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  runtime: "nodejs",
  matcher: ["/mypage/:path*", "/liked/:path*", "/notifications/:path*", "/admin", "/admin/:path*"],
};
