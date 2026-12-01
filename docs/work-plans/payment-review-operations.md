# 관리자 결제 검토·대조 이력 — 2026-12-01

상태: 로컬 구현·격리 DB 검증. 운영 migration·배포·실제 PSP 대조는 수행하지 않았다.

## 사용 흐름

관리자 메뉴의 **결제 검토**(`/admin/payments`)에서 확인 필요·대조 중·대조 기록 완료·전체를 조회한다. 기본 목록은 미완료인 OPEN/IN_PROGRESS다. 대상은 PaymentAttempt REQUIRES_REVIEW, reviewReason 존재 또는 REJECTED/REVIEW 이벤트가 있는 결제다. 일반 정상 결제 전체를 보여주는 매출/정산 화면은 아니다.

주문/결제 시도/결제사/외부 결제ID/이벤트ID 검색과25개 페이지를 제공한다. 상세에서 서버 금액(fils를 AED로 변환, 소수2자리), 주문·재고 예약 상태, 최신 이벤트와 대조 이력을 확인한다. 이벤트/이력은 각각25개씩 scoped cursor로 추가 조회하며 다른 결제의 cursor는 거절한다. 시각은 UTC를 명시한다. 고객 주소·이메일·비밀번호 hash·원시 webhook은 조회 DTO에 포함하지 않는다.

관리자는 대조 결과 OPEN/IN_PROGRESS/REVIEWED,10~1000자 메모와 선택적200자 참조번호를 남긴다. 메모는 줄바꿈을 허용하되 카드정보·비밀번호·고객 주소·비밀값을 넣지 않는다. 참조번호는 일반 텍스트이며 외부 링크를 자동 실행하지 않는다.

**대조 기록 완료는 결제 문제 해결·결제 승인·환불·출고 승인이 아니다.** 대조 쓰기는 reviewStatus/reviewRevision과 새 PaymentReviewRecord만 저장한다. PaymentAttempt.status/reviewReason, Order, 예약·재고, PSP는 변경하지 않는다. 실제 수금/환불 여부는 결제사 연결 후 별도로 검증·처리해야 한다.

## 권한과 재인증

페이지는 기존 관리자 layout, API는 매 요청 세션+ADMIN_EMAILS allowlist로 보호한다. 비로그인401/비관리자403, 조회는 private/no-store다. 사용자 body의 actor·다른 attemptId·결제 상태를 신뢰하지 않는다.

저장 전에 기존 비밀번호 재인증 또는 결제 검토 전용 Google proof를 요구한다. Google은 PAYMENT_REVIEW_WRITE scope와 별도 httpOnly 쿠키,5분 TTL, 단일 사용·작성자 바인딩·최근 Google 인증 조건을 적용한다. benefits proof로 결제 검토를 쓰거나 반대로 사용하는 것은 허용하지 않는다. Google 복귀는 고정 /admin/payments이며 proof는 URL/body에 노출하지 않는다. 실패/성공 후 UI에서 비밀번호와 준비 상태를 지운다. 재시도에는 다시 재인증이 필요할 수 있다. 기존 비밀번호 재인증의 메모리 기반 시도 제한은 다중 인스턴스 공유 제한을 보장하지 않는다.

## 감사와 동시성

PaymentReviewRecord는 작성자ID·당시 이름, 이전/새 검토 상태, 메모·참조, expectedRevision, 당시 결제/주문/예약 상태·reviewReason을 snapshot으로 추가한다. 애플리케이션은 수정·삭제 API를 제공하지 않으며 RLS·RESTRICT FK로 공개 접근과 우발적인 연결 데이터 삭제를 막는다. DB owner의 직접 쓰기까지 불가능한 변조 방지 저장소라는 뜻은 아니다.

작성자+idempotencyKey unique와 정규화 요청 hash로 중복 저장을 막는다. 동일요청 replay는 이력1개만 반환하며 같은key/다른payload409다. expectedRevision이 다른 경우 REVIEW_STALE409이며 UI는 메모를 보존하고 최신 상세 확인을 안내한다.

모든 신규 결제 이벤트·결제ID binding·취소/만료에 revision을 갱신해 오래된 금융 snapshot의 기록을 막는다. 새 REJECTED/REVIEW 이벤트나 주문 해제는 미처리로 다시 연다. 정확히 같은 이벤트 replay는 재개방하지 않는다. 정상 IGNORED 이벤트는 revision만 갱신하며 완료된 대조 상태를 자동 재개방하지 않는다. 대조와 이벤트 경합은 같은 Serializable DB 규칙으로 최신 정보를 잃지 않도록 처리한다.

## 적용과 남은 일

migration 20261201140000_payment_reviews는 review metadata와 append-only 이력 테이블·인덱스·RLS·FK를 추가한다. 이전 주문 예약/결제 원장 migration도 선행되어야 한다. 운영은 backup/drift·복원 검토 → 주문 gate 닫힘 → migration → 앱 배포 → 관리자 권한/재인증/신규이벤트 재개방 QA 순서로 적용한다. 앱을 schema보다 먼저 배포하지 않는다.

현재 결제사는 미정이고 PSP API를 호출하지 않는다. 실제 결제사 원장과 대조하는 작업, 환불·수금 대조 자동화, 담당 배정/알림·SLA, export·DB 감사지 별도보관, 실제 Google 재인증 운영 E2E, 실기기 QA는 남아 있다. 먼저 [공통 결제 계약](payment-foundation.md)의 adapter·서명·계정/test-live·지연 성공/환불 조건을 확정한다.

[이번 검증 증빙](../../evidence/payment-review-2026-12-01/verification.md).


## 병합 전 호환성 보완

후속 [묶음 릴리스 계약](commerce-foundation-release-2026-12-01.md)의 COMMERCE_SCHEMA_READY 기본false 호환 모드를 적용했다. 운영 DB 준비 전에는 기존 주문 조회만 유지하고 신규 schema 기능은 닫힌다. migration·QA 후 이 플래그를 true로 활성화하며 판매 허용은 별도의 COMMERCE_ORDERS_ENABLED로 결정한다.
