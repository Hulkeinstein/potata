---
title: "관찰성 개선 — 서버 오류 기록 보강과 운영 화면 소규모 개선"
created: 2026-12-16
updated: 2026-12-17
status: approved
risk: 1
goal_source: "docs/work-plans/roadmap.md 실행 백로그 #11 운영 관찰성·정책 보완 + 2026-12-16 사용자 선택(오류 기록 개선 plan·운영 화면 소규모 개선)"
roadmap_refs: ["roadmap#11"]
---

# Work Plan: 관찰성 개선 — 서버 오류 기록 보강과 운영 화면 소규모 개선

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview

- **Objective**: 서버 오류가 날 때 운영자가 "어느 기능에서 어떤 종류의 오류가 났는지"를 개인정보·비밀값 없이 서버 로그에서 바로 알 수 있고, 관리자 화면에서 오래 기다린 문의와 데이터 조회 시각을 놓치지 않게 한다.
- **Scope**:
  - **IN**
    - 안전 로그 헬퍼 1개와 테스트. 기록 필드는 사용자 결정(2026-12-16)대로 **오류 종류(`name`)와 오류 코드(`code`)만** 남긴다. 오류 문장(`message`)·stack·입력값·요청 헤더는 남기지 않는다.
    - `app/api` route의 catch 본문 교체: 태그만 남는 11개 route 14곳 + error 객체를 통째로 남기는 31개 route + try-on 1개 + `error.name`만 남기는 catalog image 1개 + `lib/email.ts` 2곳.
    - 조용히 삼키는 실패에 warn 로그 추가: Storage 정리 실패를 무시하는 `.catch(() => {})` 6곳(보상 삭제 4: `admin/products`·`ootd`·`reviews` 2곳 / 커밋 후 이전 이미지 정리 2: `reviews` 2곳), `/admin/operations` 조회 실패, avatar 이미지 처리 실패.
    - 예약 만료 job의 성공 결과(처리·해제 건수) 로그.
    - `instrumentation.ts`의 `onRequestError` — route가 잡지 못한 오류를 같은 안전 필드로 기록. 새 의존성 없음.
    - `app/global-error.tsx` 추가, `app/admin/error.tsx`·`app/error.tsx`가 digest(서버 로그 대조용 값)를 보여 주게 보강.
    - 5xx 응답의 설정 힌트 문구 2곳과 공통 문구 직접 기재 8곳을 `INTERNAL_ERROR_MESSAGE`로 통일.
    - 관리자 Q&A inbox: 미답변 필터에서 오래된 순 정렬과 경과일 표시.
    - `/admin`·`/admin/operations`에 데이터 조회 시각 표시.
    - 저재고 기준(1~3개) 상수 하나로 통합 — 동작 변경 없음.
    - smoke 스크립트 요청 timeout.
  - **OUT**
    - Sentry·OpenTelemetry·log drain·uptime 모니터 등 외부 서비스와 `package.json` 의존성 추가(결정 대기).
    - request/correlation ID 도입, 로그 형식 전면 JSON화(별도 판단).
    - `middleware.ts` → `proxy.ts` 이름 변경(Next 16 deprecated 대응은 별도 작업).
    - Prisma schema·migration 변경, 알림(push)·메일 발송, 운영 어시스턴트 범위 확장(주문·결제 신호), SLA 기준값 강조.
    - 운영 DB·Vercel 설정·배포.

## 위험 등급 근거

- risk 1: 운영 로그에 남는 필드를 바꾸는 작업이라 개인정보·비밀값 유출 방지가 핵심이다(보안 행). 피해는 로그 내용에 머물고 코드 되돌리기로 복구된다. 사용자 데이터·돈·외부 발송은 건드리지 않는다.

## Success Criteria

- [x] `app/`·`lib/`와 루트 서버 파일(`instrumentation.ts`·`auth.ts`·`middleware.ts`)의 `console.error/warn` 호출 중 error 객체나 그 멤버(`.message`·`.error` 등)·`String(error)`를 헬퍼 밖에서 넘기는 곳이 0개다 — 확인: 정적 검사 테스트(아래 T003)
- [x] 헬퍼는 `name`과 형식이 맞는 코드만 출력하고, 이메일·비밀번호·토큰·연결 문자열이 든 오류를 넣어도 출력에 나오지 않는다. 숫자로 시작하는 SQLSTATE(`23505` 등)는 출력된다 — 확인: 단위 테스트
- [x] 5xx 문구 통일(T007) 후 해당 응답 본문 error가 `INTERNAL_ERROR_MESSAGE`와 같고 status는 이전과 같다 — 확인: route 단위 테스트(기존 문구 기대값 갱신)
- [x] 태그만 남던 주문·결제·관리자 catalog route가 오류 종류와 코드를 남긴다 — 확인: route 단위 테스트
- [x] 조용히 삼키던 8곳이 warn 로그를 남기고, 사용자 응답은 이전과 같다 — 확인: 단위 테스트
- [x] route가 잡지 못한 오류가 `onRequestError`에서 routePath·routeType·method·digest와 안전 필드로 기록된다 — 확인: 단위 테스트
- [x] 관리자·고객 오류 화면이 production에서도 digest를 보여 준다 — 확인: 컴포넌트 테스트
- [x] 미답변 Q&A가 오래된 순으로 나오고 경과일이 보인다 — 확인: 단위 테스트 + 로컬 화면 확인
- [x] 타입 검사·lint(오류 0)·전체 테스트·production build가 통과한다 — 확인: 직접 실행

---

# 섹션 2 — 어떻게 (How)

## Approach

- **헬퍼 `lib/server-log.ts`**: `logServerError(tag, error, extra?)`와 `logServerWarn(tag, error, extra?)`. 출력은 `console.error(tag, { name, code, ...extra })` 한 줄이다.
  - `name`: `error instanceof Error`면 `error.name`, 아니면 `typeof error`.
  - 코드 추출 순서(설치된 `@prisma/client-runtime-utils`·`@prisma/driver-adapter-utils` 타입 기준, 2026-12-16 확인):
    1. `error.code` — `PrismaClientKnownRequestError`의 P-code(`P2002`·`P1001`·`P2010`·`P2039`), Node errno(`ECONNREFUSED`).
    2. `error.errorCode` — `PrismaClientInitializationError`(DB 연결 실패 `P1001` 등).
    3. `error.meta.driverAdapterError`가 `Error`일 때만 그 `.cause.originalCode`를 별도 필드 `dbCode`로 남긴다(PostgreSQL SQLSTATE, 예: `23505`).
    4. 변환되지 않은 raw `DriverAdapterError`(`name === "DriverAdapterError"`)면 `cause.originalCode`를 `dbCode`로, `cause.kind`가 `^[A-Za-z]{1,40}$`이면 `kind`로 남긴다.
  - 코드 형식은 `^[A-Z0-9][A-Z0-9_]{1,31}$`(숫자로 시작하는 SQLSTATE 허용)에 맞을 때만 쓴다. 코드 자리에 문장이 들어와도 새지 않게 하기 위해서다.
  - **절대 출력하지 않는 값**: `message`, `stack`, `meta` 전체, `cause.cause`(자유 문장), `originalMessage`, `detail`, `hint`. 이 값들에는 `Key (email)=(...)` 같은 실제 데이터가 들어갈 수 있다.
  - `extra`: 숫자·boolean·짧은 상수 문자열만 받는 타입으로 제한한다(예: `processed: 3`, `status: 401`).
  - try-on의 Replicate 오류는 지금 `name/message/status`를 남긴다. 결정에 따라 `message`를 빼고 `status`(숫자)는 `extra`로 남긴다.
  - **메일**: Resend 오류는 `Error`가 아닌 plain object(`{ name: "validation_error" 같은 소문자, message, statusCode }`)다. `lib/email.ts`는 실패 결과에 안전한 사유 상수(`EMAIL_FROM_MISSING`·`RESEND_API_KEY_MISSING`·`RESEND_<name 대문자>`·`EMAIL_EXCEPTION`)를 담고 `statusCode`는 `extra` 숫자로 남긴다. signup·resend route는 `emailResult.error` 문자열(sandbox에서는 소유자 이메일이 섞일 수 있음, `app/api/auth/resend/route.test.ts`가 현재 그 형태를 고정) 대신 이 사유를 code로 기록한다.
- **route 교체**: catch 본문의 로그 한 줄만 바꾼다. 응답 status·route 구조는 바꾸지 않는다(AGENTS.md "app/api 구조 변경 Ask First"에 해당하지 않게 한다). 응답 문구는 T007의 5xx 문구 통일만 예외로 바꾸고 status는 유지한다. 기존 태그 문자열은 그대로 둔다.
- **재발 방지 검사**: `lib/server-log.static.test.ts`가 `app/`·`lib/`와 루트 서버 파일(`instrumentation.ts`·`auth.ts`·`middleware.ts`)의 테스트 아닌 파일에서 `console.error(`·`console.warn(` 호출의 인자를 본다. 헬퍼 밖에서 error 변수나 그 멤버(`.message`·`.error` 등)·`String(error)`를 넘기는 호출을 실패로 잡는다. `String(error.digest)`만 허용한다. 브라우저 쪽 파일(`"use client"`)은 제외한다. 소스에 문자열이 있는지만 보지 않고, devDependency인 `typescript` compiler API로 **호출 인자 AST**를 본다(새 의존성 없음, 파일 순회 선례 = `app/admin/dynamic-rendering.test.ts`).
- **`instrumentation.ts`**: `export async function onRequestError(error, request, context)`에서 헬퍼를 호출한다. `request.headers`·query는 남기지 않는다. 타입은 설치된 `node_modules/next/dist/server/instrumentation/types.d.ts`를 따른다(`renderType` 없음, `renderSource` 선택). Node·Edge 두 runtime에서 돌므로 Node 전용 API를 쓰지 않는다. 이 hook은 route가 스스로 catch한 오류는 받지 못하므로 route 교체와 함께 둔다.
- **오류 화면**: Next 문서(`error.md`)대로 `global-error.tsx`는 자체 `<html><body>`를 갖는다. digest는 사용자에게 "문의 시 알려 주세요" 문구와 함께 보여 준다. digest는 해시라 개인정보가 아니다.
- **Q&A**: `status=unanswered`일 때만 `orderBy: { createdAt: "asc" }`. 경과일은 `createdAt` 기준 표시만 한다(강조 기준값은 SLA 결정 대기).
- **조회 시각**: `OperationsIssueList`(server component, `/admin`과 `/admin/operations` 공용)에 선택 prop `now?: Date`(기본값 `new Date()`)를 두고, 이슈가 없을 때의 빈 상태와 일반 목록 두 분기 모두에 Asia/Dubai 조회 시각을 표시한다. 공용 컴포넌트에서만 표시하므로 page 파일에는 시각을 따로 넣지 않는다. `/admin/operations`의 오류 상태에서는 목록이 렌더되지 않아 시각도 보이지 않는다(의도).
- **저재고 상수**: `LOW_STOCK_MIN = 1`, `LOW_STOCK_MAX = 3`을 한곳에 두고 `lib/admin-dashboard.ts`·`lib/admin-inventory.ts`·`lib/operations-assistant.ts`·`app/admin/page.tsx` 문구·`AdminInventoryAdjustmentPanel` 판정이 참조한다. 수동 품절 포함 여부의 기존 차이는 그대로 둔다.
- **smoke timeout**: 요청마다 `AbortSignal.timeout(10_000)`. timeout은 기존 "요청 실패" FAIL로 기록된다.

## Prerequisites

- [x] 이 plan 사용자 승인(risk 1 → 사람 승인)
- [x] 이 plan과 `operations-runbook.md`를 담은 문서 정합 PR(`docs/ops-observability-alignment`)이 main에 병합된 뒤 시작한다(T002가 runbook을 고친다)
- [ ] 코딩 직전 각 task 대상 줄을 `git grep -n`으로 다시 확인(조사 시점 2026-12-16, main `0c0a85e`)
- [ ] 각 PR은 최신 main에서 feature branch로 만든다

## Phase 분할 불변식

1. Phase 1 = 헬퍼와 재발 방지 검사 — Phase 2 전부가 이를 쓴다.
2. 각 Phase가 끝나면 테스트·build가 통과하는 상태다.
3. Phase 3은 템플릿 불변식 1(Phase 1 = 뒤 Phase 전부의 선행물)의 예외다. Phase 1·2에 의존하지 않고 파일도 겹치지 않는 독립 증분이라 별도 PR(PR-B)로 낸다.

## Test Strategy

- [x] 헬퍼: 이메일·비밀번호·`postgresql://` 연결 문자열·Bearer 토큰이 든 `message`, 이상한 `code`(문장·소문자·너무 긴 값), 원시값·`null` 오류 입력에서 출력 고정. 추가 입력 4종: 숫자로 시작하는 SQLSTATE(`23505`·`57P01`·`53300`) 출력, `PrismaClientInitializationError`(`errorCode`), `P2039` + `meta.driverAdapterError`(`originalCode` `23505`, `originalMessage`에 이메일 포함 → 이메일 미출력), raw `DriverAdapterError`(`kind`)
- [x] route: 기존 테스트의 `console.error` spy 기대값을 새 형식으로 갱신. 태그만 남던 대표 route 3개(orders POST, payment, expire job)에 코드 출력 테스트 추가
- [x] 정적 검사: 위반 예시 문자열을 넣은 fixture로 검사가 실제로 잡는지 확인(검사 자체의 이빨 확인)
- [x] 화면: Q&A 정렬은 `lib/admin-questions` 단위 테스트, 경과일·조회 시각은 컴포넌트 테스트, 로컬 화면 확인은 dev server 기동 승인 후
- [x] 전체: `npx tsc --noEmit`, `npm run lint`, `npm run test`, `npm run build`

---

# 섹션 3 — 할 일 (Tasks)

## Phase 1: 안전 로그 헬퍼와 재발 방지 검사

- [x] T001 [P] 안전 로그 헬퍼와 단위 테스트(Prisma 7 오류 모양 확인 포함) — `lib/server-log.ts`, `lib/server-log.test.ts` `category:quick`
- [x] T002 [P] 헬퍼 사용 규칙 1단락(무엇을 남기고 무엇을 남기지 않는지) — `docs/work-plans/operations-runbook.md` `category:writing`
- [x] T003 서버 로그 인자 정적 검사 테스트와 위반 fixture — `lib/server-log.static.test.ts` (depends on T001) `category:quick`

**Checkpoint**: `npx vitest run lib/server-log` 통과. T003은 아직 남은 위반 목록을 출력하며, Phase 2 완료 전까지 `it.todo`가 아닌 "허용 목록(현재 위반 파일)"으로 통과시키고 Phase 2에서 목록을 0으로 줄인다. T003이 출력한 위반 파일을 T004~T009 파일 집합과 대조하고, 범위 밖 파일이 있으면 T005 대상에 추가하거나 plan을 갱신한 뒤 Phase 2를 시작한다.

## Phase 2: route·boundary·instrumentation 적용

- [x] T004 [P] 태그만 남는 주문·결제·결제 검토·관리자 catalog route 14곳 교체, expire job 성공 건수 로그 — `app/api/orders/**`, `app/api/admin/payment-reviews/**`, `app/api/admin/catalog/route.ts`, `app/api/admin/catalog/status/route.ts`, `app/api/admin/catalog/[id]/status/route.ts` (depends on T001) `category:quick`
- [x] T005 [P] error 객체를 통째로 남기는 31개 route, try-on, catalog image 2곳, `lib/email.ts` 사유 상수와 signup·resend 호출부 교체 — T004에 없는 `app/api/**/route.ts`, `app/api/admin/catalog/[id]/image/route.ts`, `lib/email.ts` (depends on T001) `category:quick`
- [x] T006 Storage 정리 실패 6곳(태그 구분: 보상 삭제 4 = `compensation cleanup`, 커밋 후 정리 2 = `post-commit cleanup`)·avatar 이미지 처리 실패에 warn 추가 — `app/api/admin/products/route.ts`, `app/api/ootd/route.ts`, `app/api/products/[id]/reviews/route.ts`, `app/api/users/me/avatar/route.ts` (depends on T005) `category:quick`
- [x] T007 5xx 설정 힌트 2곳·공통 문구 직접 기재 8곳을 `INTERNAL_ERROR_MESSAGE`로 통일 — `app/api/try-on/route.ts`, `app/api/users/me/avatar/route.ts`, `app/api/notifications/**`, `app/api/ootd/[id]/**`, `app/api/users/me/posts/route.ts` (depends on T006) `category:quick`
- [x] T008 [P] `onRequestError` 추가와 테스트 — `instrumentation.ts`, `instrumentation.test.ts` (depends on T001) `category:quick`
- [x] T009 [P] `global-error.tsx` 추가, admin·고객 오류 화면 digest 표시·로그, `/admin/operations` 조회 실패 로그 — `app/global-error.tsx`, `app/error.tsx`, `app/admin/error.tsx`, `app/admin/operations/page.tsx` (depends on T001) `category:visual-engineering`
- [x] T010 정적 검사 허용 목록을 0으로 줄이고 고정 — `lib/server-log.static.test.ts` (depends on T004, T005, T006, T007, T008, T009) `category:quick`

> T006의 4개 파일(admin/products·ootd·reviews·avatar)은 모두 T005가 바꾸는 파일이다. T007의 파일(try-on·avatar·notifications 2개·ootd/[id] 4개·users/me/posts)도 모두 T005 대상이고 avatar는 T006과도 겹친다. 그래서 T005 → T006 → T007은 순차다(T006·T007은 `[P]` 없음). T005의 `[P]`는 T004·T008·T009와 병렬이라는 뜻이다.

**Checkpoint**: `npm run test` 전체 통과, T003 정적 검사 위반 0, `npx tsc --noEmit`·`npm run lint` 오류 0, `npm run build` 성공.

## Phase 3: 운영 화면 소규모 개선

- [x] T011 [P] 미답변 Q&A 오래된 순 정렬과 경과일 표시 — `lib/admin-questions.ts`, `components/admin/AdminQuestionsInbox.tsx`, 관련 test `category:visual-engineering`
- [x] T012 [P] `/admin`·`/admin/operations` 공용 목록에 조회 시각 표시(`now?` prop, 빈 상태·일반 목록 두 분기) — `components/admin/OperationsIssueList.tsx`, `components/admin/OperationsIssueList.test.tsx` `category:visual-engineering`
- [x] T013 [P] 저재고 기준 상수 통합 — `lib/inventory-thresholds.ts`(신규), `lib/admin-dashboard.ts`, `lib/admin-inventory.ts`, `lib/operations-assistant.ts`, `app/admin/page.tsx`, `components/admin/AdminInventoryAdjustmentPanel.tsx` `category:quick`
- [x] T014 [P] smoke 요청 timeout과 timeout FAIL 테스트 — `scripts/smoke.ts`, `scripts/smoke.test.ts` `category:quick`

> T012는 공용 컴포넌트만 바꾸고 page 파일은 건드리지 않는다. 그래서 `app/admin/page.tsx`를 바꾸는 T013, `/admin/operations` 페이지를 바꾸는 T009와 파일이 겹치지 않는다.

**Checkpoint**: 관련 단위 테스트와 전체 테스트 통과. 로컬 화면 확인(dev server 기동 승인 후)에서 미답변 문의가 오래된 순으로 보인다.

---

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 시작점 — 모든 로그 교체가 쓰는 헬퍼 |
| T002 | None | 문서만 — 헬퍼 계약을 runbook에 포인터로 남긴다 |
| T003 | T001 | 헬퍼 이름을 알아야 헬퍼 밖 호출을 구분한다 |
| T004 | T001 | 헬퍼 사용 |
| T005 | T001 | 헬퍼 사용 |
| T006 | T005 | 같은 파일 4개 전부(admin/products·ootd·reviews·avatar)를 T005가 먼저 바꾼다 |
| T007 | T006 | 같은 파일(avatar는 T006, 나머지는 T005가 먼저 바꾼다) |
| T008 | T001 | 헬퍼 사용 |
| T009 | T001 | 헬퍼 사용 |
| T010 | T004, T005, T006, T007, T008, T009 | 모든 교체가 끝나야 허용 목록을 0으로 만든다 |
| T011 | None | Phase 1·2와 파일이 겹치지 않는다 |
| T012 | None | Phase 1·2와 파일이 겹치지 않는다 |
| T013 | None | T012와 파일이 겹치지 않는다(T012는 공용 컴포넌트만 바꾼다) |
| T014 | None | 독립 스크립트 |

---

## Parallel Execution Graph

```
Phase 1:
├── T001: 안전 로그 헬퍼 (deps: 없음)                → [P]
├── T002: runbook 헬퍼 규칙 (deps: 없음)             → [P]
└── T003: 정적 검사 (deps: T001)                     → 순차

Phase 2 (Phase 1 완료 후):
├── T004: 태그만 남는 14곳 (deps: T001)              → [P]
├── T005: 객체 통째 31개 route + email (deps: T001)  → [P]
├── T006: 조용한 실패 warn (deps: T005)              → 순차
├── T007: 5xx 문구 통일 (deps: T006)                 → 순차
├── T008: onRequestError (deps: T001)                → [P]
├── T009: 오류 화면·operations 로그 (deps: T001)      → [P]
└── T010: 정적 검사 고정 (deps: T004, T005, T006, T007, T008, T009)

Phase 3 (Phase 1·2와 독립):
├── T011: Q&A 정렬·경과일 (deps: 없음)               → [P]
├── T012: 조회 시각 (deps: 없음)                     → [P]
├── T013: 저재고 상수 (deps: 없음)                   → [P]
└── T014: smoke timeout (deps: 없음)                 → [P]

Critical Path: T001 → T005 → T006 → T007 → T010   (5단계)
```

---

## Category + Skills 추천

| Task | Category | Skills |
|------|----------|--------|
| T001 | quick | - |
| T002 | writing | - |
| T003 | quick | - |
| T004 | quick | - |
| T005 | quick | - |
| T006 | quick | - |
| T007 | quick | - |
| T008 | quick | - |
| T009 | visual-engineering | - |
| T010 | quick | - |
| T011 | visual-engineering | - |
| T012 | visual-engineering | - |
| T013 | quick | - |
| T014 | quick | - |

---

## PR 묶음

- PR-A `fix/server-safe-logging`: Phase 1·2 (예상 약 300줄, 테스트 포함). 적대검증 1회(risk 1).
- PR-B `feat/admin-ops-small-improvements`: Phase 3 (예상 약 100줄). 적대검증 없음(되돌리기 쉬운 화면 변경).

## Final Verification

- [x] F1. (PR-A·PR-B 통과) `npx tsc --noEmit` exit 0, `npm run lint` 오류 0 — 직접 실행
- [x] F2. `npm run test` 전체 통과, 실패 0 — 직접 실행
- [x] F3. `npm run build` 성공 — 직접 실행
- [x] F4. 정적 검사가 위반 fixture를 잡고, 실제 코드 위반 0 — 테스트 출력
- [x] F5. 헬퍼 출력에 개인정보·비밀값 예시 문자열이 없다 — 단위 테스트
- [x] F6. 적대검증 1회(PR-A, `adversarial-round` workflow, 대상 = 헬퍼·instrumentation·교체된 route) 후 지적 반영
- [x] F7. 로컬 production 서버 smoke 7/7과 관리자 화면 확인 — dev DB·서버 기동 승인 후

---

## Decisions

- 2026-12-16: 서버 오류 로그는 오류 종류와 오류 코드만 남긴다(오류 문장·입력값 제외) — 사용자 결정. 운영 원인 추적은 코드와 Vercel·Supabase 화면으로 한다.
- 2026-12-16: 사용자가 이 plan을 승인했다(momus APPROVE, plan 사실·문서 검증 지적 반영 후).
- 2026-12-16: 새 의존성 없이 Next 기본 hook(`onRequestError`)만 쓴다. Sentry 등은 결정 대기이며 나중에 이 hook에 연결한다.

## Implementation Log

- 2026-12-16 PR-A(`fix/server-safe-logging`) Phase 1·2 구현: 헬퍼·정적 검사(위반 34개 파일 → 0, 범위 밖 파일 없음), route 교체, 조용한 실패 8곳 warn, 5xx 문구 10곳 통일, `onRequestError`·`global-error`·digest 표시. 헬퍼 테스트가 route 템플릿 허용 문자에 `@`를 넣자 이메일이 extra로 통과하는 문제를 잡아 `@`는 경로 구간 맨 앞에서만 허용하게 했다. 메일 실패 결과는 문장 대신 `EmailDeliveryError(code, statusCode?)`로 바꿨다. 로컬 tsc·lint(오류 0, 경고 수 변화 없음)·테스트 1236 통과·build 58/58 성공.
- 2026-12-16 PR-A 검증 반영: 의도 검증이 지적한 route 단위 테스트(주문·결제·만료 로그, 조용한 실패 warn, avatar·try-on 5xx 본문)를 추가했다. 적대검증 1회(지적 MAJOR 1·minor 9)에서 헬퍼가 tag를 거르지 않고 정적 검사도 헬퍼 호출의 tag를 보지 않는 구멍이 확인돼, 정적 검사가 `logServer*` 첫 인자를 상수 문자열로 강제하고 헬퍼도 이메일·줄바꿈·`=`·`?`·과다 길이 tag를 고정 문구로 바꾸게 했다. avatar 정리 실패 tag는 상수 + `stage`로, extra는 `name`·`code`·`dbCode`·`kind` 키를 쓸 수 없게, Resend 사유 코드는 32자를 넘으면 `RESEND_ERROR`로 묶었다. `/admin/operations` 조회 실패는 plan대로 warn으로 바꿨다. 변이 검사에서 살아남았던 헬퍼 변이(길이 경계·originalMessage 대체·kind 형식 검사 삭제 등)는 경계 테스트를 더해 다시 넣었을 때 모두 실패함을 확인했다.
- 2026-12-17 PR-A 병합(PR #80, squash). GitHub 배포 기록상 운영 배포 success. 운영 도메인 health 확인은 배포 URL이 Vercel 인증으로 막혀(302) 미수집이다. F1~F3은 PR-B 전체 기준이라 열어 두었고, F7(로컬 production smoke·관리자 화면)은 서버 기동 승인 대기다. PR-B(Phase 3)는 Codex 협업 지시서 `docs/work-plans/collab/admin-ops-small-improvements/01-instruction.md`로 넘겼다.
- 2026-12-22 PR-B(Phase 3) 구현. 사용자 지시로 구현 주체를 Codex에서 Claude로 바꿨다(Codex는 계획 초안까지만 작성). 경과일은 만 24시간마다 1일·최소 0일이며 답변 없는 문의에만 표시한다. tsc·lint 오류 0(경고 1124, 이전과 같음)·테스트 1260개·build 58/58 통과, 의도 검증 INTENT_PASS. 로컬 화면 확인(F7)은 서버 기동 승인 대기다.
- 2026-12-22 PR-B 병합(PR #81, squash). GitHub 배포 기록상 운영 배포 success이며, 같은 날 `https://potata.vercel.app` 읽기 전용 smoke 7/7·health 200(`db: ok`)을 확인했다. F7은 빈 임시 PostgreSQL 16 컨테이너(migration 전체·seed·테스트 데이터)와 로컬 production 서버로 확인했다. smoke 7/7, `/admin`·`/admin/operations`의 두바이 조회 시각, 미답변 문의 오래된 순(5일·1일·0일 경과), 답변된 문의에는 경과일 없음, 저재고 필터 재고 1~3개만 표시, 브라우저 console 오류 0건. 이슈가 없는 화면은 컴포넌트 테스트로만 확인했다. 서버·컨테이너·Docker는 확인 후 종료했다.
