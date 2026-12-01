# 공통 결제 구조 검증 — 2026-12-01

사용자 결정: 결제사 미정, 공통 구조부터 진행. main8ed2a6d 위 기존 미커밋 주문 gate·배송주소·예약 변경에 결제 기반을 추가했다. 커밋/푸시/운영 migration·배포 전이다.

## 변경

- PaymentAttempt/PaymentEvent, server-owned 금액·통화·주문당 단일 시도. 새로운 table RLS·unique·RESTRICT FK.
- 내부 이벤트 정규화·금액/통화/결제ID/주문 snapshot 일치·중복/역순·유한 직렬화 재시도.
- 유효 성공 PAID/COMMITTED 원자 확정; 최종 실패/취소의 정확히1회 예약 반환; 만료/취소 뒤 성공은 검토 대상으로 보존. 이벤트 원문/카드정보/고객 주소는 원장에 저장하지 않는다.
- 공개 POST는 결제사 미설정503이며 body를 소비하거나 결제 원장을 생성하지 않는다. GET은 본인 주문만 no-store 최소DTO. 주문내역은 실제 원장만 한/영 표시한다.
- 구매 인증 리뷰는 PAID 주문만 인정한다. 기존 benefits 격리 테스트는 승인된 공통 결제 relation을 허용하되 쿠폰/포인트 미연동 계약은 유지·확장했다.

## 단위·회귀 검사

- 전체176 files /1150 tests PASS, opt-in12 files/60 tests SKIP. tests.log.
- 공개 API의 인증/타인404/생성503/body미소비/비밀값 미노출, 한영 상태 표시, 내부 금액·이벤트 계약/RLS 포함.
- next typegen + tsc --noEmit PASS, diff check PASS.
- 전체 lint 오류0, 기존경고3. lint.log.

## 실제 PostgreSQL 통합 검사

- 격리 localhost127.0.0.1:55439/potata_payment_test_final, PostgreSQL18.7/macOS arm64. 이전 임시/개발/운영 DB와 분리했다. test만 임시 fixture를 생성·정리했다. 실제 PSP 호출은 없다.
- RUN_PAYMENT_LIFECYCLE_INTEGRATION=1, lib/payment-lifecycle.integration.test.ts **13개 PASS**. integration.log.
- 동시시도1개, 동일이벤트 동시처리1개, 실패역순 무시, 내용 바뀐 같은event409, 실패 후 지연성공검토, 취소/만료와 성공 경합, 금액·통화·외부ID·주문금액 변조 거절, 재binding/외부ID 중복 거절, 원장 삭제방지, 주문gate 닫혀도 이벤트 처리 확인.
- 미결제는 구매 인증false → 결제 확정true, 취소·지연성공 검토는false를 실제 DB로 검증했다.
- 최종 migration을 새 빈DB에 전체 적용 PASS. schema diff exit0/No difference detected. migration.log, schema-parity.log. 기존 DB를 reset/삭제하거나 migration 이력을 수정하지 않았다.
- CI Node22/Linux/PostgreSQL16에서 실행한 결과가 아니며 원격 CI는 아직 미실행이다.

## 빌드

npm run build -- --webpack PASS. build-webpack.log. Google Fonts 다운로드를 허용한 로컬 production build다. 기본 Turbopack의 기존 로컬 port EPERM 한계는 해결됐다고 주장하지 않는다.

## 운영·제한

결제사 계정/KYC·SDK·실제 세션 생성·raw webhook 서명/계정/test-live 검증은 미연결이다. 내부 함수에 넣은 합성 검증 이벤트로 상태 전이를 검사했으며, 실제 PSP/서명/실결제/정산/환불 성공을 입증하지 않는다. 공개 webhook·테스트 결제 성공 버튼은 없다.

주문당 단일 결제 시도, REQUIRES_REVIEW 수동 대조, 환불·출고·알림·scheduler와 운영 migration은 후속 작업이다. 상태가 SUCCEEDED여도 reviewReason이 있으면 대조가 필요하므로 향후 알림/출고 gate에 반영해야 한다. 미설정 결제 API/주문 gate는 계속 닫힘이다.

[결제 계약·adapter 연결 전 조건](../../docs/work-plans/payment-foundation.md). 운영 상품·재고·환경값·배포 변경이나 실제 결제·메일 발송은 하지 않았다.
