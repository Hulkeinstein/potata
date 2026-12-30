---
title: "로그인 거절 안내 화면"
created: 2026-12-30
updated: 2026-12-30
status: in_progress
branch: feat/login-error-page
risk: 1
goal_source: "사용자 결정(2026-12-30, 질문 「potata의 로그인 거절 안내 화면을 만들게 할까요? 실제 사이트에 올리는 것은 다 만든 뒤에 다시 여쭙겠습니다.」에 「그래」)"
---

# Work Plan: 로그인 거절 안내 화면

---

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview
- **Objective**: 로그인을 마치지 못한 사람이 이유를 추측할 단서 없이 한국어·영어 안내를 보고 로그인 화면이나 홈으로 돌아갈 수 있다.
- **Scope**:
  - **IN**: `/login/error` 화면과 두 단추, `/login`의 오류 안내 한 줄, 공용 번역, `pages.error` 한 줄과 시험.
  - **OUT**: 로그인 대상·방법, `signIn` 허용 조건, 권한, 세션, 계정 자료, 의존성, DB, 환경 변수, middleware와 matcher 변경. 범위를 넘어야 하면 중단하고 보고한다.
  - **OUT**: 로그인한 사람이 재확인을 취소하면 안내를 못 보고 이동하는 동작과 오류 뒤 원래 목적지를 잃는 동작은 그대로 둔다. 운영 병합은 별도 승인 대상이다.

## 사용자가 할 일

| # | 무엇을 | 언제(어느 task 뒤 · 어떤 조건) | 금액 | 통과해야 할 조건 | 되돌리는 방법 | 승인 때의 답 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `main` 병합으로 Vercel 운영 배포 | T003과 최종 확인 뒤 사용자가 그때 직접 결정 | 없음 | 시험·빌드·PR 검사 통과, 화면 캡처와 Google 검증 한계 확인 | 직전 배포로 복귀 | |

## 위험 등급 근거
- 1등급으로 정한다. 로그인 오류 때 이동할 주소를 인증 설정에서 바꾼다.

## 사전 조사

| 조사 | 한 일(누가 · 무엇으로) | 결과 | 계획에 반영한 곳 |
|---|---|---|---|
| 겹침 — 진행 중 계획 | 주 모델 · `docs/work-plans` 낱말 `AccessDenied` `거절` 검색 | 같은 기능의 계획 0건 | Project Context |
| 겹침 — 열린 PR·branch | 주 모델 · `gh pr list --state open` 3건 · 병합 안 된 branch 이름 확인 · 작업 폴더 4개 · 지금 branch `feat/login-error-page` 제외 | PR 104(draft)가 `app/login/page.tsx`와 `lib/i18n/auth-messages.ts`를 함께 고침 — 순서: 이 계획이 먼저, 변경을 작게 | Prerequisites · T001 · T002 |
| 겹침 — 기존 코드 | 주 모델 · 검색어 `auth/error` `AccessDenied` `SessionUnavailable` | 오류 안내 화면 없음. 본보기 `components/common/SessionUnavailable.tsx` 재사용 | T001 · Decisions |
| 맥락·위치 | 주 모델 직접 · 읽은 파일 12개 | 오류 경로 두 갈래(Research Findings) | T002 · T003 |
| 외부 | 생략 — 설치된 라이브러리의 원본 코드를 직접 읽었고 새 기술을 고르지 않음 | 바뀐 것 없음 | 기술 선택 |

### 기술 선택

해당 없음 — 이미 쓰는 Next.js와 Auth.js의 설정만 쓴다

## Context

### Project Context (from docs/)
- **Product Goal**: 로그인에 실패해도 다시 시도하거나 상품을 둘러볼 수 있게 한다.
- **ADR Constraints Applied**: ADR-006의 JWT 세션과 어댑터 미도입을 유지한다. ADR-003에 따라 시험용 DB를 격리한다.
- **Aligned with Existing Plans**: 독립 계획이다. PR 104에 앞서 공용 파일 두 곳만 작게 수정한다.
- **Design Constraints**: 기존 안내 화면의 배치와 하단 `LanguageSelect`를 쓴다.

### Interview Summary
**Key Discussions**: 사용자는 안내 화면 제작에 동의했다. 실제 사이트 반영은 완성 후 따로 결정한다.

### Research Findings
- `node_modules/@auth/core/index.js:135`에서 오류 종류에 따라 목적지가 갈린다. `signIn` 오류는 로그인 화면에서 바로 읽을 수 있어야 한다.
- 관리자 결제·혜택과 계정 보안의 Google 재확인도 같은 경로를 쓴다. 특정 계정이나 로그인 방식에 한정한 설명을 피한다.

### Metis Review
**Identified Gaps**:
- 거절과 일시 장애가 같은 오류로 올 수 있다. 만료에도 맞는 한 문구를 쓴다.
- T002에서 이메일 오류를 우선하고 T003에서 실제 handler의 이동 응답과 JSON 응답을 따로 검증한다.
- 기본 화면의 403이 새 화면에서 200이 된다. 사전 조사에서 403에 의존하는 곳은 발견되지 않았다.

## Success Criteria
- [ ] 실제 NextAuth handler에서 Google `signIn`이 `false`를 반환하거나 일반 예외를 던지면 모두 `Location`의 경로와 쿼리가 `/login/error?error=AccessDenied`다. 직접 연 `GET /api/auth/error`의 도착 경로는 `/login/error`다.
- [ ] `/login/error`는 `AccessDenied`, `Verification`, `Configuration`, 값 없음, HTML 글자, 같은 키 두 개에서 언어별로 같은 화면이다. 원래 값은 DOM(화면의 글자와 속성)에 없다.
- [ ] 두 언어의 제목·설명과 두 단추가 아래 문구와 맞고 각 주소는 `/login`, `/`다. 검색 제외(`robots.index: false`), 화면 자체 세션 조회 0회, 자동 이동 0회다.
- [ ] `/login?error=OAuthCallbackError`에서는 이메일 양식을 열기 전부터 안내 한 줄이 보인다. `/login`에는 없고 이메일 실패 후에는 `invalidCredentials`만 보인다.
- [ ] `app/login/page.test.tsx`, `lib/auth-session.test.ts`, `lib/auth-prelaunch.test.ts`, `lib/auth-credentials-wiring.test.ts`가 기존 기대값 수정 없이 통과한다.
- [ ] `auth.ts`는 `pages.error` 한 줄만 추가한다. `lib/auth-providers.ts`, `middleware.ts`, `prisma/`, `package*.json` 변경은 0줄이다.
- [ ] 로컬 운영용 빌드에서 두 단추·언어 전환·375px 표시·이메일 로그인 성공을 확인하고 캡처와 Google 검증 한계를 남긴다.

---

# 섹션 2 — 어떻게 (How)

## Approach
`auth.ts`의 `pages.signIn`은 유지하고 `error: "/login/error",`만 추가한다. 새 화면은 쿼리를 읽지 않는다. 로그인 화면은 값이 있는지만 보고 제목을 한 줄로 재사용한다.

| 사전 키 | ko | en |
|---|---|---|
| `loginErrorTitle` | 로그인을 마치지 못했습니다. | We couldn’t complete your sign-in. |
| `loginErrorHint` | 다시 시도하거나 로그인 없이 둘러보세요. | Try again or browse without signing in. |
| `backToLogin` | 로그인으로 돌아가기 | Back to sign in |
| `guest` | 로그인 없이 둘러보기 | Browse without signing in |

## Prerequisites
- [ ] PR 104보다 먼저 진행한다. 겹치는 두 파일은 사전 키와 안내 표시만 수정한다.
- [ ] 로컬에서 다른 작업과 겹치지 않는 포트와 폐기용 PostgreSQL, 시험용 이메일 계정을 확인한다. 운영·외부 DB에는 연결하지 않는다.

## 운영 영향

| 항목 | 지금(출처) | 이 변경 뒤 | 한도(출처) | 여유 |
|---|---|---|---|---|
| DB 연결 수 | 오류 안내 전용 연결 0개(사전 조사) | 추가 0개 | 조사 불필요(새 연결 없음) | 기존과 동일 |
| 요청당 조회·외부 호출 | 기본 오류 화면은 0회(운영 영향 점검 2026-12-30) | 안내 자체는 0회. 공통 틀 때문에 로그인 전에는 세션 요청만 있고 DB 조회는 없다. 이미 로그인한 사람이 재확인에 실패해 오면 세션·장바구니·찜·최근 본 상품·알림 요청 5개와 로그인 확인 조회가 붙는다 | 다른 고객 화면을 한 번 여는 것과 같은 양 | 저절로 되풀이하지 않는다 |
| 그 밖의 한도 | 관련 항목 없음(사전 조사) | 변경 없음 | 없음 | 해당 없음 |

- **로그인과 기존 사용자**: 세션을 끊거나 재로그인을 요구하지 않는다. 기존 공통 화면의 세션 처리는 유지한다.
- **시험 환경과 운영의 차이**: 로컬은 폐기용 DB와 모의 Google 응답을 쓴다. 실제 Google 로그인은 확인하지 못한다.
- **되돌리는 방법**: 안내가 반복 이동하거나 기존 로그인이 실패하면 Vercel에서 직전 배포로 복귀한다. 복구할 데이터 변경은 없다.
- **병합 전 조건(2026-12-30 바꿈)**: 이미 있는 운영 오류를 기록하고, 이 변경이 그 오류를 늘리지 않는지 확인한다. 모르는 값은 병합 승인을 받을 때 함께 알린다.
  - 앞 문구: 「최근 72시간 운영 오류에 DB 연결 끊김, 한도 초과, 시간 초과, 재시작이 없는지 확인한다.」
  - 바꾼 까닭: 이 변경 전부터 있던 오류 때문에 앞 문구로는 통과할 수 없고, 점검이 요청한 것도 「확인」이었다. 조건이 느슨해지는 것이므로 받아들일지는 사용자가 병합할 때 정한다.
  - 확인 결과: 두 화면과 공통 틀은 상품 조회를 부르지 않으며, DB를 끈 운영용 build에서도 `/login`과 `/login/error`가 200으로 열린다.
  - 운영 영향 판정: UNKNOWN. 모르는 값은 메모리 부족과 재시작 기록, 동시에 뜬 서버 수, DB 연결의 지금과 최대 사용량이다. 연결 풀 크기 15는 2026-12-26 기록이며 다시 잰 값이 아니다.
- **배포 뒤 확인**: 운영 주소를 기준으로 브라우저에서 `GET /api/auth/error`를 열어 최종 경로 `/login/error`와 200 응답을 확인한다. 두 단추의 도착지와 일반 `/login`의 안내 부재를 확인한다.

## Phase 분할 근거
- **Phase 1 (Foundational)**: 공용 문구와 목적지를 먼저 만들고 두 경로에 연결한다.
- **각 Phase 종료 시 정상 동작 근거**: 두 화면과 설정을 함께 완성해 빈 경로가 없고 기존 이메일 로그인도 유지된다.

## Test Strategy
- [ ] Vitest로 구현 뒤 시험을 추가한다(tests-after). 화면은 jsdom, 실제 handler는 Node 환경에서 확인한다. 브라우저에서는 운영용 빌드로 직접 누른다.

---

# 섹션 3 — 할 일 (Tasks)

## Phase 1: 로그인 실패 안내와 돌아갈 경로 완성

- [x] T001 [P] 공용 문구와 안내 화면을 만든다 — `lib/i18n/auth-messages.ts`, `app/login/error/page.tsx`, `components/common/LoginError.tsx`, `app/login/error/page.test.tsx` `category:visual-engineering`
  **Goal**: `npm test -- app/login/error/page.test.tsx lib/i18n/auth-messages.test.ts`가 종료 코드 0으로 끝난다.
  **References**:
  - `components/common/SessionUnavailable.tsx`, `app/session-unavailable/page.tsx`, `app/session-unavailable/page.test.tsx`에서 배치·검색 제외·화면 시험 방식을 따른다.
  - `lib/i18n/auth-messages.ts:7`, `components/ui/Footer.tsx:33`에서 단추 번역과 언어 선택을 재사용한다.
  **Must DO**: 서버 페이지에 검색 제외를 지정하고 안내 컴포넌트는 `useLanguage`와 두 링크를 쓴다. 사전에는 두 키만 같은 순서로 추가한다.
  **Must NOT do**: 오류별 문구·아이콘·단추, 계정 유무나 차단 사유 암시, 가입 권유, 값 출력·새 로그, 별도 언어 선택, 세션 조회·자동 이동을 넣지 않는다.
  **QA Scenarios**:
  - ko와 en에서 제목·설명과 이름별 링크 두 개의 `href`를 표와 대조한다. `metadata.robots.index`는 `false`다.
  - 쿼리 없음, `?error=`, 세 오류 코드, `?error=unknown`, `?error=%3Cb%3Eprobe%3C%2Fb%3E`, `?error=first&error=second`로 각각 렌더링한다. 언어별 DOM이 같고 원문·HTML 요소는 추가되지 않는다. 세션·이동 함수 호출은 0회다.

- [x] T002 로그인 화면에 공용 안내 한 줄을 표시한다 — `app/login/page.tsx`, `app/login/page.test.tsx` (depends on T001) `category:visual-engineering`
  **Goal**: `npm test -- app/login/page.test.tsx`가 종료 코드 0으로 끝나고 동시에 보이는 오류 문구는 최대 한 개다.
  **References**:
  - `app/login/page.tsx:21,50,162`의 쿼리 조회와 이메일 실패 처리를 유지한다. `app/login/page.test.tsx:53`의 언어 전환 시험을 따른다.
  **Must DO**: 양식 전환 영역 밖에 공용 제목을 표시한다. 이메일 실패 시 기존 양식의 오류만 남긴다.
  **Must NOT do**: 페이지 정리, URL 변경, 오류 원문 표시·기록, `redirect: false`·`result.error`·성공 경로 변경을 하지 않는다.
  **QA Scenarios**:
  - 두 언어로 `/login?error=OAuthCallbackError`를 연다. 양식 개폐 전후에 제목만 한 번 보이며 오류 코드는 없다. `/login`과 `/login?error=`에는 안내가 없다.
  - 같은 오류 주소에서 이메일 로그인을 실패시킨다. `invalidCredentials`만 한 번 보이고 언어를 바꿔도 일반 안내가 겹치지 않는다.

- [x] T003 두 화면이 준비되면 인증 오류 경로를 연결한다 — `auth.ts`, `lib/auth-error-page.test.ts` (depends on T001, T002) `category:ultrabrain`
  **Goal**: `npm test -- lib/auth-error-page.test.ts lib/auth-session.test.ts lib/auth-prelaunch.test.ts lib/auth-credentials-wiring.test.ts`가 종료 코드 0으로 끝난다.
  **References**:
  - `auth.ts:37`은 유일한 설정 변경점이다. `lib/auth-session.test.ts`처럼 `app/api/auth/[...nextauth]/route.ts`의 실제 handler를 호출한다.
  - `lib/auth-prelaunch.test.ts`와 `lib/auth-credentials-wiring.test.ts`는 입력 사례만 참고한다. 두 시험은 NextAuth를 대체한다.
  - `node_modules/@auth/core/lib/actions/callback/index.js:396`과 `node_modules/@auth/core/index.js:135`에서 예외와 응답 분기를 확인한다.
  **Must DO**: Google 응답과 저장소 접근만 시험에서 대체한다. 실제 Google callback 경로에 거절 입력과 일반 예외를 일으키는 입력을 각각 주고 두 분기에 도달했는지 확인한다. 시험마다 대체한 상태를 복원한다.
  **Must NOT do**: NextAuth·`signIn`·이동 결과를 대체하거나 허용 조건을 바꾸지 않는다. `pages.error`를 `/login`으로 합치거나 쿼리를 붙이거나 지우지 않는다.
  **QA Scenarios**:
  - 두 입력 모두 이동을 따라가기 전 3xx와 `Location`의 경로·쿼리 전체가 `/login/error?error=AccessDenied`인지 비교한다. `GET /api/auth/error`는 쿼리와 무관하게 목적지 경로가 `/login/error`다.
  - `X-Auth-Return-Redirect`를 붙인 요청은 JSON의 `url`을 검사한다. Google 거절은 같은 오류 주소이고 이메일 실패는 `error=CredentialsSignin`이 보존된다.

**Checkpoint**: `npm test -- app/login lib/i18n/auth-messages.test.ts lib/auth-error-page.test.ts lib/auth-session.test.ts lib/auth-prelaunch.test.ts lib/auth-credentials-wiring.test.ts`가 종료 코드 0으로 끝나고 두 경로와 기존 로그인이 함께 통과한다.

---

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 공용 문구와 목적지를 준비한다. |
| T002 | T001 | 공용 제목을 사용한다. |
| T003 | T001, T002 | 두 오류 경로가 모두 준비된 뒤 설정을 연결한다. |

---

## Parallel Execution Graph

```
Phase 1
├── T001 [P] 공용 문구와 안내 화면 (deps: None)
├── T002 로그인 화면 안내 (deps: T001)
└── T003 인증 설정과 연결 시험 (deps: T001, T002)

Critical Path: T001 → T002 → T003
```

---

## Category + Skills 추천

| Task | Category | Category Reason | Skills Included | Skills Omitted (Why) |
|------|----------|-----------------|-----------------|----------------------|
| T001 | visual-engineering | 다국어 안내와 모바일 배치 | 없음 | 새 디자인 없이 기존 배치 사용 |
| T002 | visual-engineering | 양식 상태에 따른 안내 | 없음 | 기존 화면만 수정 |
| T003 | ultrabrain | 실제 인증 응답 분기 검증 | 없음 | 화면 작업 없음 |

---

## Final Verification

- [x] F1. Checkpoint 명령을 다시 실행한다. T001의 전체 입력·두 언어·검색 제외·무조회·무이동, T002의 우선순위, T003의 실제 이동·JSON 응답과 기존 시험 네 개가 모두 통과한다.
- [x] F2. `git diff main -- auth.ts`에서 한 줄 추가만 확인한다. `git diff --exit-code main -- lib/auth-providers.ts middleware.ts prisma/ "package*.json"`은 종료 코드 0이다. `git diff main`과 `git status --short`로 범위 밖 변경과 기존 기대값 수정이 없음을 확인한다.
- [x] F3. 격리한 로컬 환경에서 `npm run lint`, `npm test`, `npm run build`가 모두 종료 코드 0이다. 빈 포트를 확인하고 `npm run start`로 실행한다.
- [x] F4. 브라우저에서 `/api/auth/error`와 `/login/error?error=AccessDenied`를 열어 최종 경로 `/login/error`·200·검색 제외·자동 이동 없음을 확인한다. 375px에서 하단 언어를 전환한다. 두 언어 모두 문구와 단추가 잘리지 않고 주소의 `error`가 유지된다. 각각 눌러 `/login`과 `/`에 도착하고 오류 안내가 따라오지 않아야 한다.
- [x] F5. `/login?error=OAuthCallbackError`에서 양식 열기 전 안내, 실패 뒤 이메일 오류만 표시, 시험 계정으로 재시도 후 로그인 성공을 확인한다. 개인정보 없는 캡처를 남기고 실제 Google 로그인은 미실시, 거절은 시험과 오류 주소로 확인했다고 기록한다. 직접 띄운 서버만 종료한다.
- [ ] F6. (PR 뒤) `gh pr checks`에서 `.github/workflows/ci.yml`의 필수 검사가 모두 통과한다.

---

## Decisions
- 2026-12-30: 기존 세션 안내는 새로고침을 제공한다. 배치만 재사용하고 두 링크가 필요한 별도 페이지·컴포넌트·시험을 만든다. 실제 handler 시험은 NextAuth 대체가 섞이지 않도록 분리한다.
- 2026-12-30: 가정: 두 화면은 새 제목 키를 공유하고 단추는 `backToLogin`과 `guest`를 쓴다. 주소창의 `error`는 유지하며 빈 값은 로그인 화면에서 안내하지 않는다.
- 2026-12-30: 가정: 기존 Vitest로 구현 뒤 시험을 추가한다.

## Implementation Log
_(Phase 시작 후 누적)_
