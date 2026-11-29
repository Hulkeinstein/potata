# 상품 콘텐츠·실사용 QA — 2026-11-29

## 범위와 카탈로그

localhost 개발 앱(3001)과 별도 로컬 potata_dev DB에서 점검했다. 운영 DB 쓰기·운영 배포는 수행하지 않았다. 로컬 seed를 운영 실판매 데이터와 동일하다고 간주하지 않는다.

- 활성 상품 9개, 옵션 40개, 시연 재고 200. 한/영 설명 각각 9개 누락, legacy 설명 9개 존재, 실측 sizeGuide 9개 누락.
- 대표 이미지 URL 9개 모두 HTTP 200 / image/png. 8개 외부 이미지의 사용 허가나 지속 가용성을 증명하지 않는다.
- 한·영 문안, 실측, 실제 재고 및 이미지 사용 권한 원본을 확보해야 콘텐츠 보완을 완료할 수 있다. 임의 사양·번역·실측을 사실로 입력하지 않았다.
- 관리자 missing-any 조회 9개와 한국어/영어 누락 배지, 상세 legacy 설명 fallback 및 실측 미표시를 확인했다.

## 발견·수정

1. 동일 옵션 반복 담기 시 기존 cart 수량을 무시해 재고를 초과할 수 있었다. 기존+추가 수량 합산으로 차단했다.
2. 장바구니 증가 버튼에 옵션 재고 제한이 없었다. 재고 상한·수동 품절·없는 옵션에서 증가를 막았다. 서버의 최신 재고 검증은 유지한다.
3. /login?callbackUrl=/checkout 로그인 후 홈으로 이동했다. 안전한 내부 callback을 온보딩 returnTo에 전달하고 credentials·Google·이미 로그인 분기에 동일 적용했다. 외부/순환 경로 차단을 유지했다.

## 실사용 확인

브라우저에서 Shop → 상품 상세 → M/Black 선택 → 담기 → checkout → 비로그인 주문 시 로그인 이동 → 일회성 로컬 QA 계정 이메일 로그인 성공을 확인했다. 로그인 상태로 재담기 → 주문 생성 → Order History의 Awaiting payment 표시와 재고 1개 차감도 확인했다. 실결제는 없다. 관리자 상품 누락 목록 접근을 확인했다. 수정 후 이미 로그인한 사용자의 callback checkout 복귀를 브라우저로 확인했고 새 로그인·Google 분기는 회귀 테스트로 검증했다. QA 계정·정확한 주문 1개를 제거하고 차감 옵션 재고 1개를 복원했다.

## 검증 결과

- 전체 단위: 165 files / 1007 tests PASS, guarded 32 skips.
- 실제 로컬 DB 관리자 콘텐츠·상태·이미지 통합: 3 files / 11 tests PASS. 최초 env 미전달로 local-only guard 중단 후 .env.local 명시 재실행 통과.
- 수정 파일 ESLint·전체 TypeScript PASS.
- production build 63/63 PASS, localhost smoke 7/7 PASS.
- 원본 결과는 tests.log, integration.log, build.log, smoke.log, 카탈로그/이미지는 JSON 참조.

## 남은 제품 결정

- 로그인은 서버 cart로 교체하고 계정 간 cart를 분리한다. 비회원 cart 자동 이관은 없어 구매를 다시 담아야 한다. 단순 merge로 다른 계정 데이터가 섞이지 않도록 guest 소유권 구분 설계가 필요하다.
- 배송비 AED 3,000 / 무료 기준 AED 50,000 초과가 실제 UI에 표시된다. 기존 정책 확인 대기이며 임의 가격 변경은 하지 않았다.
- 실제 메일/OAuth·Storage·유료 AI·실기기 QA와 운영 로그인/주문은 이번 범위 밖이다.
