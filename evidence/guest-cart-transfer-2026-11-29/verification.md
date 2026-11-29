# 비회원 장바구니 이관 검증 — 2026-11-29

## 구현

- guest/account 소유자를 영속 저장하고 소유자 없는 구버전 캐시는 폐기한다. 기존 캐시는 과거 로그인 계정 항목일 수 있어 비회원으로 취급하지 않는다. 서버에 저장된 계정 cart는 삭제하지 않는다.
- 비회원 항목은 새로고침에 보존한다. 로그인하면 현재 계정 서버 cart와 동일 상품·사이즈·색상 수량을 병합하고 API가 현재 상품/옵션 재고로 정규화한다. PUT은 가격 snapshot을 신뢰하지 않는다.
- 이관 단계 merge → replace → none을 저장한다. 응답 유실 후 재시도는 전체 snapshot 교체로 수행해 재합산을 피한다. 실패한 이관은 해당 계정에 귀속하며 로그아웃/다른 계정 전환에서 비회원으로 재이관하지 않는다.
- 지연 응답 취소, 계정 전환 격리, 진행 중 편집 보존, 서버 적용 echo PUT 차단을 추가했다. 통신 실패 후 온라인 복귀 또는 새로고침으로 재시도한다.

## 검증

- 전체 166 files / 1022 tests PASS, guarded 32 skips. StoreSync 회귀 13개 및 cart API 회귀 12개 포함.
- TypeScript와 수정 파일 ESLint PASS, production build 63/63 PASS, localhost smoke 7/7 PASS, diff check PASS.
- 브라우저 localhost:3001: 비회원 M/Black 1개 담기 → 새로고침 → 1개 보존 → 실제 이메일 로그인 → checkout 복귀와 1개 유지 → 재새로고침에도 1개 유지 → 로그아웃 → 비회원 bag 0개 확인.
- 로컬 DB에서 QA 계정 cart가 상품1/M/Black/quantity1로 저장된 것을 확인했다. QA 계정과 해당 cart를 정리했다. 주문 생성/재고 변경은 하지 않았다.
- 실패/재시도·StrictMode·계정 전환·stale 응답·동기화 중 편집·불필요한 반복 PUT은 자동 회귀 테스트로 검증했다.

## 범위

로컬 개발 DB·브라우저 검증이다. 운영 계정/데이터·auth 설정·schema는 변경하지 않았고 아직 commit/push/deploy하지 않았다. 기존 전체 cart 교체 API를 사용하므로 여러 탭/기기의 동시 편집은 마지막 저장이 우선한다. 서버 간 원자적 증분 이관 API를 새로 만든 것은 아니다. 재고 검사는 주문 시 기존 서버 검증이 최종 권한이다.
