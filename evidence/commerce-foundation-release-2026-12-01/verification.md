# 판매 기반 묶음 PR 검증 — 2026-12-01

기준: main8ed2a6d 위 feat/commerce-foundation-review-20261201 변경. 운영 DB/schema/env/재고/상품·PSP 변경은 없다.

## 구현·증빙 묶음

- [주문 gate](../commerce-launch-gate-2026-12-01/verification.md)
- [주소·멱등성·예약](../order-reservations-2026-12-01/verification.md)
- [결제 기반](../payment-foundation-2026-12-01/verification.md)
- [관리자 검토·대조](../payment-review-2026-12-01/verification.md)

로그는 터미널 진행 표시의 CR·행말 공백·마지막 빈줄만 정리했으며 결과 내용은 유지한다. 각 기록의 검증 당시 범위/제한을 유지한다. 이번 병합 전 호환성 추가 결과가 최신이다.

## 운영 DB 전환 전 호환성

COMMERCE_SCHEMA_READY 미설정/false는 새 schema 조회를 막는다. 기존 Order 컬럼 명시 select로 /api/orders GET 및 주문내역은 유지하고, 신규 생성/취소/결제조회/예약만료/관리자 검토는 DB 작업 전503이다. 인증·관리자 allowlist·예약job secret 인증은 먼저 적용한다. COMMERCE_ORDERS_ENABLED는 별도 defaultfalse다.

없음/false readiness에서 주문 API body 미소비·거래 DB 미호출, legacy 주문내역 렌더링, 새결제 relation 비조회, 취소/만료/관리자 큐503을 검사했다. 스키마 준비 후에는 주소/예약/결제/대조가 기존 계약대로 동작한다. 운영에서 플래그를 활성화하지 않았다.

## 로컬 검사

- 전체184 files /1210 tests PASS, guarded13files/71tests SKIP. tests.log.
- 타입 검사 PASS. 전체 lint 오류0/기존경고3. lint.log.
- Webpack production build PASS. build-webpack.log. 기본 Turbopack의 로컬 port EPERM 한계는 기존 기록을 따른다.
- 기존 로컬 격리 PostgreSQL18.7 통합42개 PASS는 관리자 검토 증빙을 따른다. 이번에는 재고/금융 알고리즘을 바꾸지 않고 공개 경계의 readiness 검사와 legacy 선택만 추가했다.
- 기존 workflow의 테스트 단계에서 GitHub Actions localhost:5432/test 환경으로 주문/결제/검토36개를 자동 포함한다. Vitest 파일은 해당 CI 환경에서 순차 실행한다. 기존 주문/배송비6개도 같은 테스트 단계에서 실행한다. workflow 파일은 변경하지 않는다. CI성공 전 원격 실행 완료로 간주하지 않는다.
- git diff --check PASS. stage 전 credential 패턴 및 대상 파일 검사. 로컬 state·.env.local·임시 DB도구는 포함하지 않는다.

## 병합·활성화 범위

이 요청은 commit/push/PR/CI 확인 후 main 병합이다. 운영 migration·판매 허용·PSP연결·운영 배포/도메인/smoke 완료는 별도다. main 자동 배포가 생겨도 기본 readiness=false 호환모드로 동작하도록 했다.

운영 전환과 rollback 주의사항은 [릴리스 계약](../../docs/work-plans/commerce-foundation-release-2026-12-01.md)을 따른다. 실제 금융환불/문제해결/출고와 검토 기록 완료는 구분한다.


GitHub 인증의 workflow scope 제한으로 workflow 파일 수정이 포함된 최초 push는 거부됐고 원격 브랜치를 만들지 못했다. 해당 파일을 원래대로 유지하고 기존 CI 테스트 진입점에서 동일 검증을 실행하도록 보완했다. 인증 scope 확대나 우회는 하지 않았다.
