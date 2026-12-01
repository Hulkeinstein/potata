# 출시 주문 gate 로컬 검증 — 2026-12-01

기준: main8ed2a6d 위 로컬 변경. 운영 설정·데이터·재고·계정 변경 없음. 커밋/푸시/배포 전이다.

## 변경

- 서버 `COMMERCE_ORDERS_ENABLED` 정확한 true만 주문 POST 허용. 미설정/빈값/false/TRUE/1/공백은503 COMMERCE_UNAVAILABLE.
- 인증이 먼저401을 반환하며, gate 차단은 body 파싱·멱등성 조회·DB transaction·재고 차감 전에 수행한다.
- 기존 본인 주문 GET은 닫힌 설정에서도 유지한다. 상품/장바구니 정책은 그대로다.
- checkout은503/code에 맞는 한·영 안내, alert, cart 보존을 제공하며 주문완료 navigation/cart PUT을 실행하지 않는다. 주문 차단 안내 후에는 PENDING 저장 안내를 숨긴다.
- 빌드에서 발견한 기존 client→lib/auth→node:crypto 의존성을 수정했다. 공유 상수4개를 auth-constants.ts로 분리하고 client3곳은 해당 파일을 직접 참조한다. 서버의 보안 난수 생성과 기존 API import 호환은 유지한다.
- env example 기본false. 격리 주문 테스트만 명시적으로 true 설정하고 복원한다. 운영을 true로 바꾸는 작업은 하지 않았다.

## 검사

| 검사 | 결과 |
| --- | --- |
| 전체 vitest | 167 files/1045 tests PASS, 10 files/35 tests SKIP (DB 등 opt-in). tests.log |
| API 주문 집중검사 | 단위19 PASS, 실제DB6 SKIP. 미설정/오타·인증우선·body미소비·DB/차감미실행과 GET 유지 |
| checkout·i18n 집중검사 | 11 PASS, 한/영503와 cart 유지 포함. 안내 중복 제거 후 checkout8 재검사PASS |
| 인증 회귀 | auth·EmailSignupForm·verify-email 3파일/12 tests PASS, 변경 파일lint PASS |
| TypeScript | npx tsc --noEmit PASS |
| 전체 lint | 오류0, 기존 경고3. lint.log |
| Webpack production build | npm run build -- --webpack PASS. Google Fonts 네트워크 허용 재실행에서 기존 crypto 의존성 오류를 수정한 후 전체 생성/타입 검사 완료. build-webpack.log |
| 기본 Turbopack build | 로컬 PostCSS worker 포트 바인딩 EPERM으로 실패. 제한 밖 재시도도 동일. 애플리케이션 컴파일 성공으로 기록하지 않음 |

실제 DB 통합테스트·실결제·운영 smoke는 이번에 실행하지 않았다. 차단 전 DB 미접근은 mock 단위테스트로 확인했다. PSP/예약만료/주소·출고·환불은 아직 구현 전이며 [계약](../../docs/work-plans/commerce-launch-contract.md)을 따른다. 이 gate는 배포 전에는 운영을 보호하지 않는다.
