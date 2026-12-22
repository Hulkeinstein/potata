# Collab Instruction: admin-ops-small-improvements - 운영 화면 소규모 개선(관찰성 plan Phase 3)

> 2026-12-22: 사용자 지시로 이 작업은 Claude가 직접 구현했다. Codex는 이 문서로 구현을 시작하지 않는다. 결과는 [plan](../../observability-improvements.md) 기록을 본다.

## Meta
- **Slug**: admin-ops-small-improvements
- **Created**: 2026-12-17
- **PRE_SHA**: 828504418a1569a4d02e54ee53cdbc843aaa633e (main. 이 지시서와 handoff 문서를 담은 문서 전용 commit이 그 위에 하나 있다 — 코드 변경 없음)
- **Plan Stem**: collab-admin-ops-small-improvements
- **Size**: task 4개, 예상 약 100줄(테스트 포함), 파일 약 12개 — 1회 리뷰 규모

## 목표
관리자가 오래 기다린 미답변 문의와 운영 이슈 목록의 조회 시각을 놓치지 않게 하고, 저재고 기준과 smoke 요청 제한 시간을 코드 한곳에서 관리하게 한다(`docs/work-plans/observability-improvements.md` Phase 3, T011~T014).

## DoD
- `npx vitest run lib/admin-questions.test.ts` → 통과. `status=unanswered` 목록 조회가 `orderBy: { createdAt: "asc" }`로, `answered`·`all`은 기존처럼 `desc`로 호출됨을 검증하는 테스트가 포함된다
- `npx vitest run components/admin/AdminQuestionsInbox.test.tsx` → 통과. 고정 시각(`vi.setSystemTime`)에서 각 질문의 경과일 문구가 보이는 테스트가 포함된다
- `npx vitest run components/admin/OperationsIssueList.test.tsx` → 통과. `now`를 넘기면 빈 상태와 일반 목록 두 경우 모두 Asia/Dubai 기준 조회 시각이 보이는 테스트가 포함된다
- `npx vitest run scripts/smoke.test.ts` → 통과. 응답하지 않는 요청이 timeout되어 FAIL로 기록되는 테스트가 포함된다(실제 10초를 기다리지 않도록 fake timer 또는 주입 signal 사용)
- `git grep -n "AbortSignal.timeout" -- scripts/smoke.ts` → 1건 이상
- `git grep -nE "stock (<=|>=) ?[0-9]|gte: 1, lte: 3" -- lib app components ":!*.test.ts" ":!*.test.tsx"` → 0건(저재고 경계 숫자는 `lib/inventory-thresholds.ts`의 상수로만 표현)
- `npx tsc --noEmit` → exit 0
- `npm run lint` → 오류 0(경고 수는 작업 전과 같거나 적음)
- `npm run test` → 실패 0
- `npm run build` → 성공

## 제약
- 따라야 할 패턴:
  - 확정 설계는 `docs/work-plans/observability-improvements.md` 섹션 2의 Q&A·조회 시각·저재고 상수·smoke timeout 항목을 그대로 따른다.
  - T012는 `components/admin/OperationsIssueList.tsx`(server component)에 선택 prop `now?: Date`(기본값 `new Date()`)를 추가하는 것만으로 끝낸다. page 파일(`app/admin/page.tsx`, `app/admin/operations/page.tsx`)에는 시각을 따로 넣지 않는다.
  - T013 상수 이름은 `LOW_STOCK_MIN = 1`, `LOW_STOCK_MAX = 3`. 수동 품절 포함 여부처럼 파일마다 다른 기존 판정 차이는 바꾸지 않는다(동작 변경 없음). 화면 문구 "1~3개"도 상수에서 만든다.
  - T014 timeout은 요청마다 `AbortSignal.timeout(10_000)`. timeout은 새 결과 종류를 만들지 않고 기존 "요청 실패" FAIL 경로로 기록한다. `runSmoke(baseUrl, fetchImpl)`의 주입 구조는 유지한다.
  - 경과일 강조(색·경고) 기준값은 SLA 결정 전이라 넣지 않는다. 표시만 한다.
  - 국내 프로젝트이므로 새 주석은 한국어로, 왜 그렇게 했는지를 적는다. 파일 줄바꿈은 저장소 관례(CRLF 작업 트리)를 따른다.
  - 서버 쪽 오류 기록이 필요하면 `lib/server-log.ts`의 `logServerError`/`logServerWarn`만 쓰고 tag는 상수 문자열로 둔다(`lib/server-log.static.test.ts`가 검사한다).
- 금지 사항:
  - `prisma/schema.prisma`·migration 변경, `package.json` 의존성 추가·변경, `.env*` 수정·commit.
  - dev server·DB를 사용자 승인 없이 기동하지 않는다(plan F7 로컬 화면 확인은 승인 뒤 별도).
  - `main`에 직접 commit하지 않는다. commit은 사용자 승인 뒤 현재 branch `feat/admin-ops-small-improvements`에만 하고, push·PR 생성·merge는 하지 않는다.
  - plan 범위 밖 기능(운영 어시스턴트 신호 확장, SLA 강조, 알림 발송) 추가.
- 건드리면 안 되는 파일: `lib/server-log.ts`, `lib/server-log.test.ts`, `lib/server-log.static.test.ts`, `instrumentation.ts`, `app/global-error.tsx`, `app/admin/operations/page.tsx`, `docs/work-plans/collab/admin-ops-small-improvements/01-instruction.md`

## 참조
- `docs/work-plans/observability-improvements.md` - 승인된 plan. Phase 3 task(T011~T014)와 섹션 2 설계가 기준이다
- `docs/work-plans/handoff/2026-12-17-admin-ops-small-improvements.md` - 현 실태 대조 결과와 선결·보류 항목
- `CLAUDE.md` - 프로젝트 명령·경계(Allowed / Ask First / Forbidden)·Git 정책
- `lib/admin-questions.ts`, `lib/admin-questions.test.ts` - T011 정렬 위치(`listAdminQuestions`의 `orderBy`)와 기존 테스트 패턴
- `components/admin/AdminQuestionsInbox.tsx`, `components/admin/AdminQuestionsInbox.test.tsx` - T011 경과일 표시 위치(현재 작성일만 표시)
- `components/admin/OperationsIssueList.tsx`, `components/admin/OperationsIssueList.test.tsx` - T012 대상
- `lib/admin-dashboard.ts`, `lib/admin-inventory.ts`, `lib/operations-assistant.ts`, `app/admin/page.tsx`, `components/admin/AdminInventoryAdjustmentPanel.tsx` - T013 저재고 숫자 직접 기재 5곳
- `scripts/smoke.ts`, `scripts/smoke.test.ts` - T014 대상과 `fetchImpl` 주입 테스트 패턴

모든 경로는 리포 루트 기준으로 해석하라

## 진행 규칙
- 계획을 먼저 세워라. 계획은 실행하기 전에 반드시 사용자 승인을 받아야 한다.
- 생성할 plan 파일의 stem은 `collab-admin-ops-small-improvements`로 명시 지정한다.
- 코딩 직전 각 task 대상 줄을 `git grep -n`으로 다시 확인한다(대조 기준 시점 2026-12-17).

## 보고 규칙
구현이 완료되면 최종 보고를 같은 폴더의 `02-result.md` 파일에 그대로(생략 없이) 기록하라. 아래 골격을 그대로 02-result.md로 옮겨 각 항목을 빠짐없이 채워라. 이 지시서 파일에는 쓰지 마라.

<!-- RESULT-SKELETON -->
````
# Collab Result: admin-ops-small-improvements - 운영 화면 소규모 개선(관찰성 plan Phase 3)

> 이 파일은 Codex 전용이다. Claude는 이 파일에 쓰지 않는다.

## Meta
- **Slug**: admin-ops-small-improvements
- **작성 주체**: Codex
- **완료 시각**: YYYY-MM-DD HH:MM
- **Plan Stem**: collab-admin-ops-small-improvements

## 완료 보고 원문
아래 펜스 안에는 구현 완료 시점에 출력한 최종 완료 보고를 요약하거나 다시 쓰지 말고, 생략 없이 그대로 붙여넣는다.

```
[여기에 완료 보고 원문을 그대로 붙여넣는다]
```

## 변경 파일

| 경로 | 신규/수정/삭제 |
|------|----------------|
| [경로] | [신규 / 수정 / 삭제] |

## 실행 검증

| 명령 원문 | 종료 코드 | 결과 요약 |
|-----------|-----------|-----------|
| [명령] | [종료 코드] | [결과 요약] |

실행하지 않은 항목은 공란으로 두지 말고 `미실행`으로 표기한다.

## 미해결·판단 보류
미해결 항목이나 판단을 보류한 사항을 적는다. 없으면 공란으로 두지 말고 반드시 `없음`으로 명시한다.
````
