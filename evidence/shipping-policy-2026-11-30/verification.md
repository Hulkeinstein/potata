# AED 배송비 정책 수정 — 2026-11-30

사용자 확정 정책: 배송비 AED 30, 상품 합계 AED 500 이상 무료배송. 금액은 기존 Product.price·Order 금액과 동일한 AED 주 단위이며 fils 환산은 없다.

## 변경

- lib/shipping.ts의 상수와 calculateOrderTotals를 장바구니·checkout·주문 API가 공통 사용한다. 주문 API의 DB 상품 가격 재조회와 서버 총액 계산은 유지한다.
- 한·영 안내는 동일 상수로 생성한다. 영어 of AED 500 or more, 한국어 AED 500 이상으로 경계 포함을 명확히 하고 배송비 AED 30도 함께 안내한다.
- 기존 주문에 저장된 subtotal/shipping/total은 변경하지 않는다. schema·migration·상품가격·formatPrice를 변경하지 않았다.

## 검증

- 전체 167 files / 1036 tests PASS, guarded 35 skips.
- 별도 실제 localhost potata_dev 주문 통합 6 tests PASS. 499 → shipping30/total529, 500 → 0/500, 501 → 0/501이 DB에 저장됨을 확인한다. 클라이언트 금액 조작을 무시하고 서버 DB 가격으로 계산한다.
- 순수 계산·CartDrawer·checkout 경계값과 한·영 안내 회귀 테스트 포함. AED719 상품은 배송비0/총719다.
- 수정 파일 ESLint·전체 TypeScript PASS, production build 63/63 PASS, git diff --check PASS.
- 최초 통합 시 로컬 DB 미실행으로 실패했다. 임시 PostgreSQL 실행 도구가 삭제된 상태여서 같은 PG18.7 도구를 /private/tmp에 복구, 기존 개발 DB를 기동한 뒤 재실행 통과했다. 프로젝트 package.json/lockfile은 변경하지 않았다.

이번 작업은 로컬 수정·검증이며 commit/push/운영 배포는 하지 않았다. 원본 결과는 tests.log, integration.log, build.log를 따른다.
