# 공통 결제 구조 — 2026-12-01

상태: 결제사 미정이라는 사용자 결정에 따라 만든 provider 공통 서버 기반. 실제 결제사 SDK/세션 생성/공개 webhook/실결제/환불은 연결하지 않았다. 운영 migration·배포·환경값은 변경하지 않았다.

## 내부 진입점과 원장

`lib/payment-service.ts`는 server-only다. `beginPaymentAttempt(userId,orderId,provider)`는 주문 gate가 열린 경우에만 본인의 유효한 PENDING/ACTIVE 예약에서 서버 금액으로 PaymentAttempt를 생성한다. 주문당 시도는 하나이며, 같은 provider 재호출은 기존 시도를 반환한다. 다른 provider로 바꾸거나 불확실 응답 뒤 새 시도를 만들어 이중 청구하지 않는다. terminal 시도의 재반환은 새 결제를 허용한다는 뜻이 아니다.

Order 금액의 기존 저장 단위는 AED 정수로 유지한다. 결제 snapshot은 서버 total×100의 minor unit(fils), 통화 AED다. 클라이언트 금액은 사용하지 않으며 정수/양수/DB 범위를 검증한다. 같은 주문의 금액·통화는 이후 수정하지 않는다. 이벤트 적용 시에도 원장·연결 주문·이벤트 값의 일치를 확인한다.

`bindProviderPayment(attemptId,provider,externalPaymentId)`는 provider가 서버에 반환한 검증된 결제 식별자를 연결한다. provider+외부ID의 유일성, 한 번의 binding, 예약 유효성을 검사한다. 동일 binding은 replay 가능하다.

`processVerifiedPaymentEvent(event)`는 **서명·사업자 계정·test/live환경·최종 상태를 선택한 adapter에서 먼저 검증한 뒤에만** 호출하는 내부 함수다. 이름과 형식 검증만으로 서명이 검증되는 것은 아니다. 외부 HTTP를 이 함수에 직접 연결하지 않는다.

정규화 이벤트 계약: provider, eventId, attemptId, externalPaymentId, kind(SUCCEEDED/FAILED/CANCELLED), amountMinor, currency. 임의 JSON·redirect·클라이언트 success를 전달하면 안 된다. FAILED/CANCELLED는 provider의 최종 종료만 뜻한다. 재시도 가능한 카드 승인 거절을 최종 실패로 잘못 매핑하면 안 된다.

PaymentEvent는 provider+eventId unique, 정규화 requestHash와 결제ID·금액·통화·종류·처리 결과를 보존한다. 카드번호·보안코드·원시 webhook·고객 주소는 저장하지 않는다. 이벤트ID가 같고 내용이 다르면409이며 기존 원장을 덮어쓰지 않는다. 새로운 두 테이블은 RLS로 Data API 공개 접근을 막고 RESTRICT FK로 주문/원장 우발 삭제를 막는다.

## 상태 전이와 재고

- 유효 예약의 검증된 성공: 같은 Serializable transaction에서 Order PAID/COMMITTED + Attempt SUCCEEDED + Event APPLIED. 이미 예약한 수량을 다시 차감하지 않는다.
- 중복 성공/이벤트: 기존 이벤트 반환 또는 IGNORED. 성공 후 실패/취소가 와도 PAID를 낮추거나 재고를 반환하지 않는다.
- 최종 실패/취소: 아직 유효한 미결제 예약이면 기존 원자 해제 함수를 재사용한다. Order CANCELLED/RELEASED와 재고 반환·실패 시도·이벤트를 함께 저장한다. 중복/취소/만료 경합에 재입고하지 않는다.
- 예약이 만료되었거나 이미 취소/해제/실패된 뒤 늦은 성공: REQUIRES_REVIEW/REVIEW로 남기고 주문 재생성·재예약·자동PAID를 하지 않는다. 만료된 ACTIVE라면 같은 transaction에서 해제한다. 수금이 있을 수 있으므로 향후 수동 대조·환불 절차가 필요하다.
- 결제ID/금액/통화/주문 snapshot 불일치: REJECTED. 성공 이벤트라면 REQUIRES_REVIEW 또는 성공 유지+reviewReason으로 남긴다. 올바른 주문을 잘못 이행하지 않는다.
- REQUIRES_REVIEW는 후속 이벤트로 자동 해소하지 않는다. 후속 [관리자 대조 이력](payment-review-operations.md)으로 관찰 결과는 기록할 수 있지만 금융 상태 해결/환불은 여전히 미구현이다. 모니터링은 상태뿐 아니라 reviewReason 및 REJECTED/REVIEW 이벤트도 확인해야 한다.

동시 상태 변경은 유한 직렬화 재시도와 DB 유일성으로 처리한다. 과도한 경합은 같은 요청/이벤트 재시도409로 끝낸다. PSP API 호출은 DB transaction에 넣지 않는다.

## 공개 경계와 UI

- POST /api/orders/{id}/payment: 비로그인401, 로그인도 결제사 adapter가 없으므로503 PAYMENT_UNAVAILABLE. body의 provider·금액·성공 상태는 소비하지 않고 결제 원장도 만들지 않는다.
- GET 같은 경로: 세션 소유 주문만 조회, 다른 주문404, no-store. 공개 DTO는 주문ID/상태와 시도ID/상태/금액minor/통화/시각이다. provider 결제ID·hash·이벤트·내부 reviewReason은 노출하지 않는다.
- 주문내역은 실제 원장이 있을 때만 한/영 결제 상태를 표시한다. 가짜 pay 버튼·세션·성공 redirect는 만들지 않았다.
- 구매 인증 리뷰는 PAID 주문만 인정한다. PENDING 예약·취소 주문은 구매자로 인정하지 않는다. 결제 후 환불/반품에 따른 리뷰 정책은 후속 환불 설계에서 결정한다.

## 결제사 선택 후 남은 작업

1. 사업자/KYC·정산계좌·서비스국/통화·수수료/세금·허용 상품·약관을 확정한다.
2. server-owned adapter를 등록한다. provider 선택은 고객 body를 신뢰하지 않고 서버 설정으로 제한한다. attempt.id를 PSP 멱등성 키로 사용하고 금액·통화·주문/시도 연결 metadata를 검증한다.
3. 세션 생성 중 응답 유실은 기존 attempt와 provider 상태 조회로 복구한다. 세션 생성/바인딩 전에 도착한 이벤트도 PSP 조회/재전송으로 회복 가능하게 설계한다. webhook ACK는 DB commit 뒤에 하고 장애/재전송/연결되지 않은 이벤트의 처리 기준을 정한다.
4. raw body 크기 제한·서명/시각·계정/test-live·이벤트 종류와 최종 거래 상태 검증을 구현한다. provider별 signature/순서/재전송 규칙은 선정 후 공식 문서를 확인한다.
5. timeout·취소/만료 시 provider 세션 종료와 지연 성공 대조·refund/수동검토·알림을 구현한다. 지금의 내부 상태 전이만으로 실제 PSP 결제가 중지되는 것은 아니다.
6. 최소권한 관리자 review 큐·감사는 후속 로컬 구현했다. 금융 상태 해결/환불 idempotency와 출고 gate는 다음 구현이다. 자동 출고는 PAID만으로 무조건 열지 말고 검토 필요 상태도 확인한다.
7. sandbox 성공/실패/중복/역순/만료 경합·실기기·실메일 QA 후 승인된 운영 소액 거래와 환불/정리를 검증한다.

현재 결제사·운영 비밀값·과금 호출은 없다. 기존 COMMERCE_ORDERS_ENABLED=false 기본값을 유지하며 TTL/scheduler·실재고·법률/물류 준비도 판매 오픈 전에 별도로 충족해야 한다.


## 병합 전 호환성 보완

후속 [묶음 릴리스 계약](commerce-foundation-release-2026-12-01.md)의 COMMERCE_SCHEMA_READY 기본false 호환 모드를 적용했다. 운영 DB 준비 전에는 기존 주문 조회만 유지하고 신규 schema 기능은 닫힌다. migration·QA 후 이 플래그를 true로 활성화하며 판매 허용은 별도의 COMMERCE_ORDERS_ENABLED로 결정한다.
