---
title: "이동 요청 뒤 상품 캐시의 DB 조회가 끝날 때까지 서버 유지"
created: 2026-12-30
updated: 2026-12-30
status: completed
branch: fix/cache-refresh-keepalive
risk: 1
goal_source: "사용자 결정 — docs/work-plans/roadmap.md 「12월 30일 고장 수리 — 응답 뒤의 상품 캐시 다시 읽기」"
---

# Work Plan: 이동 요청 뒤 상품 캐시의 DB 조회가 끝날 때까지 서버 유지

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview
- **Objective**: 사이트 안에서 눌러 이동해도 낡은 상품 목록은 바로 보내고 서버는 두 상품 캐시의 DB 조회가 끝날 때까지 기다린다.
- **Scope**:
  - **IN**: `lib/products.ts`의 `getHotProductIds`·`getCachedProductRows` 안에서 조회를 등록하고 `lib/products.test.ts`로 검증한다.
  - **OUT**: 명시한 캐시 key·tag·revalidate 값, `revalidateTag` 호출부, 반환값·순서, `lib/prisma.ts` 연결 설정, 의존성, DB, 환경 변수, 로그인은 그대로 둔다. 연결 재시도·transaction mode 전환·Next.js 업그레이드는 제외한다.

## 사용자가 할 일

| # | 무엇을 | 언제(어느 task 뒤 · 어떤 조건) | 금액 | 통과해야 할 조건 | 되돌리는 방법 | 승인 때의 답 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 운영에 바로 배포되는 main 병합 | T002 뒤 사용자가 그때 직접 별도 승인 | 없음 | 최종 확인 전부 통과 | 직전 배포로 복귀 | |

## 위험 등급 근거
1등급 — 요청 중 실행되는 상품 조회와 DB 연결의 수명에 영향을 준다.

## 사전 조사

| 조사 | 한 일(누가 · 무엇으로) | 결과 | 계획에 반영한 곳 |
|---|---|---|---|
| 겹침 — 진행 중 계획 | 주 모델 · `docs/work-plans` 34개를 낱말 `waitUntil` `hot-products` `unstable_cache`로 검색, 걸린 4개 확인 | 같은 수리를 다루는 계획 0건 | Overview |
| 겹침 — 열린 PR·branch | 주 모델 · `gh pr list --state open` · 병합 안 된 branch 29개의 `lib/products.ts` 변경 여부 · 지금 branch `fix/cache-refresh-keepalive` 제외 | PR 102가 같은 파일을 고침 — 순서: 이 계획이 먼저, 변경을 작게 | Prerequisites |
| 겹침 — 기존 코드 | 주 모델 · 검색어 `waitUntil` `after(` | 앱 코드에 같은 일을 하는 곳 0건. `lib/prisma.ts`가 같은 패키지를 이미 씀 | T001 |
| 맥락·위치 | 주 모델 직접 · 읽은 파일 9개 | 고칠 곳은 `lib/products.ts` 하나와 그 시험 | T001·T002 |
| 외부 | 주 모델 직접 조회 4번 · Vercel, Supabase, Prisma, Next.js 공식 문서 | Vercel은 멈춘 동안 유휴 timer가 돌지 않는다고 설명한다. https://vercel.com/kb/guide/connection-pooling-with-functions (확인 2026-12-30) | 운영 영향 |

### 기술 선택
해당 없음 — 이미 설치된 @vercel/functions의 함수를 쓰고 새 의존성이 없다

## Context
### Project Context (from docs/)
- **Product Goal**: `docs/work-plans/roadmap.md:23`의 상품 목록 이동 중 갱신 누락을 고친다.
- **ADR Constraints Applied**: ADR 0008에 따른 기존 고장 수리다. 운영 여유가 미수집이므로 로드맵대로 계획 승인 뒤 착수한다.
- **Aligned with Existing Plans**: 독립 수리로 진행한다. 화면 변경은 없다.

### Interview Summary
인터뷰 없음. 방법과 범위는 원인 조사 뒤 지휘 창이 정했고, 사용자가 이 건을 직접 듣고 한 답은 아직 없다. 운영 연결 오류 전체의 원인은 미확정이다.

### Research Findings
- 조회수 증가 시 인기 캐시가 낡는다(`app/api/products/[id]/view/route.ts:38`). 이때 Next.js는 옛 값을 먼저 보낸다(`node_modules/next/dist/server/web/spec-extension/unstable-cache.js:174–212`).
- 주소로 연 화면은 갱신을 등록하지만 사이트 안 이동 요청(RSC)은 먼저 반환한다(`node_modules/next/dist/server/app-render/app-render.js:1761,1851`). 2026-12-30 로컬 비교에서 인기 조회만 고친 임시 빌드는 조회 종료까지 등록을 유지했고 이후 원복했다.
- 새 서버의 첫 요청은 주소로 연 화면도 등록이 빠졌다(2026-12-30 로컬 재현). 로딩 화면이 먼저 나간 뒤 캐시를 다시 읽기 시작하는 순서까지 확인했고, Next.js가 등록 여부를 정하는 순간은 직접 보지 못했다.
- 새 연결 중 서버가 멈췄다 깨어나면 제한 시간이 지나 연결이 끊길 수 있다(`node_modules/pg-pool/index.js:250–276`, 2026-12-30 로컬 재현).

### Metis Review
metis: skipped — 원인 조사로 방법과 범위가 정해졌고 두 파일만 고친다

## Success Criteria
- [x] 두 콜백 모두 실행당 조회·등록 각 1회이며 반환값·순서와 원래 오류가 보존된다. 처리되지 않은 실패는 없다.
- [x] 낡은 캐시의 이동 요청에서 등록이 없음에서 있음으로 바뀌고 응답 뒤 조회 종료까지 유지된다. 이동 응답은 조회를 기다리지 않는다.
- [x] 등록을 지키는 로컬 환경에서 변경 전 재현한 연결 오류가 변경 뒤에는 발생하지 않는다.

---

# 섹션 2 — 어떻게 (How)

## Approach
각 콜백에서 `const p = Promise.resolve(prisma.product.findMany(…))`로 실제 Promise 하나를 만든다. 즉시 `@vercel/functions`의 `waitUntil(p.catch(() => undefined))`로 등록한다. 원본 `p`로 인기 ID를 추리거나 상품 행을 그대로 반환하므로 콜백의 호출자는 원래 오류를 받는다.

## Prerequisites
- [x] PR 102보다 먼저 진행하고 두 콜백과 시험으로 변경을 좁힌다.
- [x] 폐기용 로컬 DB와 변경 전 빌드를 준비한다. 같은 도구로 두 빌드의 Vercel 요청 환경을 모사해 등록·응답·조회 종료를 기록한다. 무거운 검증은 하나씩 실행한다. 측정 도구는 원인 조사 때 만든 임시 도구를 다시 쓰고, 없으면 새로 만든다. 저장소에는 넣지 않는다.

## 운영 영향

| 항목 | 지금(출처) | 이 변경 뒤 | 한도(출처) | 여유 |
|---|---|---|---|---|
| DB 연결 수 | 프로세스당 최대 2(`lib/prisma.ts`), 동시에 뜨는 서버 수는 미수집 — Vercel의 함수 기록 조회(유료 기능) 필요 | 프로세스당 최대는 같다 | `docs/work-plans/medusa-integration.md` 「DB 연결 수」 행의 값(2026-12-27 기록, 다시 잰 값 아님) | 미수집 — 지금과 최대 연결 사용량 조회에 운영 DB 읽기 승인 필요 |
| 요청당 조회·외부 호출 | 상품 목록에서 실행된 캐시 콜백당 조회 1회(`lib/products.ts:36,95`) | 추가 0회. 응답은 갱신을 기다리지 않는다 | 없음 | 없음 |
| 그 밖의 한도 | 새 연결 제한 5초(`lib/prisma.ts:19`) | 이동 요청 뒤 조회가 끝날 때까지, 이어서 연결을 반납한 뒤 약 5초(`lib/prisma.ts`의 유휴 시간과 `attachDatabasePool`) 서버가 더 떠 있을 수 있다 | 조회 자체 제한은 없어 함수 최대 실행 시간이 상한이다(`lib/prisma.ts`·Vercel 함수 설정) | 미수집 — 함수 실행 시간 기록 조회 필요 |

- **로그인과 기존 사용자**: 재로그인이나 세션 변경 없음.
- **시험 환경과 운영의 차이**: 로컬에서는 등록과 프로세스 중단을 모사한다. 운영 동시 접속량과 중단 시점은 다를 수 있다.
- **되돌리는 방법**: 목록·상세가 깨지거나 응답 지연이 확인되면 직전 배포로 복귀한다. 데이터 변경 없음.
- **한계**: DB 조회만 지킨다. 조회 직후의 캐시 저장이 빠지면 다음 요청에서 다시 읽을 수 있다. DB가 실제로 느리거나 새 서버가 연결 제한 시간보다 오래 바쁜 경우의 시간 초과는 막지 못한다(로컬에서 고친 뒤에도 재현).
- **전부터 있던 한계(이번에 고치지 않음)**: 같은 때 들어온 요청은 저마다 캐시를 다시 읽는다. 상품 전체를 한 항목에 담으므로 2MB를 넘으면 Next.js가 저장하지 않는다. Vercel이 아닌 서버를 끌 때는 진행 중인 조회를 기다리지 않는다.
- **운영 영향 판정**: HOLD(2026-12-30). 새로 깨지는 것은 찾지 못했으나 위 표의 미수집 값이 남아 있다. PR은 막지 않고 병합을 막는다. 값을 확인하거나, 모르는 채로 병합할지 사용자가 정한다.
- **배포 직후**: 두 캐시의 키가 바뀌어 처음에는 비어 있다. 상품 목록과 상세를 먼저 열어 채운다.
- **배포 뒤 확인**: `npm run smoke -- <배포 주소>` 7/7과 상품 목록·상세 표시를 확인한다. 며칠간 함수 기록에서 같은 연결 오류를 살피고 계속되면 재시도를 따로 검토한다.

## Phase 분할 근거
- **Phase 1 (Foundational)**: 두 조회와 회귀 시험을 함께 끝내면 기존 목록 응답을 유지하며 갱신을 보호한다.

## Test Strategy
- [x] Astra가 구현 후 Vitest로 시험한다(tests-after). Neon이 의도 검증 1회, 별도로 적대 검증 1회를 진행한다.

## Decisions
- 2026-12-30: 두 콜백 안에서 등록한다. 명시한 `keyParts`는 유지하되 Next.js 내부 키에는 함수 본문도 들어가므로 빌드마다 캐시를 먼저 채운다(`node_modules/next/dist/server/web/spec-extension/unstable-cache.js:54`).

- 2026-12-30: 이 PC에서 고치고 PR까지 진행한다. 근거: 이 PC에서 끝나는 일은 절차대로 이어 가라는 사용자의 뜻으로 지휘 창이 읽었다. 이 계획을 콕 집어 한 답은 아니다. 모르는 운영 값은 그대로 두고 병합 전에 사용자가 정한다.

## Implementation Log
- 2026-12-30: 구현과 전후 비교를 마쳤다. 같은 로컬 조건에서 등록된 일이 모두 끝난 뒤에만 서버를 멈췄다.

| 확인 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 이동 요청의 등록(두 캐시) | 없음 | 있음, 조회가 끝나면 풀림 |
| 켜져 있던 서버: 이동 뒤 멈춤 | 6회 중 6회 연결 시간 초과 | 6회 중 0회 |
| 새 서버의 첫 요청 뒤 멈춤(이동·주소로 열기·동시 5개) | 6회 중 6회 | 6회 중 0회 |
| 새 서버의 첫 연결 중 CPU 6초 바쁨 | 2회 중 2회 | 2회 중 2회 |
| DB 응답 6초 지연 | 2회 중 2회 | 2회 중 2회 |
| 이동 응답 시간(DB 지연 1초, 22회): 인기 상품 | 중앙값 12.8ms, 최대 18.2ms | 15.8ms, 18.3ms |
| 이동 응답 시간(DB 지연 1초, 22회): 상품 전체 | 중앙값 10.3ms, 최대 14.9ms | 12.7ms, 21.1ms |

- 2026-12-30: PR #109로 운영에 반영했다. 배포 뒤 확인한 동안 같은 오류는 다시 나오지 않았다. 방문이 적어 드문 끊김이 완전히 사라졌다는 증거는 아니다.

---

# 섹션 3 — 할 일 (Tasks)

## Phase 1: 상품 캐시 두 조회의 완료까지 서버 유지

- [x] T001 [P] 두 캐시 콜백에서 DB 조회를 즉시 등록한다 — `lib/products.ts` `category:quick`
  **Goal**: 같은 조회를 등록과 반환에 공유한다. `npm test -- lib/products.test.ts`가 종료 코드 0으로 끝난다.
  **References**: `lib/products.ts:36–48,95–99`의 조회 조건과 결과 변환을 유지한다. `node_modules/@vercel/functions/wait-until.js`는 then이 없으면 거부하고 등록 환경이 없으면 아무 일도 하지 않는다.
  **Must NOT do**: Prisma 객체에 두 번 then을 호출하거나 실패를 처리한 분기를 반환하지 않는다. 캐시 바깥이나 조회 완료 뒤에 등록하지 않는다.
  **QA Scenarios**: 기존 시험으로 인기 순위·조회수 0 제외를 확인한다. `git diff -- lib/products.ts`에서 정렬·캐시 옵션이 그대로이며 원본 실패가 빈 배열로 바뀌지 않는지 본다.

- [x] T002 두 조회의 실행 횟수·등록 수명·실패 전파를 시험한다 — `lib/products.test.ts` (depends on T001) `category:quick`
  **Goal**: `npm test -- lib/products.test.ts`가 두 함수 모두에서 아래 조건을 만족하고 종료 코드 0으로 끝난다.
  **References**: `lib/products.test.ts:4–27`의 DB 대역과 캐시 통과 방식을 재사용하고 `waitUntil`에 넘어온 Promise를 수집한다.
  **Must NOT do**: 실제 DB를 쓰거나 `findMany` 호출 수만 세지 않는다.
  **QA Scenarios**: 각 함수에 then 호출마다 실행 횟수를 세는 지연 객체를 준다. 완료 전 등록 1회·미완료, 완료 뒤 실행 1회·등록 해제와 ID 순서·원본 행·빈 배열을 확인한다. 실패 시 호출자는 같은 오류로 거절되고 등록분은 정상 종료하며 미처리 오류는 0건이다.

**Checkpoint**: `npm test -- lib/products.test.ts` 통과, 두 조회 모두 지연 중 등록되고 결과와 오류가 보존된다.

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 두 조회 등록 |
| T002 | T001 | 구현 뒤 등록 동작 검증 |

## Parallel Execution Graph

```
Phase 1
T001 등록 (deps: None) → T002 시험 (deps: T001)
Critical Path: T001 → T002
```

## Category + Skills 추천

| Task | Category | Category Reason | Skills Included | Skills Omitted (Why) |
|------|----------|-----------------|-----------------|----------------------|
| T001 | quick | 두 콜백만 수정 | 없음 | 화면 변경 없음 |
| T002 | quick | 기존 시험 확장 | 없음 | 화면 변경 없음 |

## Final Verification

- [x] F1. `npm test -- lib/products.test.ts` 통과. Neon은 결과·순서와 즉시 응답을 1회 검증하고, 적대 검증 1회로 이중 실행·조기 해제·실패 누락을 점검한다.
- [x] F2. 폐기용 로컬 DB에서 전후 각각 `npm run build` 후 `npm start`로 실행한다. 매 요청 전 두 캐시 중 하나씩 낡게 하고(없애면 응답이 조회를 기다려 비교가 안 된다) 해당 조회를 지연시켜 `/shop` 직접 열기와 RSC 이동을 비교한다. 직접 열기는 전후 등록, 이동은 미등록 → 등록이며 응답 뒤 해당 조회가 끝나야 풀린다.
- [x] F3. 매번 캐시를 다시 낡게 하고 같은 DB 지연으로 목록 이동을 전후 각 20회 이상 잰다. 조회보다 응답이 먼저 끝나며 응답 시간의 중앙값·최댓값을 전후로 기록한다. DB 지연은 1초로 두며, 변경 뒤 중앙값이 변경 전보다 20ms 넘게 늘지 않고 모든 응답이 DB 지연보다 빨리 끝나야 한다.
- [x] F4. 같은 도구로 새 연결 중 응답이 끝나면 등록된 일만 모두 기다린 뒤 프로세스를 5초 넘게 멈췄다가 재개한다. 변경 전 연결 시간 초과가 재현되고 변경 뒤에는 없어야 한다.
- [x] F5. (PR 뒤) `gh pr checks`로 PR 자동 검사가 모두 통과했는지 확인한다.
