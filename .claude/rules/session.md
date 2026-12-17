# potata 세션 컨텍스트

> 업데이트: 2026-12-17. 작업 재개 시 [마스터 로드맵](../../docs/work-plans/roadmap.md)과 [최신 handoff](../../docs/work-plans/handoff/2026-12-17-admin-ops-small-improvements.md)를 먼저 확인한다.

## 제품과 현재 단계

한국→UAE 패션 커머스·SNS. 상품 탐색·For You·AI Try-On·OOTD·소셜·리뷰/Q&A·장바구니·비회원 장바구니 이관·주문(배송주소·멱등성·재고 예약)·결제 기록 기반과 관리자 상품/재고/문의/결제 검토 운영을 구현했다. 주문·결제는 `COMMERCE_ORDERS_ENABLED`·`COMMERCE_SCHEMA_READY`가 정확히 `true`일 때만 열리며 기본 닫힘이다. 공개 가입은 법률 gate를 유지하고 실결제 PSP 연동·쿠폰/포인트 사용·매출 분석은 보류한다.

## 지금 작업

로드맵 #11 운영 관찰성(P1 / 공개 전) 중 [관찰성 개선 plan](../../docs/work-plans/observability-improvements.md) Phase 3(운영 화면 소규모 개선, branch `feat/admin-ops-small-improvements`)을 Codex 앱이 구현한다. 지시서는 [01-instruction](../../docs/work-plans/collab/admin-ops-small-improvements/01-instruction.md)이고, Codex가 `02-result.md`를 남기면 Claude가 검증해 `03-review.md`를 쓴다.

- Goal: 미답변 문의를 오래된 순·경과일과 함께 보고, 운영 이슈 목록에 조회 시각이 보이며, 저재고 기준과 smoke timeout을 한곳에서 관리한다.
- DoD 요지: 미답변 Q&A 오래된 순 정렬·경과일 표시, 공용 운영 이슈 목록의 Asia/Dubai 조회 시각, 저재고 1~3개 기준 상수 통합(동작 변경 없음), smoke 요청 10초 timeout이 각각 테스트로 확인되고 tsc·lint 오류 0·전체 테스트·build가 통과한다. 상세 조건은 지시서 DoD.
- 선결: 없음(plan 승인됨). 로컬 화면 확인(plan F7)은 dev DB·서버 기동 승인 뒤.

서버 오류 기록 보강(plan Phase 1·2)은 main에 들어갔다. 서버 로그에는 오류 종류와 코드만 남기며(사용자 결정), 새 서버 로그는 `lib/server-log.ts` 헬퍼와 상수 tag만 쓴다(정적 검사가 막는다). 운영 담당은 대표 1인 단독이다.

로컬 보존 branch `fix/audit-remediation-local`에 원격에 없던 commit 3개(audit 수정 2개·product-detail 스킬 1개)가 있다. 최신 main과 24개 파일 이상 충돌하므로 다시 올릴 때는 Prisma 7 전환과 겹치는 부분을 하나씩 판단한다.

## 최신 로컬 검증 (2026-12-17)

로컬 실행 결과이며 원문 증빙은 보존하지 않았다. TypeScript PASS, lint 0 errors(경고 1124개 대부분은 추적되지 않는 `marketing/launch-teaser/.build` 캐시), Vitest 188 files/1253 tests PASS·13 files/71 tests skip, production build 58/58. npm audit 간접 의존성 3건(cross-spawn critical·semver moderate·minimatch low)은 lockfile 변경 승인 전까지 손대지 않는다.

## 운영 기록과 경계

smoke 7/7·DB health 200까지 확인한 최신 운영 배포 증빙은 12월 1일 커머스 기반 코드 배포분이며, main에 병합되지 않은 원격 branch `docs/archive-commerce-production-evidence-20261202`에만 있다(병합 여부 결정 대기). 그 뒤 서버 오류 기록 보강 배포는 GitHub 배포 기록상 success이지만 운영 도메인 health 재확인은 미수집이다. 12월 1일 읽기 전용 조회 기준 운영 DB는 19개 migration 적용, 신규 commerce migration 3개는 미적용(NO-GO)이다. Supabase는 Free 플랜이라 scheduled backup·PITR이 없고, 12월 1일 수동 public 백업·격리 복원만 검증했다. 11월 30일 조회 기준 운영 옵션 40개는 모두 재고 0이다.

운영 DB 변경은 [ADR-009](../../docs/adr/adr-009-prisma-migration-baseline.md)의 대상 식별·backup/restore·drift 검증과 별도 승인을 따른다. baseline 재등록 금지. 운영 RATE_LIMIT_STORE 값, 고객 메일 도메인·전달성, 공개 인증·Storage·AI, 법률 문서·실재고, uptime·오류 모니터링·알림 채널, 보존 기간과 실기기 QA가 남아 있다. 비밀값·DB 볼륨·백업·임시 도구는 Git으로 이전되지 않는다.
