import type { NextConfig } from "next";
import { catalogImageConfig } from "./lib/catalog-image-source";

// 모든 응답에 붙이는 보안 헤더. CSP는 Next의 인라인 script 때문에 nonce 배선이 필요해 별도 작업으로 둔다.
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" }, // 로그인·관리자 화면 clickjacking 차단
  { key: "X-Content-Type-Options", value: "nosniff" }, // 공개 버킷 파일의 MIME 추측 실행 차단
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, // 외부로 경로·쿼리 유출 방지
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }, // 사용하지 않는 권한 봉쇄
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }, // HTTPS 강제(HTTP에서는 무시됨)
];

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    return [{ source: "/(.*)", headers: SECURITY_HEADERS }];
  },
  // 허용하는 사진 주소는 상품 갱신도 함께 쓰므로 lib/catalog-image-source.ts에 있다.
  images: catalogImageConfig(process.env),
};

export default nextConfig;
