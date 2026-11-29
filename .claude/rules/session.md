# potata 세션 컨텍스트

> 업데이트: 2026-11-08. 작업 재개 시 [마스터 로드맵](../../docs/work-plans/roadmap.md)과 [최신 인계](../../docs/work-plans/handoff-2026-11-08.md)를 먼저 확인한다.

## 제품과 현재 단계

한국→UAE 패션 커머스·SNS. 상품 탐색·For You·AI Try-On·OOTD·소셜·리뷰/Q&A·장바구니·PENDING 주문과 관리자 상품/재고/문의 운영을 구현했다. For You는 발견 피드이며 개인화 추천 학습 완료를 뜻하지 않는다. 공개 가입은 법률 gate를 유지하고 실결제·쿠폰/포인트 사용·매출 분석은 보류한다.

## 현재 코드와 다음 작업

기준 main `5318ca5`. 최근에는 관리자 작업 홈, 사진 업로드·교체, 설명/사진 누락 관리, 일괄 노출 변경, 계정별 브라우저 저장 보기, 재고 DB 필터·25개 페이지 조회까지 포함됐다. 다음 순서는 실제 상품 콘텐츠 확충 → 남은 실사용 QA → 공개 출시 조건·외부 설정 확인이다. 결제 gateway를 다음 즉시 구현 과제로 취급하지 않는다.

## 최신 로컬 검증

2026-11-08 새 PostgreSQL 18.6 개발 DB에 migration 19개·seed 9상품·시연 옵션 40개를 준비했다. 기존 개발/운영 DB 복원본이 아니다. 공백 경로의 Vitest alias 수정 상태에서 165 files/998 tests PASS·10 files/32 tests skip, TypeScript PASS, lint 0 errors/기존 경고 3, build 63/63, 로컬 smoke 7/7 PASS. 이번에는 로그인 E2E·실메일·실제 업로드·유료 AI·실기기 UI를 재검증하지 않았다. 상세: [검증 기록](../../evidence/local-setup-2026-11-08/verification.md).

## 운영 기록과 경계

운영 baseline은 10월 4일 완료됐고, 10월 17일 설명·RateLimitBucket까지 19개 migration 적용 기록이 있다. baseline 재등록 금지. 10월 20일 상품 갱신 배포·공개 smoke, 11월 3일 승인된 상품 정리 후 9상품/40옵션·Vercel Ready 확인이 인계에 있다. 이는 과거 기록이며 현재 배포 SHA·외부 설정을 재확인한 결과가 아니다.

운영 RATE_LIMIT_STORE 값, 고객 메일 도메인·전달성, 공개 인증·Storage·AI, 법률 문서·운영 연락처·실재고·모니터링과 실기기 QA는 남아 있다. 운영 DB 변경은 [ADR-009](../../docs/adr/adr-009-prisma-migration-baseline.md)의 대상 식별·backup/restore·drift 검증과 별도 승인을 따른다. 비밀값·DB 볼륨·백업·임시 도구는 Git으로 이전되지 않는다.

## 2026-11-29 보안 갱신 후 기준

사용자 승인으로 Next/eslint-config-next 16.4.6, Vitest 4.1.12 및 기존 범위 전이 보안 수정 적용. Node 26 테스트 setup·기존 effect 7곳 좁은 lint 예외 포함. 전체 998 tests·로컬 DB 통합 21 tests·타입·lint(기존 경고 3)·build 63/63·production local smoke 7/7 PASS. 감사 critical 0, Prisma CLI/config 경로 high 4 남음. Prisma 7·운영 배포는 미수행. [최신 검증](../../evidence/security-update-2026-11-29/verification.md)을 우선 참조한다.

## 2026-11-29 Prisma 7 후속 완료 — 최신 기준

Prisma/Client/adapter-pg 7.10.1, config 경로 effect 3.22.5 override로 전체/production 감사 0건. ESM·prisma.config.ts(DIRECT_URL/seed)·pg runtime(DATABASE_URL/UTC 세션)·CI CLI 수정. 기존 모델과 migration SQL 유지. 전체 998 tests, DB 통합 전체 32 tests, type/lint, build 63/63, production local smoke 7/7 PASS. public 30개 테이블 데이터 지문 보존. 이전 high4 대기는 해소됨. 운영 배포/외부 TLS·pooler·연결 수 QA는 별도. [최신 증거](../../evidence/prisma7-upgrade-2026-11-29/verification.md).
