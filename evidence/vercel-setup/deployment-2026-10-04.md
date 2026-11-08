# 최신 Production 배포

- Commit: `23ad0c222f723408a45870b14d612db62711f650`
- Vercel deployment: `EeCqhAiQSUbL97AkVBJnqtpoBAwS`, Production Ready
- Domain: https://potata.vercel.app
- Middleware config의 `runtime: "nodejs"` 한 줄로 기존 인증 로직을 유지하고 Edge 용량 제한을 해소. 데이터/DB 변경 없음.
- 검증: 전체 598 passed / 11 skipped, 추가 관리자 회귀 포함 middleware 6 passed, typecheck/lint/build 성공. 로컬 production 접근 차단 검증 완료.
- 실제 배포 브라우저: `/admin` 익명 요청은 `/login?callbackUrl=%2Fadmin`으로 이동; `/shop` 11개 상품 표시.
- 실제 Google 로그인/로그아웃은 사용자 상호작용 및 배포 OAuth 설정 확인이 별도로 필요. 신규 가입 legal gate는 유지.
- 기존 ADR/roadmap 미커밋 변경은 이번 코드 커밋에 포함하지 않음.
