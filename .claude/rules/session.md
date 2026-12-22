# potata 세션 컨텍스트

> 업데이트: 2026-12-23. 작업 재개 시 [마스터 로드맵](../../docs/work-plans/roadmap.md)과 [최신 handoff](../../docs/work-plans/handoff/2026-12-23-security-audit.md)를 먼저 확인한다.

## 제품과 현재 단계

한국→UAE 패션 커머스·SNS. 상품 탐색·For You·AI Try-On·OOTD·소셜·리뷰/Q&A·장바구니·비회원 장바구니 이관·주문(배송주소·멱등성·재고 예약)·결제 기록 기반과 관리자 상품/재고/문의/결제 검토 운영을 구현했다. 주문·결제는 `COMMERCE_ORDERS_ENABLED`·`COMMERCE_SCHEMA_READY`가 정확히 `true`일 때만 열리며 기본 닫힘이다. 공개 가입은 법률 gate를 유지하고 실결제 PSP 연동·쿠폰/포인트 사용·매출 분석은 보류한다.

## 지금 작업

취약점 찾기(수정 없이). 새 세션에서 Fable로 진행하고 순서·지킬 것은 [handoff](../../docs/work-plans/handoff/2026-12-23-security-audit.md)를 따른다.

- Goal: 피해가 큰 곳부터 실제로 악용할 수 있는 약점을 찾아, 대표가 고칠 것을 고를 수 있는 목록을 만든다.
- DoD 요지: 네 영역(로그인·권한 / 주문·결제·재고 / 업로드·횟수 제한 / 패키지)을 모두 보고, 지적마다 위치·공격 순서·피해·심각도가 있으며, 심각·높음은 반박 검증을 거치고, 제품 코드 변경은 0줄이다.
- 선결: 없음. 이 저장소는 public이므로 고치기 전 취약점은 commit하지 않고 `state/security-audit/`에만 둔다.

그다음은 [외부 백업 plan](../../docs/work-plans/offsite-backup.md) Phase 2다. Phase 1(합성 데이터 흐름)은 비공개 저장소에서 끝났고 **실제 백업은 아직 없다**. 대표의 Backblaze·Healthchecks.io 가입이 필요하다. 감시(UptimeRobot)·오류 알림(Sentry)도 가입 뒤 [runbook](../../docs/work-plans/operations-runbook.md) 기준대로 켠다. 판매 전 필수 항목은 [판매 시작 체크리스트](../../docs/work-plans/sales-launch-checklist.md)에서 관리한다.

서버 오류 기록 보강(plan Phase 1·2)은 main에 들어갔다. 서버 로그에는 오류 종류와 코드만 남기며(사용자 결정), 새 서버 로그는 `lib/server-log.ts` 헬퍼와 상수 tag만 쓴다(정적 검사가 막는다). 운영 담당은 대표 1인 단독이다.

로컬 보존 branch `fix/audit-remediation-local`에 원격에 없던 commit 3개(audit 수정 2개·product-detail 스킬 1개)가 있다. 최신 main과 24개 파일 이상 충돌하므로 다시 올릴 때는 Prisma 7 전환과 겹치는 부분을 하나씩 판단한다.

## 최신 로컬 검증 (2026-12-22)

로컬 실행 결과이며 원문 증빙은 보존하지 않았다. TypeScript PASS, lint 0 errors(경고 1124개 대부분은 추적되지 않는 `marketing/launch-teaser/.build` 캐시), Vitest 188 files/1260 tests PASS·13 files/71 tests skip, production build 58/58. npm audit는 2026-12-23 조회 기준 11건(critical 1·high 8·moderate 1·low 1)이며 의존성 변경 승인 전까지 손대지 않는다.

## 운영 기록과 경계

smoke 7/7·DB health 200 원문 증빙 파일이 있는 최신 운영 배포는 12월 1일 커머스 기반 코드 배포분이며, main에 병합되지 않은 원격 branch `docs/archive-commerce-production-evidence-20261202`에만 있다(병합 여부 결정 대기). 그 뒤 서버 오류 기록 보강과 운영 화면 개선까지 배포된 상태에서 12월 22일 운영 도메인 `https://potata.vercel.app` 읽기 전용 smoke 7/7·health 200을 확인했다(기록은 관찰성 plan). 12월 1일 읽기 전용 조회 기준 운영 DB는 19개 migration 적용, 신규 commerce migration 3개는 미적용(NO-GO)이다. Supabase는 Free 플랜이라 scheduled backup·PITR이 없고, 12월 1일 수동 public 백업·격리 복원만 검증했다. 11월 30일 조회 기준 운영 옵션 40개는 모두 재고 0이다.

운영 DB 변경은 [ADR-009](../../docs/adr/adr-009-prisma-migration-baseline.md)의 대상 식별·backup/restore·drift 검증과 별도 승인을 따른다. baseline 재등록 금지. 운영 RATE_LIMIT_STORE 값, 고객 메일 도메인·전달성, 공개 인증·Storage·AI, 법률 문서·실재고, uptime·오류 모니터링 설정, 외부 백업, 실판매 전 Vercel Pro·Supabase Pro 전환, 보존 기준의 전문가 확인과 실기기 QA가 남아 있다. 비밀값·DB 볼륨·백업·임시 도구는 Git으로 이전되지 않는다.
