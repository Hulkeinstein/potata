# 배송주소·주문 재시도·재고 예약 운영 계약 — 2026-12-01

상태: 로컬 구현·격리 DB 검증. 운영 적용/결제 연동/출시 승인이 아니다.

## 입력과 저장

주문은 로그인과 서버 COMMERCE_ORDERS_ENABLED=true를 모두 요구한다. idempotencyKey는 필수16~128자 영숫자/밑줄/하이픈이다. items는1~100라인, 수량은 안전한 정수다. 새 주문은 한 옵션 5개·주문 합계 10개까지이고, 결제 대기 주문은 회원당 2건·합계 10개(같은 옵션은 합쳐서 5개)까지다. 만료됐지만 풀리지 않은 예약도 함께 센다. 새 주문은 10분 20회·하루 10건, 같은 주문의 재전송은 10분 60회까지다. 이미 저장된 주문의 재전송에는 수량·하루 한도를 적용하지 않으며, 취소·만료된 주문의 재전송은409 ORDER_CLOSED다. 서버가 상품가격·옵션·판매상태를 재검증하고 AED30/500 배송비를 계산한다.

shippingAddress는 recipientName(2~100), phone(+971 뒤8~9자리, 공백·괄호·하이픈 제거), countryCode(AE), emirate(7개 에미리트 중 하나), addressLine1(5~250), addressLine2(선택250자)를 검증하고 주문 당시 JSON으로 보존한다. 현재 주소 범위가 실제 배송지역 승인이나 배송기간을 보증하지 않는다. 다른 국가·해외 번호는 지원 전이다. 주소 원문은 로그나 브라우저 저장소에 기록하지 않는다.

동일 사용자+key의 유일성을 DB에서 강제한다. 정규화한 상품/옵션/수량·주소 SHA-256으로 동일 요청을 확인하며, 다른 요청·hash 없는 과거 주문은409다. 응답 유실·동시 재시도는 기존 결과를 반환한다. 직렬화 충돌은 유한 재시도하고 실패 시 같은 key 재시도를 안내한다. 서버 현재가격은 최초 성공 시 snapshot으로 고정되어 동일 요청 replay 시 바뀌지 않는다.

브라우저는 계정·정규화 요청의 digest와 key만 sessionStorage에 저장한다. 새로고침 후 같은 계정/주소/상품을 다시 입력하면 같은 key를 사용한다. 주소 입력 자체는 새로고침/로그인 이동 후 재입력이 필요하다. 같은 탭의 A→B→A 변경도 이전 불확실 요청 key를 유지한다. 성공 응답을 확인한 시점에 해당 기록만 제거한다. 저장소 손상/비활성/100개 상한은 새 key를 몰래 만들지 않고 제출을 차단한다. 탭/저장소 삭제나 다른 기기는 이 클라이언트 재시도 보장 범위 밖이다. 주문 내역을 확인한 후 재주문해야 한다.

## 재고 의미와 전이

ProductVariant.stock은 **예약을 제외한 판매 가능 수량**이다. 신규 PENDING/ACTIVE 주문과 variant별 예약 원장을 같은 transaction에서 만들면서 차감한다. 주문 생성은 회원 행을 잠근 Read Committed transaction으로 같은 회원의 요청만 차례로 처리하고, 재고는 조건부 UPDATE로 옵션 id 순서대로 차감한다. 취소·만료는 Serializable이다. 기존 주문은 NONE이며 과거 차감 수량을 추정해 자동 반환하지 않는다.

- 본인 PENDING/ACTIVE만 POST /api/orders/{id}/cancel 가능. RELEASED/CANCELLED 재호출은 동일 취소 결과이며 재입고하지 않는다.
- 만료 작업은 만료시각 이하인 PENDING/ACTIVE만 CANCELLED/RELEASED(EXPIRED)로 바꾼다. 동일 transaction에서 원장을 따라 한 번만 반환한다.
- 다른 사용자 취소404, PAID/COMMITTED·legacy NONE 취소409. 판매 차단 중에도 취소·만료는 가능하다.
- 후속 [공통 결제 구조](payment-foundation.md)에 내부 성공/최종실패 전이와 예약 확정·해제를 구현했다. 실제 PSP·webhook·환불·부분취소는 아직 없다. 지연된 결제 성공은 자동PAID 대신 검토 대상으로 남긴다.
- 관리자 입고/정정/폐기 delta와 물리적 수량 실사는 구분한다. 물리 재고 전체를 판매 가능 수량으로 입력하면 예약 해제 시 과대 계상될 수 있다. 예약 원장은 관리자 수동 조정 이력과 별도이며, 단순 주문 삭제는 취소 API를 대신하지 않는다.

## 예약 만료 작업 설정 — 운영 대기

1. 운영 ORDER_RESERVATION_TTL_MINUTES는30으로 정했다(2026-12-24 사용자 결정). 아직 설정하지 않았으며 주문을 열기 전에 넣는다. 허용 범위는1~1440분이고 미설정/오타면 신규 주문503. 로컬 QA15분은 운영 정책이 아니다.
2. ORDER_RESERVATION_JOB_SECRET에 최소32자 난수를 서버에만 설정한다. .env.example에는 빈값만 둔다. 운영 값은 이번에 생성/설정하지 않았다.
3. 신뢰하는 scheduler가 POST /api/orders/reservations/expire에 Authorization: Bearer {secret}을 전달하도록 등록한다. 쿼리스트링·클라이언트·로그에 비밀값을 넣지 않는다. 현재 scheduler는 등록하지 않았다.
4. 한 호출 최대50개를 처리하므로 processed가50이면 추가 호출로 backlog를 해소한다. 권장 호출 주기/경보는 허용하는 해제 지연·부하로 결정한다. 시각 도달만으로 서버가 자동 실행되는 것은 아니다.
5. 실행 실패/지연·가장 오래된 ACTIVE 만료·예약/재고 불일치를 감시한다. 장애 중 주문 gate를 닫아도 기존 예약 cleanup은 계속한다.

TTL/secret만 설정하고 scheduler·알림을 확인하지 않은 상태에서는 운영 주문 gate를 열지 않는다. 결제 연동 전 현재 만료는 미결제 예약에만 적용된다.

## migration/출시 순서

새 migration 20261201120000_order_reservations: nullable 주소·hash, AED 통화, legacyNONE 기본값, per-user unique key, 예약 테이블·양수수량 check·FK·RLS. 기존 주문/가격/수량은 갱신하지 않는다. 예약 FK는 상품 옵션 삭제를 막아 반환 대상을 보존한다.

운영 적용 전 최신 백업/격리 복원과 read-only drift·영향 검토 → 주문 gate 닫힘 확인 → migration → 앱 배포 → 인증/주소/중복/취소/만료 QA → scheduler·알림 → 사업자/PSP/실재고·법무·물류 출시 gate를 확인한다. 운영 migration·환경설정·실제 구매/환불은 이번 작업에서 수행하지 않았다. 앱만 먼저 배포하면 새 컬럼을 참조하는 주문내역/조회가 실패하므로 순서를 지킨다.

롤백은 자동 down migration 대신 gate차단·이전 호환 앱 복구를 우선한다. ACTIVE 예약이 있으면 원장 검증 없이 테이블을 삭제하거나 재고를 일괄 가산하지 않는다.


## 병합 전 호환성 보완

후속 [묶음 릴리스 계약](commerce-foundation-release-2026-12-01.md)의 COMMERCE_SCHEMA_READY 기본false 호환 모드를 적용했다. 운영 DB 준비 전에는 기존 주문 조회만 유지하고 신규 schema 기능은 닫힌다. migration·QA 후 이 플래그를 true로 활성화하며 판매 허용은 별도의 COMMERCE_ORDERS_ENABLED로 결정한다.
