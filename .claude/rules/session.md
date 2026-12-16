# potata 세션 컨텍스트

> 업데이트: 2026-12-16. 작업 재개 시 [마스터 로드맵](../../docs/work-plans/roadmap.md)과 [장애 대응 runbook 초안](../../docs/work-plans/operations-runbook.md)을 먼저 확인한다.

## 제품과 현재 단계

한국→UAE 패션 커머스·SNS. 상품 탐색·For You·AI Try-On·OOTD·소셜·리뷰/Q&A·장바구니·비회원 장바구니 이관·주문(배송주소·멱등성·재고 예약)·결제 기록 기반과 관리자 상품/재고/문의/결제 검토 운영을 구현했다. 주문·결제는 `COMMERCE_ORDERS_ENABLED`·`COMMERCE_SCHEMA_READY`가 정확히 `true`일 때만 열리며 기본 닫힘이다. 공개 가입은 법률 gate를 유지하고 실결제 PSP 연동·쿠폰/포인트 사용·매출 분석은 보류한다.

## 현재 코드와 다음 작업

기준 main `0c0a85e`(PR #78, 신규 commerce migration 3개의 transaction 보호). 현재 과제는 로드맵 #11 운영 관찰성(P1 / 공개 전)이다. 문서 정합과 runbook 초안은 끝났고, 서버 오류 기록 보강·운영 화면 소규모 개선은 [관찰성 개선 plan](../../docs/work-plans/observability-improvements.md)으로 승인됐고(2026-12-16), 문서 정합 PR이 main에 병합된 뒤 착수한다. 사용자 결정: 운영 담당은 대표 1인 단독, 서버 오류 로그에는 오류 종류와 DB 오류 코드만 남긴다(오류 문장·입력값 제외).

로컬 보존 branch `fix/audit-remediation-local`에 원격에 없던 commit 3개(audit 수정 2개·product-detail 스킬 1개)가 있다. 최신 main과 24개 파일 이상 충돌하므로(로컬 시험 병합 관찰, 증빙 미보존) 다시 올릴 때는 Prisma 7 전환과 겹치는 부분을 하나씩 판단한다.

## 최신 로컬 검증 (2026-12-16)

로컬 실행 결과이며 원문 증빙은 보존하지 않았다. `npm ci` 후 TypeScript PASS, lint 0 errors(기존 경고 3 + 추적되지 않는 `marketing/launch-teaser/.build` 캐시 경고), Vitest 184 files/1210 tests PASS·13 files/71 tests skip. npm audit은 간접 의존성 3건(cross-spawn critical·semver moderate·minimatch low)이며 lockfile 변경 승인 전까지 손대지 않았다.

## 운영 기록과 경계

최신 운영 배포 증빙은 12월 1일 `3cb5aa4`(PR #77) smoke 7/7·DB health 200이며, main에 병합되지 않은 원격 branch `docs/archive-commerce-production-evidence-20261202`에만 있다. main에 든 최신은 11월 30일 `767b0d8`(PR #74)다. PR #78(`0c0a85e`)은 실행 코드 변경이 없고 운영 반영은 미검증이다. 12월 1일 읽기 전용 조회 기준 운영 DB는 19개 migration 적용, 신규 commerce migration 3개는 미적용(NO-GO)이다. Supabase는 Free 플랜이라 scheduled backup·PITR이 없고, 12월 1일 수동 public 백업·격리 복원만 검증했다. 11월 30일 조회 기준 운영 옵션 40개는 모두 재고 0이다.

운영 DB 변경은 [ADR-009](../../docs/adr/adr-009-prisma-migration-baseline.md)의 대상 식별·backup/restore·drift 검증과 별도 승인을 따른다. baseline 재등록 금지. 운영 RATE_LIMIT_STORE 값, 고객 메일 도메인·전달성, 공개 인증·Storage·AI, 법률 문서·실재고, uptime·오류 모니터링·알림 채널, 보존 기간과 실기기 QA가 남아 있다. 비밀값·DB 볼륨·백업·임시 도구는 Git으로 이전되지 않는다.
