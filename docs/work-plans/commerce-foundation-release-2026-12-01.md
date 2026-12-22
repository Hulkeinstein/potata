# 판매 기반 묶음 PR — 2026-12-01

대상: 배송주소·요청 멱등성·예약/반환·공통 결제 원장·관리자 결제 검토/대조 이력과 앞선 로컬 주문 차단·가입 UI crypto 경계 수정. 운영 상품/재고/결제사/비밀값 변경은 포함하지 않는다.

## 동작

- 사용자별 배송주소 snapshot, server 가격/AED30·500 배송 정책 유지, 지속 재시도 key와 payload 충돌409.
- 원자 예약/취소/만료 반환, legacy NONE 보존. 공통 결제 시도·이벤트 중복/역순·금액/통화/연결 주문 검증, 늦은 성공 검토.
- 관리자 검토 큐·검색/페이지·전용 step-up·append-only 대조 snapshot, stale409·새 예외 재개방. 대조 기록으로 금융/주문/재고 상태를 바꾸지 않는다.
- 실제 PSP adapter/webhook/세션·실결제·환불·출고·청구와 운영 scheduler는 미연결이다.

## 운영 스키마 전환 전 호환성

main 병합에 따른 자동 배포를 위해 **COMMERCE_SCHEMA_READY 기본false**를 추가했다. 미설정/오타는 닫힘이다.

- /api/orders GET와 주문내역은 기존 Order 컬럼만 명시적으로 select해 이전 스키마에서 계속 읽는다. 새 주소/예약/결제 relation을 조회하지 않는다.
- 새 주문·취소·결제 상태·예약 만료·관리자 검토 API는 스키마 준비 전503이며 새 DB query를 실행하지 않는다. 인증·관리자 권한 검사는 먼저 수행한다. 관리자 화면은 준비중 안내를 표시한다.
- COMMERCE_ORDERS_ENABLED도 독립적으로 기본false다. 스키마 준비가 곧 실판매 승인이라는 뜻은 아니다.

운영 활성화 순서는 최신 backup/drift/복원 검토 → 세 migration(20261201120000→130000→140000) 적용·schema parity 확인 → COMMERCE_SCHEMA_READY=true로 조회·대조/cleanup QA → TTL/작업secret·scheduler/알림·PSP/사업자·실재고/법률/물류 준비 → [판매 시작 체크리스트](sales-launch-checklist.md) 전 항목 완료와 판매 승인 후 COMMERCE_ORDERS_ENABLED=true다. 이번 PR 작업은 운영 migration·설정 변경을 하지 않는다.

**운영 거래 시작 후 주문 중단은 COMMERCE_ORDERS_ENABLED만 false로 둔다.** COMMERCE_SCHEMA_READY는 true로 유지해야 기존 예약 해제/취소·결제 상태/대조 조회가 계속 가능하다. 이 플래그는 일상적인 판매 중단용이 아니며 DB rollback 시에만 별도 검토한다.

앞선 개별 구현 문서의 ‘앱보다 migration 먼저’는 새 기능을 활성화할 때의 조건이다. 이번 기본 닫힘 호환 모드에서는 migration 이전에도 앱을 병합/배포할 수 있지만 새 기능은 열리지 않는다. 운영 배포/도메인/실거래 검증 완료를 주장하지 않는다.

## 검증과 CI

최종 로컬 전체 테스트·타입/lint·Webpack build와 호환성 검사 결과는 [릴리스 증빙](../../evidence/commerce-foundation-release-2026-12-01/verification.md)을 따른다. 기존 실제 격리 PostgreSQL 통합42개 통과 증빙도 포함한다.

기존 CI workflow는 유지한다. Node22/Linux/PostgreSQL16의 migration→status/parity→기본 Turbopack build→테스트 단계에서 GitHub Actions 환경을 확인해 신규 주문예약/결제/검토36개를 함께 실행한다. Vitest는 이 CI 환경에서 파일을 순차 실행해 expiry fixture 경합을 막는다. 로컬 실행은 명시적 RUN_* 플래그를 유지한다. 허용 DB는 고정된 격리 localhost 개발 테스트 또는 GitHub Actions의 localhost:5432/test뿐이다. 클라우드/운영 DB를 허용하지 않는다.

관련: [주문 예약](order-reservation-operations.md), [결제 기반](payment-foundation.md), [관리자 대조](payment-review-operations.md), [33개 출시 조사](../research/launch-readiness-2026-12-01.md).


GitHub OAuth 인증의 workflow scope가 없어 workflow 파일 수정 푸시는 거부됐다. workflow 권한 변경 없이 기존 workflow와 테스트 진입점을 사용하도록 조정했다.
