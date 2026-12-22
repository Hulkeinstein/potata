# Handoff — 운영 화면 소규모 개선(PR-B) · Codex 협업

> 2026-12-22: 사용자 지시로 이 작업은 Claude가 직접 구현했다. Codex는 이 문서로 구현을 시작하지 않는다. 결과는 [plan](../observability-improvements.md) 기록을 본다.

> 기준 날짜: 2026-12-17. 다음 branch: `feat/admin-ops-small-improvements`(최신 main 기반, 이 문서와 Codex 지시서가 첫 commit). 실행 주체: Codex 앱(협업 순환). 지시서: [01-instruction.md](../collab/admin-ops-small-improvements/01-instruction.md).

## 1. 직전 완료

로드맵 #11 운영 관찰성(P1 / 공개 전) 중 문서·서버 기록 부분이 끝났다.

- 문서 정합과 [장애 대응 runbook 초안](../operations-runbook.md), [관찰성 개선 plan](../observability-improvements.md) 승인 — PR #79 병합.
- 서버 오류 기록 보강(plan Phase 1·2) — PR #80 병합. 서버 로그는 오류 종류(`name`)와 코드(Prisma P-code·SQLSTATE·adapter kind)만 남기고 오류 문장·입력값·이메일은 남기지 않는다(2026-12-16 사용자 결정). `lib/server-log.ts` 헬퍼, `lib/server-log.static.test.ts` 정적 검사(서버 코드의 `console.error/warn` 오류 인자와 `logServer*` 비상수 tag 차단), `instrumentation.ts`(`onRequestError`), `app/global-error.tsx`와 오류 화면 digest 표시가 들어갔다. 적대검증 1회 반영.
- GitHub 배포 기록상 PR #80 운영 배포 success. 운영 도메인 health 재확인은 배포 URL이 Vercel 인증으로 막혀 미수집이다.

## 2. 다음 작업: 운영 화면 소규모 개선(plan Phase 3, T011~T014)

### 경위
관찰성 plan의 Phase 3은 Phase 1·2와 파일이 겹치지 않는 독립 증분이라 별도 PR(PR-B)로 분리했다. 화면 변경이라 되돌리기 쉽고 적대검증은 하지 않는다(plan risk 1, PR-B는 적대검증 없음으로 정함). 사용자 지시로 구현은 Codex 앱이 맡는다.

### 확정 설계(plan 섹션 2 요약 — 상세는 plan)
- T011 미답변 Q&A: `status=unanswered`일 때만 `createdAt asc`(현재 `lib/admin-questions.ts`의 질문 목록은 항상 `desc`). inbox에 경과일 표시. 강조 기준값은 SLA 결정 대기라 넣지 않는다.
- T012 조회 시각: 공용 server component `components/admin/OperationsIssueList.tsx`에 `now?: Date`(기본 `new Date()`) prop, 빈 상태·일반 목록 두 분기 모두에 Asia/Dubai 기준 조회 시각. page 파일은 건드리지 않는다.
- T013 저재고 기준: 신규 `lib/inventory-thresholds.ts`에 `LOW_STOCK_MIN = 1`, `LOW_STOCK_MAX = 3`. 현재 숫자 직접 기재 5곳(`lib/admin-dashboard.ts`, `lib/admin-inventory.ts`, `lib/operations-assistant.ts`, `app/admin/page.tsx` 문구, `components/admin/AdminInventoryAdjustmentPanel.tsx`)이 참조. 동작 변경 없음(수동 품절 포함 여부의 기존 차이 유지).
- T014 smoke: `scripts/smoke.ts`의 요청마다 `AbortSignal.timeout(10_000)`, timeout은 기존 "요청 실패" FAIL로 기록.

### 현 실태(cross-check 실측, 2026-12-17 main 기준)
- 대상 파일 12개 중 11개 존재, `lib/inventory-thresholds.ts`만 없음(신규 예정) — 일치.
- Q&A 정렬 `orderBy: { createdAt: "desc" }` 1곳, 경과일 표시 없음(날짜만) — 미구현과 일치.
- 저재고 숫자 직접 기재 5곳 확인 — plan과 일치.
- smoke에 timeout·`AbortSignal` 없음, `fetchImpl` 주입 구조라 테스트로 timeout을 재현할 수 있다.
- `OperationsIssueList`는 `issues` prop만 받고 `/admin`·`/admin/operations` 두 page가 쓴다.

### 선결
- 없음. plan 승인됨(2026-12-16), PR-A와 파일 겹침 없음.
- F7(로컬 production smoke·관리자 화면 확인)은 dev DB·서버 기동이라 사용자 승인 뒤에만 한다.

## 3. 시작 절차

1. Codex 앱에 표준 투입 문구를 넣어 `docs/work-plans/collab/admin-ops-small-improvements/01-instruction.md`로 계획을 세우고, 앱에서 계획을 승인한 뒤 T011~T014 구현을 진행한다.
2. Codex가 `02-result.md`를 남기면 Claude가 diff·tsc·lint·test·build를 다시 돌려 `03-review.md`를 쓴다(협업 순환 ④).
3. 사용자 승인 뒤 commit·push → PR(`feat(admin): ...`) → CI → squash merge. plan Final Verification F1~F3과 Implementation Log를 그 PR에서 갱신한다.

## 4. 남은 결정·보류(다음 작업 아님)

- 운영 도메인 health·smoke 재확인(사용자 확인 필요 — 배포 URL은 Vercel 인증 보호).
- main에 없는 12월 1일 배포 증빙 branch `docs/archive-commerce-production-evidence-20261202` 병합 여부.
- npm audit 간접 의존성 3건(cross-spawn critical·semver moderate·minimatch low) — lockfile 변경 승인 필요.
- 로컬 보존 branch `fix/audit-remediation-local`(최신 main과 24개 이상 파일 충돌) 처리 방식.
- 추적되지 않는 `marketing/launch-teaser/.build` 캐시(lint 경고 대부분의 원인) — ignore 추가 여부.
- 관찰성 외부 결정: 알림 채널·장애 등급별 응답 시간·uptime 감시·Sentry 도입·로그 보존 기간·백업 외부 보관.
