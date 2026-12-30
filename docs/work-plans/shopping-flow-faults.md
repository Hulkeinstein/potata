---
title: "주문서·가입·로그인과 상품 탐색·리뷰 고장 수리"
created: 2026-12-30
updated: 2026-12-31
status: approved
branch: fix/shopping-flow-faults
risk: 1
goal_source: "사용자 결정 — docs/work-plans/roadmap.md#12월-30일-화면-점검-45건--묶음과-순서"
---

# Work Plan: 주문서·가입·로그인과 상품 탐색·리뷰 고장 수리

---

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview
- **Objective**: 고객이 보던 상품으로 돌아와 주문 가능한 상태와 입력 오류를 바로 알고, 인기 순서·검색 결과·리뷰 작성 자격을 화면에서 정확히 확인한다.
- **Scope**:
  - **IN**: `docs/research/feature-check-2026-12-30.md`의 주문서 A4·A6, 가입·로그인 A8·A9·B2, 랭킹·검색 A1·A2·A3, 리뷰 A10. 같은 파일에서 B13·B20만 함께 고친다.
  - **OUT**: 새로고침 뒤 주소 보존, `/verify-email?email=…` 형식 변경(새로고침 때 가입 처음으로 돌아감), B1·B7·B23, 비밀번호 찾기와 온보딩 도중 로그인 만료 후 복귀, middleware가 버리는 query, 스크롤·선택 분류·OOTD 탭 복원, 색 이름 검색.
  - **OUT**: 새 화면·기능·의존성·유료 서비스·환경 변수 변경, `prisma/schema.prisma`·migration·`auth.ts`·`middleware.ts`·`lib/auth-providers.ts` 수정, 운영 DB·병합·배포. DB 구조 변경이 필요한 항목만 빼고 사유를 보고한다.

## 사용자가 할 일

| # | 무엇을 | 언제(어느 task 뒤 · 어떤 조건) | 금액 | 통과해야 할 조건 | 되돌리는 방법 | 승인 때의 답 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | main 병합(즉시 운영 배포) | T010까지와 최종 확인 뒤 운영 반영 조건 충족 시 진행, 미충족 시 사용자 판단 | 없음 | 두 단계 검증·PR 검사 통과, 병합 직전 운영 영향 점검 통과 | 직전 배포 복원 | |

## 위험 등급 근거
- 1등급 — 로그인 뒤 이동 주소와 회원별 배송 주소 입력을 다룬다.

## 사전 조사

| 조사 | 한 일(누가 · 무엇으로) | 결과 | 계획에 반영한 곳 |
|---|---|---|---|
| 겹침 — 진행 중 계획 | 주 모델 · `docs/work-plans` 루트 문서 전부의 제목과 `account-withdrawal`, `login-error-page` · 작업 폴더 4개 | 같은 기능 0건. 탈퇴 계획과 로그인 거절 안내 계획이 일부 파일을 함께 고친다 — 순서: 먼저 병합되는 쪽 위에 나중 것이 맞춘다 | Prerequisites |
| 겹침 — 열린 PR·branch | 주 모델 · `gh pr list --state open` 7건 · 병합 안 된 branch 이름 16개 · 지금 branch `fix/shopping-flow-faults` 제외 | 순서: PR 113(`components/common/HeartButton.tsx`, 리뷰 route, `lib/reviews.ts`), PR 107과 104(`app/login/page.tsx`, `lib/i18n/auth-messages.ts`), PR 104(`lib/i18n/account-messages.ts`), PR 102(`lib/products.ts`)와 겹친다. 이 계획은 그 PR의 변경을 가져오지 않고 고치는 줄을 작게 한다. 보존 branch `fix/audit-remediation-local`은 다시 올릴 때 그쪽이 맞춘다 | Prerequisites, T002, T006, T007, T008, T010 |
| 겹침 — 기존 코드 | 주 모델 · 검색어 `callbackUrl` `parseSafeReturnTo` `refreshProfile` `hasPurchasedProduct` `searchProducts` | 재사용: `lib/onboarding.ts`의 parseSafeReturnTo, `lib/confirm-signed-out.ts`, `lib/auth-providers.ts`의 refreshProfile 처리, `lib/reviews.ts`의 hasPurchasedProduct, `lib/products.ts`의 keepProductQueryAlive | T002, T003, T005, T006, T007, T008, T010 |
| 맥락·위치 | 주 모델 직접 · 읽은 파일 20여 개 | 따를 관례: 메시지는 `lib/i18n/*-messages.ts`, 시험은 옆의 `*.test.ts(x)` | Test Strategy, T005, T006, T010 |
| 외부 | 생략 — 저장소에 이미 있는 방식을 따르는 고침이다 | 바뀐 것 없음 | 기술 선택 |

### 기술 선택
해당 없음 — 저장소에 이미 있는 방식을 그대로 따른다.

## Context

### Project Context (from docs/)
- **Product Goal**: `docs/work-plans/roadmap.md` 첫 묶음의 11건을 기존 쇼핑 화면에서 해결한다.
- **ADR Constraints Applied**: 공통 ADR 0008의 기존 고장 수리 범위로 한정한다. 구현·확인은 이 PC와 폐기용 로컬 DB에서 끝낸다.
- **Aligned with Existing Plans**: 탈퇴·로그인 거절 안내는 별도 계획이다. 기존 배치와 두 언어의 표현 방식을 유지한다.

### Interview Summary
- **Key Discussions**: 주소는 로그인 후에만 입력한다. 경로와 query까지만 복원한다. 공개 목록은 리뷰 자격 조회와 독립적으로 제공한다.

### Research Findings
- 화면의 빈 session만으로 로그아웃을 확정할 수 없다. 상품 목록 캐시만으로 최신 조회 순서를 정할 수도 없다. 두 경우 모두 필요한 값만 다시 확인한다.

### Metis Review
metis: 받지 못함

## Success Criteria
- [x] 열린 주문서에서 국내·국제 표기가 같은 번호와 재시도 key가 되고, 잘못된 칸마다 이유가 보이며 첫 오류로 초점이 간다.
- [x] 비회원은 주소 입력 전에 로그인하고, 적은 주소는 그 회원의 이번 주문에만 쓴다. 닫힌 주문서는 누구에게나 닫힘부터 알린다.
- [x] 가입 규칙·인증 완료가 보이고 인증번호는 한 번만 제출된다. 로그인 주소에 이메일이 없고 저장한 이름이 재로그인 없이 보인다.
- [x] 로그인·가입 뒤 원래 경로와 query로, 외부 주소면 홈으로 간다. 팔로우 성공 뒤 두 숫자가 맞는다.
- [x] 인기 상품이 찜·조회·등록일 순으로 보이고 한·영 검색이 같은 상품을 찾는다. 검색 창과 0건 화면에서 세 목적지로 이동한다.
- [x] 리뷰 자격이 거절된 경우만 쓰기 단추가 안내로 바뀐다. 조회 실패에도 목록은 200이며 기존 수정·삭제와 POST 검사는 유지된다.

---

# 섹션 2 — 어떻게 (How)

## Approach
Codex가 공유 규칙과 사용 화면을 함께 고친다. 새 문구는 한·영 한 쌍으로 넣고 새 서버 로그는 `lib/server-log.ts`와 상수 tag만 사용한다. Neon이 각 단계에서 의도를 확인하고 마지막에 한 번만 적대 검증한다.

## Prerequisites
- [x] `fix/shopping-flow-faults`의 관련 줄을 다시 읽는다. 먼저 병합된 변경에 맞추고 열린 PR 내용은 가져오지 않는다. 겹친 줄만 최소 수정한다.
- [x] 수정 전 11건의 시작 경로·조작·관찰값을 기록한다. 로컬 DB임을 확인하고 합성 회원 A·B, 관리자, 상품·찜·결제·리뷰 유무, 열린 주문·닫힌 주문을 구분한다. 외부 발송·Google은 모의 응답으로 확인한다.
- [x] 기존 설정 파일과 환경 변수를 바꾸지 않고 시험 대역으로 상태를 제어한다. 병렬 시험은 파일별 대역을 격리하고 같은 DB를 쓰는 확인은 순차로 한다.

## 운영 영향

| 항목 | 지금(출처) | 이 변경 뒤 | 한도(출처) | 여유 |
|---|---|---|---|---|
| DB 연결 수 | 프로세스당 최대 2 × 동시 프로세스 수 (`lib/prisma.ts:18`) | 동일 | DB 사용자별 session pooler 15 (https://supabase.com/docs/guides/database/connection-management · 2026-12-27 확인, `docs/work-plans/medusa-integration.md`) | 최대치 기준 7개 프로세스에 14개 사용, 1개 남음. 감소 없음 |
| 요청당 조회·외부 호출 | 랭킹 전용 정렬 0회, 검색 창 0회, 유효 검색 1회, 리뷰 GET 주문 조회 0회 (`lib/products.ts`, `components/search/SearchOverlay.tsx`, `app/api/products/[id]/reviews/route.ts`) | 랭킹 정렬 30분에 최대 1회 추가, 검색 창 +0회, 검색 1회 유지, 첫 페이지 로그인 미작성자만 주문 조회 최대 +1회(관리자 제외). 팔로우가 성공할 때마다 프로필 화면을 한 번 다시 읽음(조회 약 7회), 프로필을 저장한 뒤 세션 갱신 1회(회원 조회 +1). 외부 호출 추가 없음 | 없음 | 없음 |
| 그 밖의 한도 | 연결 대기 5초 (`lib/prisma.ts:19`) | 장시간 작업 추가 없음. 함수 실행 시간 설정·메모리 유지 | 연결 대기 5초 (`lib/prisma.ts:19`) | 설정 변화 없음 |

- **로그인과 기존 사용자**: 세션을 끊지 않는다. 다시 로그인할 사람은 없다.
- **시험 환경과 운영의 차이**: 이 PC에서는 운영 동시 프로세스 수를 알 수 없다. 병합 직전 운영 영향 점검에서 실제 동시 수와 같은 DB 사용자의 연결 합계를 한도와 비교한다.
- **되돌리는 방법**: 로그인 복귀·상품 목록·주문 상태가 어긋나거나 smoke가 실패하면 직전 배포로 복원한다. DB 변경은 없고 이미 저장된 주문·프로필은 유지된다.
- **배포 뒤 확인**: `npm run smoke` 7/7, `/ranking`의 이름·기준, `후디` 검색 결과, 주문서 닫힘, 로그인 화면을 확인한다. 운영은 주문과 공개 가입이 닫혀 있어 전화번호·주소·가입 수정은 운영에서 확인할 수 없다.

## Phase 분할 근거
- **Phase 1 (Foundational)**: 주문 가능 여부·주소 규칙과 로그인 복귀를 소비 화면까지 연결한다. 상품·리뷰에서 시작하는 복귀 확인도 이 경로를 쓴다.
- **각 Phase 종료 시 정상 동작 근거**: 1단계에서 주문·가입·복귀가 완결되고 상품 조회 계약은 유지된다. 2단계에서 정렬·검색과 선택 응답 필드를 화면까지 함께 반영한다.

## Test Strategy
- [x] Vitest·Testing Library로 각 QA 명령을 수정 전 실패, 수정 후 종료 코드 0 순으로 확인한다. 기존 파일에 먼저 추가하고 동작이 달라진 기대값만 바꾼다. 원래 검증 의도는 새 조작으로 옮긴다.
- [x] 375px·1280px 각각 한국어·영어로 같은 순서를 다시 누른다. 모의 호출 횟수와 로컬 DB의 실제 결과를 구분한다. 실제 휴대폰 자동 채움은 이 PC에서 확인할 수 없다.

## Decisions
2026-12-30에 둔 가정이다. 세부 입력과 판정은 각 작업의 QA를 따른다.

- 가정 1. 전화번호 변환은 `lib/order-contract.ts`의 공통 함수 한 곳에만 둔다. 서버·화면·재시도 비교가 같은 값을 쓴다.
- 가정 2. 칸별 오류는 기존 계약에서 순수 함수로 구한다. 서버 400 형식은 유지한다.
- 가정 3. 비회원은 로그인부터 안내한다. 입력값은 회원 id와 함께 화면 메모리에만 둔다.
- 가정 4. 주문 가능 조건은 서버 한 곳에서 읽는다. 기존 화면을 CheckoutClient로 옮겨 요청별 판단과 분리한다.
- 가정 5. 인증 후 이메일은 한 번 읽고 지우는 모듈 변수로 전달한다. 로그인 주소·저장소에 남기지 않는다. 비밀번호 규칙과 인증번호 일괄 입력을 지원한다.
- 가정 6. 이름 저장 뒤 기존 세션 갱신을 최대 5초 기다린다. 갱신 결과는 저장 성공을 뒤집지 않는다.
- 가정 7. 기존 검사는 도착지 판단용이므로 로그인 링크 생성만 새 순수 함수로 분리한다. 가입 경로도 같은 목적지를 넘긴다.
- 가정 8. 인기 상품은 찜·조회·등록일 내림차순이다. 상품 캐시와 갱신 시점이 달라 순서만 따로 저장한다.
- 가정 9. 검색은 기존 조회를 확장한다. 한·영 낱말 묶음만 별도 파일에 두고 분류 번역을 재사용한다. 확장은 최대 8낱말로 제한해 조건 수를 묶는다.
- 가정 10. 고정 검색 추천 대신 기존 세 화면으로 연결한다. 검색 창과 빈 결과에 같은 링크를 쓴다.
- 가정 11. 리뷰 가능 여부는 첫 목록에서 기존 구매 판정으로 구한다. 값이 없으면 기존 동작을 유지한다.
- 가정 12. 마이페이지 메뉴는 기존 번역 호출만 바로잡는다.
- 가정 13. 팔로우 요청이 성공할 때만 상단 숫자를 다시 읽는다.

## Implementation Log
- 2026-12-30: 마이페이지 메뉴 번역(B3)은 마이페이지 시안과 함께 고치기로 해서 이 계획에서 뺐다. T002의 「메뉴 출력」과 한국어 메뉴 시험은 하지 않는다.

---

# 섹션 3 — 할 일 (Tasks)

## Phase 1: 주문서·가입·로그인

- [x] T001 [P] A4 전화번호와 배송지 검사 통일 — `lib/order-contract.ts` `lib/order-contract.test.ts` `lib/checkout-idempotency.test.ts` `category:ultrabrain`
  **Goal**: `npm run test -- lib/order-contract.test.ts lib/checkout-idempotency.test.ts` 통과. 같은 번호의 주문 재시도 key가 같다.
  **References**:
  - `lib/order-contract.ts:42-52`의 주소 제약과 `lib/checkout-idempotency.ts:8-14`의 정규화 경로를 공유한다.
  **Must DO**: 가정 1·2. 공백·하이픈·괄호·점·보이지 않는 방향 문자를 제거하고 아랍 숫자를 ASCII 숫자로 바꾼다. `05`+8자리와 `0[2-4679]`+7자리는 앞 0을 +971로 바꾼다. `00971`·`971`은 `+971`로 맞추고 `+9710`의 0 하나만 뺀다. 최종값은 `+971` 뒤 `5`+8자리 또는 `[2-4679]`+7자리만 허용한다. 같은 파일의 순수 함수가 칸별 사유를 돌려준다.
  **Must NOT do**: 저장 형식·400 응답·재시도 저장 방식을 바꾸지 않는다.
  **QA Scenarios**:
  - 표 시험으로 `0501234567`, `(050) 123-45.67`, 방향 문자를 섞은 `٠٥٠١٢٣٤٥٦٧`, `00971501234567`, `971501234567`, `+9710501234567`이 모두 `+971501234567`이 되는지 본다. `021234567`은 `+97121234567`이다. 동일 회원·장바구니·주소에서 국내/국제 표기의 key를 비교한다.
  - `lib/order-contract.test.ts:32`의 국내 번호를 성공 표로 옮긴다. `501234567`, `8001234`, `+97150123456`, 초과 자리, 미허용 지역번호는 거절한다. 공백뿐인 필수값·한 글자 이름·네 글자 주소·미선택 지역의 사유를 구분한다.

- [x] T002 [P] A9 로그인 진입점 통일과 B3·B13 수정 — `lib/login-url.ts` `components/common/HeartButton.tsx` `components/ootd/WhatToWearClient.tsx` `components/profile/FollowButton.tsx` `components/product/ReviewSection.tsx` `components/product/QASection.tsx` `components/ui/Navbar.tsx` `app/mypage/page.tsx` `components/providers/StoreSync.tsx` `category:ultrabrain`
  **Goal**: `npm run test -- login-url HeartButton WhatToWearClient FollowButton ReviewSection QASection Navbar app/mypage/page StoreSync` 통과. 여덟 진입점이 경로와 query를 유지한다.
  **References**:
  - `lib/onboarding.ts:28-38`이 수신 주소를 검사한다. `components/providers/StoreSync.tsx:231`의 링크와 `components/ui/Navbar.tsx:36,113`의 두 진입 방식을 함께 본다.
  - `app/mypage/page.tsx:112`는 메뉴 본문, `components/profile/FollowButton.tsx:77-80`은 응답 성공 지점이다.
  **Must DO**: 가정 7·12·13. 새 `lib/login-url.ts`에 pathname·search를 받는 순수 함수를 둔다. `/login`·`/signup`·`/verify-email`·`/onboarding` 및 하위 경로·`/forgot-password`에서는 기존 callbackUrl만 잇는다. 없거나 목적지가 `/`면 `/login`이다. 이동 시점의 `window.location` 등을 써서 서버 렌더 중에는 window를 읽지 않는다. 메뉴 출력 한 줄에 `t(item.label)`을 쓰고 팔로우 성공 분기에서만 `router.refresh()`를 호출한다.
  **Must NOT do**: 주소 검사 규칙·B3 메시지·로그아웃 시 장바구니 비우기·실패 시 팔로우 복구를 바꾸지 않는다.
  **QA Scenarios**:
  - 새 `lib/login-url.test.ts`와 기존 화면 시험에서 `/search?q=hoodie&page=2`의 왕복, 인증 화면에서 복귀값만 전달, 홈에서 생략을 확인한다. Navbar 양쪽·StoreSync 링크의 실제 href와 마이페이지 replace를 검사한다.
  - 여덟 곳에서 로그인 후 동일 경로·query를 확인한다. 인증 주소의 이메일과 중첩 로그인 주소는 없어야 한다. `app/mypage/page.test.tsx`에 한국어 메뉴를 추가한다. 새 `components/profile/FollowButton.test.tsx`에서 성공 시 갱신 1회와 두 숫자 일치, 실패 시 0회와 원복을 본다.

- [x] T003 [P] A8 이름 저장 후 로그인 정보 갱신 — `components/onboarding/ProfileOnboardingForm.tsx` `components/onboarding/ProfileOnboardingForm.test.tsx` `category:ultrabrain`
  **Goal**: `npm run test -- ProfileOnboardingForm` 통과. 저장 직후 마이페이지에 정한 이름이 보인다.
  **References**:
  - `components/onboarding/ProfilePhotoField.tsx:23`의 갱신 방식과 `components/onboarding/ProfileOnboardingForm.tsx:21`의 저장 성공 후 이동을 잇는다.
  **Must DO**: 가정 6. 저장 성공 후 `updateSession({ refreshProfile: true })`을 한 번 호출하고 완료·실패·5초 중 먼저 온 시점에 기존 replace와 refresh를 수행한다. 타이머와 늦은 응답을 정리한다.
  **Must NOT do**: 저장 실패 때 이동하거나, 갱신 실패를 저장 오류로 표시하거나, 프로필을 다시 저장하지 않는다.
  **QA Scenarios**:
  - 성공 시 저장 → 갱신 → 이동 순서와 새 이름을 확인한다. 저장 거절 시 갱신·이동 0회다.
  - 갱신 거절과 지연을 각각 모의한다. 가상 시계 4,999ms에는 대기, 5,000ms에는 오류 없이 이동한다. 뒤늦은 완료 후에도 이동은 총 1회다.

- [x] T004 [P] B20 주문 가능 여부를 진입 때 표시 — `lib/commerce-schema.ts` `app/api/orders/route.ts` `app/checkout/page.tsx` `app/checkout/CheckoutClient.tsx` `app/checkout/page.session.test.tsx` `app/checkout/page.policy.test.tsx` `app/checkout/page.language.test.tsx` `components/onboarding/ProfileRequiredScreens.test.tsx` `components/ui/GhostAffordanceContracts.test.ts` `lib/benefits/isolation.test.ts` `category:ultrabrain`
  **Goal**: `npm run test -- app/api/orders/route.test.ts app/checkout ProfileRequiredScreens GhostAffordanceContracts lib/benefits/isolation` 통과. 화면과 POST의 개방 판단이 같다.
  **References**:
  - `app/api/orders/route.ts:17`의 schema 준비와 주문 활성화 조건을 `lib/commerce-schema.ts`의 한 함수로 모은다. `lib/benefits/isolation.test.ts:6`은 구현 파일을 직접 읽는다.
  **Must DO**: 가정 4. 기존 client는 파일만 이동한다. 서버 page에서 요청마다 공통 조건을 읽고 boolean 하나만 넘긴다. 닫힘은 비회원 안내·빈 장바구니보다 먼저 표시한다. 위 여섯 시험의 import·소스 경로를 실제 CheckoutClient로 바꾸고 렌더 시험에는 개방값을 명시한다.
  **Must NOT do**: 구현자가 `git mv`를 실행하지 않는다. 지휘자가 commit 때 처리한다. 주문 GET의 기존 판정과 개방 뒤 `COMMERCE_UNAVAILABLE` 처리를 없애지 않는다.
  **QA Scenarios**:
  - `app/api/orders/route.test.ts`와 주문서 시험에서 두 조건의 네 조합을 비교한다. 둘 다 참일 때만 회원 폼과 결제 대기 안내가 보인다. 요청 사이 값이 달라져도 다시 판정한다.
  - 닫힘이면 회원·비회원 모두 주소·주문 단추·결제 대기 문구·로그인 유도가 없다. 열린 후 POST 503이면 기존 닫힘 안내가 뜬다. 격리 시험이 읽는 소스에 실제 주문 폼이 있는지도 확인한다.

- [x] T005 배송지 칸별 안내와 비회원 로그인 적용(A4·A6) — `app/checkout/CheckoutClient.tsx` `lib/i18n/commerce-messages.ts` `app/checkout/page.session.test.tsx` `app/checkout/page.policy.test.tsx` `app/checkout/page.language.test.tsx` (depends on T001, T004) `category:ultrabrain`
  **Goal**: `npm run test -- app/checkout commerce-messages ProfileRequiredScreens GhostAffordanceContracts lib/benefits/isolation` 통과. 현재 회원만 자기 주소로 주문할 수 있다.
  **References**:
  - `lib/confirm-signed-out.ts:6`과 `app/checkout/page.session.test.tsx`는 이동 전 확인 기준이다. `components/providers/StoreSync.tsx:117-131`은 로그인 종료 시 장바구니를 비운다.
  **Must DO**: 가정 1~3. `form noValidate`에서 공통 검사를 먼저 하고 정규화한 번호로 전송한다. `phoneHint`에 05 표기를 넣고 오류를 칸 아래 `aria-invalid`·`aria-describedby`로 연결한다. 첫 오류로 초점을 옮기고 고친 칸의 오류만 지운다.
  **Must DO**: 열린 주문서의 첫 비회원에게 목록·합계와 안내·로그인 단추만 보인다. loading에는 비회원 안내를 숨기고 같은 id의 폼은 유지하되 제출을 막는다. 주소와 소유 id를 메모리에 묶고 id 불일치 시 그리기 전 차단한 뒤 폐기한다. 로그아웃 확인과 주문 401 때도 즉시 폐기한다. 이전 요청의 늦은 응답은 새 회원에 적용하지 않는다.
  **Must NOT do**: 주소를 URL·sessionStorage·localStorage에 쓰거나 서버 400 전체 안내를 없애지 않는다. 비회원에게 폼·주문 단추를 보이지 않는다.
  **QA Scenarios**:
  - 이름·번호·주소·지역을 동시에 틀리면 이유가 각 칸에 연결되고 첫 칸에 초점이 간다. 수정 후 나머지 오류는 남고 유효할 때만 POST한다. 400이면 기존 전체 안내를 본다.
  - 기존 session 시험을 로그인 단추로 옮긴다. 연속 클릭도 `confirmSignedOut()` 1회, 200과 null일 때만 `/login?callbackUrl=/checkout`으로 간다. 503·연결 실패·세션 유지면 기존 안내와 이동 0회, 화면 이탈 뒤에도 이동 0회다.
  - 같은 회원이 다시 조회될 때는 화면이 깜빡이지 않고, 회원이 바뀌면 주문서를 새로 시작한다. 브라우저 자체 자동 완성은 제외한다.

- [x] T006 B2 인증 완료와 A9 가입 경로 연결 — `app/login/page.tsx` `app/signup/page.tsx` `components/signup/EmailSignupForm.tsx` `components/signup/ProviderChooser.tsx` `app/verify-email/page.tsx` `components/signup/VerifyEmailForm.tsx` `lib/verified-email.ts` `lib/i18n/auth-messages.ts` (depends on T002) `category:ultrabrain`
  **Goal**: `npm run test -- app/login app/signup app/verify-email EmailSignupForm auth-messages login-url` 통과. 인증 뒤 한 번만 이메일을 채우고 로그인·가입 모두 목적지를 지킨다.
  **References**:
  - `app/login/page.tsx:22-26`의 `/onboarding/profile?returnTo=…`와 `lib/onboarding.ts:28`을 재사용한다. `components/signup/ProviderChooser.tsx:8`은 Google 가입 기본 목적지다.
  - `lib/password-policy.ts:10-13`, `lib/auth-constants.ts:2-3`의 규칙과 `components/signup/VerifyEmailForm.tsx:72`의 입력 길이를 맞춘다.
  **Must DO**: 가정 5·7. 비밀번호 규칙(8자 이상·공백만 불가·72바이트 이하)을 label 밖 한 줄로 보인다. 첫 칸에 `autocomplete="one-time-code"`와 일괄 입력 길이를 허용한다. `VERIFICATION_CODE_LENGTH`자리 입력과 붙여넣기를 같은 제출 경로로 보낸다. 일반 입력에서는 마지막 숫자만 남긴다.
  **Must DO**: 성공 때만 새 client 모듈 `lib/verified-email.ts`에 이메일을 넘긴다. 로그인에서 한 번 읽고 지운다. 로그인 URL에는 `verified=1`과 선택적 callbackUrl만 둔다. 회원가입 링크·기존 계정 링크·가입 폼·인증 및 재시작·Google 가입까지 복귀값을 이어 준다. 없으면 기존 기본 주소를 유지한다.
  **Must NOT do**: verified를 인증 근거로 쓰거나 이메일을 저장소에 남기지 않는다. 기존 `useRouter`만 모의한 시험에 불필요한 hook을 요구하지 않는다.
  **QA Scenarios**:
  - `components/signup/EmailSignupForm.test.tsx`에서 label 조회와 규칙을 확인한다. `app/verify-email/page.test.tsx`에서 첫 칸 8자리 입력·붙여넣기 각각 분배와 제출 1회, 미완성 0회, 찬 칸에 추가 입력 시 마지막 한 글자만 확인한다.
  - `app/login/page.test.tsx`에서 인증 직후 안내·열린 폼·채운 이메일을 확인한다. 다시 읽거나 새로고침하면 안내와 폼만 남는다. 직접 `verified=1`을 붙여도 로그인되지 않는다.
  - 새 `app/signup/page.test.tsx`와 로그인 시험에서 이메일·Google의 기본값과 query 포함 복귀를 검사한다. `https://example.invalid`, `//example.invalid`, `/\example.invalid`은 로그인·가입·Google 가입 모두 온보딩 뒤 `/`로 간다.

**Checkpoint**: Neon이 `npm run test -- app/checkout app/api/orders/route.test.ts app/login app/signup app/verify-email ProfileOnboardingForm StoreSync ReviewSection` 통과와 T001~T006의 의도를 대조한다. 주문 개폐와 가입 후 복귀를 다시 누르고 기존 리뷰 목록·주문 재시도가 유지되면 다음 단계로 간다.

## Phase 2: 랭킹·검색·리뷰

- [x] T007 [P] A1 인기 상품 순서와 표시 통일 — `lib/products.ts` `lib/products.test.ts` `app/ranking/page.tsx` `app/ranking/RankingContent.tsx` `lib/i18n/discovery-messages.ts` `lib/i18n/shared-messages.ts` `lib/i18n/shell-messages.ts` `lib/constants.ts` `lib/metadata.ts` `components/ui/DiscoveryLinks.test.tsx` `category:ultrabrain`
  **Goal**: `npm run test -- lib/products.test.ts DiscoveryLinks` 통과. `/ranking`은 인기 상품 / Popular items와 실제 정렬 기준을 보인다.
  **References**:
  - `lib/products.ts:34-56,69-112`의 조회 유지 방식과 상품 캐시를 쓴다. `prisma/schema.prisma:464`의 wishlistItems가 찜 관계다. `lib/metadata.ts:74-76`에도 실시간 문구가 있다.
  **Must DO**: 가정 8. 활성 상품에 `prisma.product.findMany` 한 번으로 id만 선택한다. orderBy는 wishlistItems 수 → viewCount → createdAt 내림차순이다. `keepProductQueryAlive`로 감싸고 `unstable_cache`에 전용 key·tag와 1,800초를 둔다. id 순서를 기존 목록에 적용하고 없는 새 상품은 끝에 둔다. 메뉴·하단 링크·제목·설명을 맞춘다.
  **Must NOT do**: 가격·오래된 조회수로 정렬하거나 기존 HOT 캐시와 섞지 않는다. 실시간·업데이트 표시와 상위 3개 고정 인기 글자를 남기지 않는다.
  **QA Scenarios**:
  - 비싼 상품보다 찜 많은 상품이 앞선다. 모든 찜이 0이면 조회순, 조회도 같으면 최신순이다. 캐시에 없는 신상품은 마지막, 목록에서 빠진 id는 미표시다.
  - 정렬 조회 1회와 id 배열·캐시 설정을 검사한다. 두 언어에서 기준과 상세 링크를 확인하고 기존 상품 순서·HOT 배지가 다른 화면에서 유지되는지 본다.

- [x] T008 A3 한·영 낱말을 한 번에 검색 — `lib/search-terms.ts` `lib/search-terms.test.ts` `lib/products.ts` `lib/products.test.ts` (depends on T007) `category:ultrabrain`
  **Goal**: `npm run test -- search-terms lib/products.test.ts` 통과. 같은 로컬 상품에서 후디와 hoodie의 결과 id가 같고 혼합 검색은 모든 낱말을 만족한다.
  **References**:
  - `lib/constants.ts:35-43`의 All 제외 6개와 `lib/i18n/discovery-messages.ts:21`의 `categoryLabel`을 쓴다. `lib/products.ts:147-168`은 길이 제한·태그 검색·활성 필터·결과 순서의 기준이다.
  **Must DO**: 가정 9. 새 파일에 Outer·Top·Bottom·Dress·Acc·Shoes의 한·영 대응과 후디/hoodie, 모자/hat, 재킷/jacket 등 옷 이름을 묶는다. NFC 정규화 후 공백으로 나눈다. 낱말끼리 AND, 각 낱말의 원문·동의어와 이름·브랜드·분류·개별 태그는 OR로 한 번에 조회한다. 원문은 대소문자 무시 부분일치, 확장어는 낱말 경계 일치다. 8낱말 초과는 기존 통문자열 검색으로 돌린다.
  **Must NOT do**: 분류 번역을 복사하거나 색을 확장하지 않는다. 모든 값은 parameter로 묶고 `%`·`_`·역슬래시와 정규식 특수문자를 문자로 처리한다. 입력값을 SQL에 직접 붙이지 않는다.
  **QA Scenarios**:
  - 로컬 DB에서 브랜드 A와 이름 Hoodie, 태그가 다른 상품을 둔다. `A 후디`는 두 조건을 만족하는 상품만, 분해한 한글과 조합한 한글은 같은 결과를 낸다. 기존 브랜드·이름 일부와 태그 검색도 유지된다.
  - `모자`로 Hat은 나오고 Chat은 안 나온다. 직접 친 `hat`은 Chat에도 맞는다. 비활성 상품·한 조건만 맞는 상품은 제외한다. 실제 로컬 DB에서 결과 id를 대조해 모의 반환값만으로 통과하지 않게 한다. `a_b`·`50%`·`a.*`는 문자 그대로, 9낱말은 통째로 찾고 2자 미만·100자 초과는 조회 0회다.

- [x] T009 [P] A2·A3 검색 창과 결과 0건에서 탐색 경로 제공 — `components/search/SearchOverlay.tsx` `components/search/SearchOverlay.test.tsx` `app/search/SearchContent.tsx` `app/search/SearchLanguage.test.tsx` `category:visual-engineering`
  **Goal**: `npm run test -- SearchOverlay SearchLanguage` 통과. 두 화면에서 같은 세 링크가 열린다.
  **References**:
  - `components/search/SearchOverlay.test.tsx:93`의 링크 이동·닫기 의도와 `app/search/SearchContent.tsx:11`의 입력 전·검색 결과 분기를 유지한다.
  **Must DO**: 가정 10. 고정 인기 검색어·브랜드 두 영역을 제거한다. 기존 `discoveryMessages`와 `sharedMessages`의 한·영 문구로 전체 상품 `/shop`, 카테고리 `/category`, 브랜드 `/brands`를 연결한다. 검색 창과 결과 0건이 같은 링크 목록을 쓰게 한다.
  **Must NOT do**: 새 API·추가 조회·가공한 인기 순위를 넣거나 검색어를 번역하지 않는다.
  **QA Scenarios**:
  - 고정 검색어 기대값을 세 href와 각 클릭 시 닫기 1회로 교체한다. 0건에서도 세 링크를 눌러 목적지를 확인한다.
  - 고정 추천은 없고 빈 입력은 기존 안내, 두 글자 이상 제출은 기존 검색 경로, 결과가 있으면 기존 상품 목록을 보인다.

- [x] T010 [P] A10 리뷰 쓰기 단추에 구매 조건 반영 — `app/api/products/[id]/reviews/route.ts` `app/api/products/[id]/reviews/route.test.ts` `types/index.ts` `components/product/ReviewSection.tsx` `components/product/ReviewSection.test.tsx` `lib/i18n/account-messages.ts` (depends on T002) `category:ultrabrain`
  **Goal**: `npm run test -- reviews/route.test.ts ReviewSection account-messages` 통과. 자격 조회만 실패해도 공개 목록은 200이다.
  **References**:
  - `app/api/products/[id]/reviews/route.ts:60-98,191-192`의 첫 페이지·본인 리뷰와 POST 판정, `lib/reviews.ts:36`의 구매 조회를 쓴다. `types/index.ts:457`의 ReviewListResponse가 응답 계약이다.
  **Must DO**: 가정 11. GET에서 기존 session을 재사용한다. 첫 페이지의 로그인 미작성자에게만 `data.canReview?: boolean`을 담는다. 관리자면 true, 그 외는 `hasPurchasedProduct` 결과다. 자격 조회 예외만 `lib/server-log.ts`와 상수 tag로 기록하고 필드를 생략한다. 정확히 false일 때만 쓰기 단추를 「결제가 끝난 상품만 리뷰를 쓸 수 있습니다」와 영어 대응 문구로 바꾼다.
  **Must NOT do**: 비회원 안내·본인 리뷰 수정/삭제·POST 검사·개인별 캐시 정책을 바꾸지 않는다. 다음 페이지로 첫 판정을 지우거나 다른 회원·상품에 재사용하지 않는다.
  **QA Scenarios**:
  - 결제 완료 회원과 관리자는 쓰기 가능, 미결제 회원은 안내만 보인다. 비회원·기작성자·다음 페이지는 해당 필드와 주문 조회가 없고 관리자도 주문 조회 0회다. 뒤 페이지에 본인 글이 있어도 수정·삭제가 가능하다.
  - 구매 조회 실패 시 상수 tag 로그 1회, 목록 200, 필드 없음, 기존 단추 유지와 미구매 POST 거절을 확인한다. 더 보기 뒤 false가 유지되고 계정 전환 후 새 판정을 쓴다.

**Checkpoint**: Neon이 `npm run test -- lib/products.test.ts search-terms SearchOverlay SearchLanguage DiscoveryLinks reviews/route.test.ts ReviewSection` 통과와 T007~T010의 의도를 대조한다. 검색 결과에서 상품을 열고 로그인해 같은 곳으로 돌아온 뒤 해당 회원의 리뷰 동작을 확인한다.

---

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 주문 계약 |
| T002 | None | 공통 로그인 링크 |
| T003 | None | 독립된 프로필 저장 |
| T004 | None | 서버 판정과 화면 분리 |
| T005 | T001, T004 | 분리한 화면에서 공통 검사 사용 |
| T006 | T002 | 인증 경로가 같은 복귀값 사용 |
| T007 | None | 기존 목록에서 순서만 분리 |
| T008 | T007 | 상품 조회와 시험 파일 공유 |
| T009 | None | 기존 화면 링크만 변경 |
| T010 | T002 | 리뷰 로그인 링크 유지 |

---

## Parallel Execution Graph

```text
Phase 1
├── T001 [P] 주문 계약 (deps: None)
├── T002 [P] 로그인 링크 (deps: None)
├── T003 [P] 이름 갱신 (deps: None)
├── T004 [P] 주문 개폐 (deps: None)
├── T005 배송지 (deps: T001, T004)
└── T006 가입·인증 (deps: T002)

Phase 2 (Phase 1 전체 완료 후)
├── T007 [P] 인기 상품 (deps: None)
├── T008 검색 조건 (deps: T007)
├── T009 [P] 검색 링크 (deps: None)
└── T010 [P] 리뷰 자격 (deps: T002)

Critical Path: T001 → T005 (의존표 기준 동률 중 두 작업을 합치는 경로)
```

---

## Category + Skills

| Task | Category | Category Reason | Skills Included | Skills Omitted (Why) |
|------|----------|----------------|-----------------|----------------------|
| T001 | ultrabrain | 정규화와 재시도 일치 | - | 화면 변경 없음 |
| T002 | ultrabrain | 여덟 경로와 복귀값 | - | 기존 탐색 방식 |
| T003 | ultrabrain | 비동기 실패와 시간 제한 | - | 기존 세션 방식 |
| T004 | ultrabrain | 서버·화면 조건 공유 | - | 새 화면 없음 |
| T005 | ultrabrain | 회원 전환과 입력 수명 | - | 기존 폼 사용 |
| T006 | ultrabrain | 인증 상태와 일회 전달 | - | 기존 인증 방식 |
| T007 | ultrabrain | 캐시와 순서 결합 | - | 기존 조회 방식 |
| T008 | ultrabrain | 다중 조건과 경계 일치 | - | 기존 DB 사용 |
| T009 | visual-engineering | 링크와 빈 결과 배치 | - | 기존 화면 스타일 사용 |
| T010 | ultrabrain | 선택 응답과 실패 분리 | - | 기존 구매 판정 |

---

## Final Verification

- [x] F1. `npx tsc --noEmit`과 `npm run lint`를 각각 실행해 종료 코드 0을 확인한다.
- [x] F2. `npm run test`와 `npm run build`가 각각 종료 코드 0이다. 전화번호 표·같은 재시도 key·주문 개폐 네 조합·실제 화면 격리 시험이 통과한다.
- [x] F3. 수정 전 기록한 11건의 순서를 375px·1280px × 한국어·영어 네 조합에서 다시 누른다. F4~F6에서 시작값·조작·기대 결과를 대조한다.
- [x] F4. 열린 주문에서 비회원 목록·합계와 로그인 확인, 회원의 국내 번호 주문·칸별 안내·초점·수정·400을 본다. 닫힌 주문은 로그인보다 닫힘이 먼저이고 폼·주문 단추·대기 문구가 없다. 진입 뒤 닫힘도 안내한다.
- [x] F5. 가입 규칙·8자리 제출 1회·인증 안내·일회 이메일·새 이름을 확인한다. 여덟 진입점과 가입 경로에서 경로·query가 복원되고 팔로우 성공 뒤 두 숫자가 맞는다.
- [x] F6. 찜 0건과 동률 순서·한영 표시, 후디/hoodie와 제외 상품, 검색 창·0건의 세 링크를 확인한다. 리뷰는 관리자·결제·미결제·비회원·기작성자별로 작성·안내·수정·삭제를 구분한다.
- [x] F7. Neon이 마지막 적대 검증 1회로 회원이 바뀔 때 주문서를 새로 시작하는 것과 로그인으로 넘기는 값을 확인한다. 외부 주소 세 형식은 로그인·가입·Google 가입 뒤 홈으로 간다. 세션 실패·연타·이탈 시 잘못된 이동이 없고 갱신 지연에도 저장은 유지된다. 리뷰 조회 실패 시 목록 200·자격 생략·POST 거절을 확인한다.
- [ ] F8. `git diff --name-only main...HEAD`와 작업 변경분을 범위와 대조한다. 금지 파일·새 의존성·운영 변경이 없고 F1~F7 통과 후 묶음 전체를 한 번만 push하고 PR 하나를 연다.
- [ ] F9. (PR 뒤) `gh pr checks --watch`로 `.github/workflows/ci.yml`의 필수 검사가 모두 통과하는지 확인한다.
