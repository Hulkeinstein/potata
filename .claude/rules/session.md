# potata 세션 컨텍스트

> 업데이트: 2026-12-25. 작업 재개 시 [마스터 로드맵](../../docs/work-plans/roadmap.md)을 먼저 확인한다.

## 제품과 현재 단계

한국→UAE 패션 커머스·SNS. 상품 탐색·For You·AI Try-On·OOTD·소셜·리뷰/Q&A·장바구니·비회원 장바구니 이관·주문(배송주소·멱등성·재고 예약)·결제 기록 기반과 관리자 상품/재고/문의/결제 검토 운영을 구현했다. 주문·결제는 `COMMERCE_ORDERS_ENABLED`·`COMMERCE_SCHEMA_READY`가 정확히 `true`일 때만 열리며 기본 닫힘이다. 공개 가입은 법률 gate를 유지하고 실결제 PSP 연동·쿠폰/포인트 사용·매출 분석은 보류한다.

## 지금 작업

[외부 백업 plan](../../docs/work-plans/offsite-backup.md) Phase 2(외부 저장·열쇠·알림 연결).

- Goal: 운영 DB와 사진이 암호화된 상태로 외부 저장소에 정기적으로 쌓이고, 그 사본만으로 복원되며, 백업이 빠지면 대표에게 알림이 온다.
- DoD 요지: 합성 백업이 실제 외부 저장소에 올라가고, 올리는 key로는 내려받기와 영구 삭제가 거부되며, 열쇠 두 개로 각각 열리고, 신호가 없을 때 알림이 도착한다.
- 선결: 대표의 Backblaze(EU Central)·Healthchecks.io 가입. 카드가 필요하면 멈추고 결정을 받는다.

Phase 1(합성 데이터 흐름)은 비공개 저장소에서 끝났고 **실제 백업은 아직 없다**. 감시(UptimeRobot)·오류 알림(Sentry)도 가입 뒤 [runbook](../../docs/work-plans/operations-runbook.md) 기준대로 켠다. 가입·판매를 열기 전 필수 항목은 [판매 시작 체크리스트](../../docs/work-plans/sales-launch-checklist.md)에서 관리한다.

회원 활동·주문 정책(가입 인증, 프로필 완료, AI 피팅·게시물·댓글·주문 한도)은 운영에 반영됐다. 값은 [로드맵](../../docs/work-plans/roadmap.md) 맨 위 표에 있다.

서버 오류 기록 보강(plan Phase 1·2)은 main에 들어갔다. 서버 로그에는 오류 종류와 코드만 남기며(사용자 결정), 새 서버 로그는 `lib/server-log.ts` 헬퍼와 상수 tag만 쓴다(정적 검사가 막는다). 운영 담당은 대표 1인 단독이다.

로컬 보존 branch `fix/audit-remediation-local`에 원격에 없던 commit 3개(audit 수정 2개·product-detail 스킬 1개)가 있다. 최신 main과 24개 파일 이상 충돌하므로 다시 올릴 때는 Prisma 7 전환과 겹치는 부분을 하나씩 판단한다.

## 최신 로컬 검증 (2026-12-25)

로컬 실행 결과이며 원문 증빙은 보존하지 않았다. TypeScript PASS, lint 0 errors(추적되는 코드 경고 3개), Vitest 1562 tests PASS·93 skip, production build PASS. npm audit는 2026-12-23 조회 기준 11건(critical 1·high 8·moderate 1·low 1)이며 의존성 변경 승인 전까지 손대지 않는다.

## 운영 기록과 경계

smoke 7/7·DB health 200 원문 증빙 파일이 있는 최신 운영 배포는 12월 1일 커머스 기반 코드 배포분이며, main에 병합되지 않은 원격 branch `docs/archive-commerce-production-evidence-20261202`에만 있다(병합 여부 결정 대기). 그 뒤 서버 오류 기록 보강과 운영 화면 개선까지 배포된 상태에서 12월 22일 운영 도메인 `https://potata.vercel.app` 읽기 전용 smoke 7/7·health 200을 확인했다(기록은 관찰성 plan). 12월 1일 읽기 전용 조회 기준 운영 DB는 19개 migration 적용, 신규 commerce migration 3개는 미적용(NO-GO)이다. Supabase는 Free 플랜이라 scheduled backup·PITR이 없고, 12월 1일 수동 public 백업·격리 복원만 검증했다. 11월 30일 조회 기준 운영 옵션 40개는 모두 재고 0이다.

운영 DB 변경은 [ADR-009](../../docs/adr/adr-009-prisma-migration-baseline.md)의 대상 식별·backup/restore·drift 검증과 별도 승인을 따른다. baseline 재등록 금지. 운영 RATE_LIMIT_STORE 값, 고객 메일 도메인·전달성, 공개 인증·Storage·AI, 법률 문서·실재고, uptime·오류 모니터링 설정, 외부 백업, 실판매 전 Vercel Pro·Supabase Pro 전환, 보존 기준의 전문가 확인과 실기기 QA가 남아 있다. 비밀값·DB 볼륨·백업·임시 도구는 Git으로 이전되지 않는다.
