---
title: "사이트를 Vercel 없이 이 PC에서 돌려 보기"
created: 2026-12-29
updated: 2026-12-30
status: completed
branch: feat/site-container
risk: 1
goal_source: "계속 다른 작업도 진행해줘. 멈추지 말고 (사용자, 2026-12-29, 지휘 창을 거쳐 받음) — AWS 이전의 이 PC 준비 단계"
---

# Work Plan: 사이트를 Vercel 없이 이 PC에서 돌려 보기

---

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview
- **Objective**: potata 사이트를 Vercel 없이 container 묶음(프로그램과 실행 환경을 함께 담은 것)으로 이 PC에서 켜서 로그인, 사진, AI 피팅의 긴 요청이 되는지 확인하고, 4GB 서버로 되는지 판단할 메모리 숫자를 얻는다. 지금의 Vercel 배포는 그대로 된다.
- **Scope**:
  - **IN**: `deploy/site/`의 묶음과 확인 도구 · 설정 이름 목록(값은 적지 않음) · Vercel 밖에서 어긋나는 앱 코드 네 곳과 그 시험 · 시험 자료로 하는 확인과 메모리 측정
  - **OUT(뒤에 할 일)**: 서버 만들기와 서버 수 · 도메인 · 금액 · 배포와 되돌리기 script · CDN · 공유 캐시 · DB 이전 · 백업과 감시 · CI에 묶음 만들기 · `.env.example` 정리(PR 102·104 뒤) · 진짜 Google 로그인, 외부 사진 최적화, 실제 AI 피팅의 확인

## 사용자가 할 일

| # | 무엇을 | 언제(어느 task 뒤 · 어떤 조건) | 금액 | 통과해야 할 조건 | 되돌리는 방법 | 승인 때의 답 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 이 branch를 GitHub에 올리고 PR을 연다(저장소가 공개라 내용이 공개된다). 이번 지시는 「push하지 않음」이므로 승인 때 정한다 | T011과 F1~F5 뒤 | 없음 | F1~F5 통과 · 의도 검증 통과 · 적대 검증 1회 반영 | PR을 닫고 원격 branch를 지운다(이미 공개된 내용은 남을 수 있다) | 그때 직접 — "GitHub에 올리는 것은 나중에 따로 물어봐" (2026-12-29) |
| 2 | PR을 main에 병합한다. **병합하면 바로 운영(Vercel)에 올라간다.** 언제나 사용자의 직접 답으로 한다 | PR 103이 병합되고 운영에서 확인된 뒤, 이 branch를 최신 main 위로 옮겨 F1~F5를 다시 통과한 다음 | 없음 | F6·F7 통과 · 운영 영향 점검 GO · 지금의 정상 배포를 기록함 | 병합 직전에 기록한 정상 배포로 되돌린다(실행도 사용자 승인) | 그때 직접 |

## 위험 등급 근거
- 1등급: 로그인 화면으로 가는 길과 시험용 비밀값을 다루지만 되돌릴 수 있고, 묶음의 피해는 이 PC 안에 머문다. 운영에 나가는 병합은 위 표 2번에서 사람이 한다.

## 사전 조사

| 조사 | 한 일(누가 · 무엇으로) | 결과 | 계획에 반영한 곳 |
|---|---|---|---|
| 겹침 — 진행 중 계획 | 주 모델 · `docs/work-plans` 34개 가운데 검색어 `container` `Docker` `standalone`에 걸린 7개를 봄 | 같은 기능의 계획 0건. medusa-catalog-transition은 Medusa 서버를 다루고 사이트 옮기기는 별도 계획으로 넘겼다 — 처리: 따로 | Overview |
| 겹침 — 열린 PR·branch | 주 모델 · `gh pr list --state open` 5건(64·101·102·103·104) · 병합 안 된 branch 20여 개의 파일 이름 · 지금 branch `docs/medusa-transition-records` 제외 · 작업 폴더 4개 | 묶음을 만드는 것 0건. PR 102는 `next.config.ts`와 `.env.example`, 104는 `.env.example`을 고친다 — 처리: Scope OUT(이 계획은 두 파일을 고치지 않는다). 순서: 103 병합 다음 | 사용자가 할 일 · Prerequisites · F1 |
| 겹침 — 기존 코드 | 주 모델 · 검색어 `Dockerfile` `standalone` `AUTH_TRUST_HOST` `docker` | 이 저장소의 코드 0건. 본뜰 것은 `../potata-commerce`의 묶음 — 처리: 재사용(방식). `scripts/smoke.ts`는 그대로 쓴다 | T005 · T006 · T007 · T008 |
| 맥락·위치 | 주 모델 직접 · 읽은 파일 20여 개와 임시 폴더 실행 | `deploy/site/` 아래에 두고 앱 코드는 고치지 않는다 | Approach(뒤의 추가 실행으로 앱 코드 네 곳은 고치는 것으로 바뀜: T001 · T002 · T003 · T012) |
| 외부 | 주 모델 직접 조회 5번(외부 계약) | Caddy·Docker·Vercel·Next 공식 문서 확인 2026-12-29. 주소는 https://caddyserver.com/docs/caddyfile/directives/reverse_proxy , https://docs.docker.com/reference/compose-file/networks , https://vercel.com/docs/functions/container-images | Approach · T006 |

### 기술 선택
해당 없음 — node 22 container, Caddy, Postgres 17, compose는 `../potata-commerce`가 이미 쓰는 방식과 판본(digest까지)을 그대로 따른다. 새 라이브러리는 없다.

## Success Criteria
- [x] **켜 둔 동안 운영 DB·운영 저장소·메일·AI 업체 어디에도 닿지 않는다.** 증명은 넷이다: ① compose의 최종 값에 든 모든 주소가 허용 목록 안이다(이름과 판정만 출력) ② site 안에서 바깥으로 가는 탐침은 실패하고, 같은 탐침이 바깥길이 있는 container에서는 성공한다 ③ site에서 `host.docker.internal`을 거쳐 이 PC의 다른 DB로 가는 길도 닫혀 있다 ④ build에 `.env*`와 운영 값이 없다(build 중의 Google Fonts·npm 접속은 허용 예외)
- [x] 묶음에서 `npm run smoke` 7/7이 통과하고, 이메일 로그인과 로그인 뒤 화면, 로그인·관리자 이동 주소가 공개 주소로 맞는다
- [x] AI 피팅 260초 요청이 끊기지 않고 성공하며, 270초를 넘으면 504와 취소 요청이 확인된다. 5MB 사진 올리기와 사진 최적화가 Linux에서 된다
- [x] DB가 끊겨도 로그인한 회원에게 500이 아니라 안내 화면이 나온다
- [x] 코드가 읽는 설정 이름이 「build 때 / 켤 때」로 나뉜 목록에 모두 있고, 빠지면 시험이 실패한다
- [x] 사이트와 Medusa 묶음의 메모리 숫자, 한 대와 두 대일 때의 계산이 Implementation Log에 있다(재지 못한 값은 `미수집`과 이유)
- [x] Vercel 배포가 그대로 된다: `next.config.ts`·`package.json`·`auth.ts` 변경 0줄, 저장소 맨 위에 Dockerfile·`vercel.json` 없음, 기존 CI와 Vercel 미리보기 build 통과

---

# 섹션 2 — 어떻게 (How)

## Approach

**앱 코드 네 곳.** 앞단 서버 뒤에서는 공개 주소(`https://localhost:15533`)와 서버 자신의 주소가 다르다. 임시 폴더 실행에서 주소 세 곳이 어긋났고, 측정에서 상품 화면 한 곳이 더 나왔다.
- `middleware.ts:12`: next-auth가 요청 주소를 공개 주소로 바꾼 뒤(`node_modules/next-auth/lib/env.js:5-12`) 그 주소로 안내 화면을 부른다. Next가 바깥 주소로 다시 요청해 500이 된다. **바꾸기 전 요청의 origin**을 쓴다.
- 관리자 Google 재확인의 complete route 두 개: `request.url`로 이동 주소를 만들어 `https://0.0.0.0:…`이 된다. 서버 주소가 없는 상대 경로를 `Location`에 쓴다.
- `app/product/[id]/page.tsx`: build 때 DB가 없으면 Next가 상품 화면을 미리 만들어 두는 화면으로 정하는데, `app/layout.tsx:36`은 요청마다 cookie를 읽어 실행 때 500이 된다. 요청마다 그린다고 분명히 적는다(T012).

**묶음의 모양.**

```
이 PC 127.0.0.1:15533 -> caddy --(inside: internal)--> site -> db
                           |                             |
                      edge(바깥길)                        +--> fake-outside(가짜 저장소)
                                                         +--> api.replicate.com = caddy의 별명 -> fake-outside
```

- `inside`는 `internal: true`이고 site · db · fake-outside · caddy가 붙는다. `edge`에는 caddy만 붙는다. 밖에 여는 port는 `127.0.0.1:15533` 하나다.
- 상품 사진의 허용 주소에 운영 저장소 이름이 코드로 들어 있어 설정만으로는 막을 수 없다. 그래서 network로 막는다.
- Replicate 주소는 코드에서 바꿀 수 없으므로 이름을 caddy로 돌리고 caddy의 내부 인증서로 받는다. site는 `NODE_EXTRA_CA_CERTS`로 믿는다. 앱 코드를 고치지 않고 진짜 경로를 지난다.
- **켜는 순서**: 앞단 서버 → 인증서 꺼내기 → DB 구조 → 시험 자료 → 사이트. caddy가 site를 기다리게 하면 서로 기다리므로 넣지 않는다. 상품 목록이 cache되므로 자료를 먼저 넣는다.
- DB 자료는 메모리(tmpfs)에만 둔다. 끄면 사라지고 지울 volume이 없다.
- `output: standalone`을 쓰지 않는다. 이미지가 커지는 대신 `next.config.ts`를 건드리지 않는다.
- Dockerfile을 저장소 맨 위에 두면 Vercel이 container 방식을 고를 수 있어 `deploy/site/`에 둔다. 무시 목록은 옆의 `Dockerfile.dockerignore`가 맡는다.

## Prerequisites
- [x] `git worktree list`와 branch 목록에서 `../potata-site`와 `feat/site-container`가 없음을 보고, `origin/main`에서 새 작업 폴더 `../potata-site`(branch `feat/site-container`)를 만든다. 지금 폴더의 진행표(medusa-catalog-transition, paused)는 고치지 않는다.
- [x] 이 계획 파일을 새 폴더의 같은 경로로 복사한다. `.env.local`은 **복사하지 않는다**.
- [x] 새 폴더에서 `npm ci` → `npx next typegen`. 아래 줄 번호는 지금 폴더 기준이므로 새 폴더에서 `grep -n`으로 다시 확인한다. 지금 폴더에는 PR 102의 코드가 들어 있어 `lib/catalog-*.ts`는 새 폴더에 없다.
- [x] 켜기 전 `docker ps --format '{{.ID}} {{.Names}}'`를 적어 둔다(F5의 대조값). Docker Desktop은 끄거나 재시작하지 않는다.

## 운영 영향

| 항목 | 지금(출처) | 이 변경 뒤 | 한도(출처) | 여유 |
|---|---|---|---|---|
| DB 연결 수 | 인스턴스당 최대 2개(`lib/prisma.ts:18`) × 인스턴스 수 `미수집 — 병합 직전 운영 영향 점검에서 본다` | 변화 없음(연결 코드를 고치지 않음) | `미수집 — 병합 직전 운영 영향 점검에서 본다` | 변화 없음 |
| 요청당 조회·외부 호출 | middleware의 로그인 확인 1번과 complete route의 기존 확인(`middleware.ts`, 두 `route.ts`). 상품 화면은 이미 요청마다 그리며 상품 조회 1번(`app/product/[id]/page.tsx:21`. 2026-12-29 운영 `/product/1` 응답이 `private, no-cache, no-store` · `X-Vercel-Cache: MISS`) | 요청당 횟수 변화 없음(응답의 주소와 상품 화면의 방식 표시만 바뀜). build 때의 상품 목록 조회 1번은 없어진다 | 없음 | 변화 없음 |
| 그 밖의 한도 | AI 피팅의 `maxDuration` 300초(`app/api/try-on/route.ts:12`), 함수 메모리 `미수집 — 병합 직전 운영 영향 점검에서 본다` | 변화 없음 | `미수집 — 병합 직전 운영 영향 점검에서 본다` | 변화 없음 |

- **로그인과 기존 사용자**: 다시 로그인할 사람이 없다. cookie와 로그인 판정은 고치지 않는다.
- **시험 환경과 운영의 차이**: Vercel에서는 두 주소가 대개 같아 이번에 고치는 어긋남이 보이지 않는다. 묶음은 Vercel의 연결 방식과 실제 자료 양을 흉내 내지 않는다. Vercel에서의 결과는 미리보기와 병합 뒤 확인으로 본다.
- **되돌리는 방법**: 기준은 아래 「배포 뒤 확인」 가운데 하나라도 실패하는 것이다. 병합 직전에 기록한 정상 배포로 되돌리고(사용자 승인) 되돌리는 PR을 만든다. DB를 바꾸지 않아 돌아오지 않는 것은 없다.
- **배포 뒤 확인**: `npm run smoke -- https://potata.vercel.app` → 7/7. `curl -sI`로 `/api/admin/benefits/reauth/google/complete`와 `/api/admin/payment-reviews/reauth/google/complete`를 로그인 없이 열어 307과 각각 `/admin/benefits?stepUp=failed`, `/admin/payments?stepUp=failed`로 가는지 본다. `curl -s -o /dev/null -w '%{http_code}' https://potata.vercel.app/product/1` → 200(smoke는 상품 화면을 보지 않는다).

## Phase 분할 근거
- **Phase 1 (Foundational)**: 묶음이 담을 앱 코드와 설정 이름을 먼저 맞춘다. 여기서 멈춰도 Vercel의 결과는 같다.
- **Phase 2**: 켜고, 끄고, 안전을 확인하고, 로그인까지 되는 묶음이다. 멈춰도 쓸 수 있고 운영과 이어지지 않는다.
- **Phase 3**: 묶음에 무거운 확인과 측정을 더한다. 앱 코드는 측정에서 드러난 상품 화면 하나만 고친다(T012). 멈춰도 Vercel의 결과는 같다.

## Test Strategy
- [x] Phase 1은 시험 먼저(TDD): 기존 vitest 파일에 앞단 서버 상황을 재현해 실패(RED)를 본 뒤 고친다.
- [x] Phase 2·3은 `deploy/site/check.mjs`가 실제 묶음에 대고 확인한다. 실패하면 0이 아닌 종료 코드를 낸다.
- [x] 기계 검사: `npx tsc --noEmit` · `npm run lint` · `npm run test` · `npm run build`. build의 DB 주소는 닿지 않는 `postgresql://build:build@127.0.0.1:9/build`다.
- [x] 검증의 양: 의도 검증은 Phase마다, 적대 검증은 끝에 1회(1등급). 구현은 Codex, 검증은 스위치가 고른 하나.

---

# 섹션 3 — 할 일 (Tasks)

> Phase 1·2·3 모두 완벽본이다. Phase 3은 Phase 2가 끝난 코드를 읽고 채웠다.

## Phase 1: 앞단 서버 뒤에서도 주소가 맞는 앱 코드

- [x] T001 [P] 로그인 확인 실패 안내 화면을 서버 자신의 주소로 부른다 — `middleware.ts` `middleware.test.ts` `category:ultrabrain`
  **Goal**: 공개 주소와 서버 주소가 달라도 `x-middleware-rewrite`가 바뀌기 전 요청의 origin을 쓴다. `npx vitest run middleware.test.ts` → exit 0.
  **References**:
  - `middleware.ts:6-13` — 고칠 곳. 추천: 바깥 함수가 받은 원래 요청의 `nextUrl.origin`을 기억해 `authMiddleware`로 감싼 함수의 rewrite에만 넘긴다. 더 단순한 모양이 있으면 구현자가 고른다
  - `node_modules/next-auth/lib/env.js:5-12` · `lib/index.js:142-170` — 감싼 함수가 받는 요청은 주소가 바뀐 **새 객체**다
  - `middleware.test.ts:4-6,79-91` — 지금의 mock은 요청을 그대로 넘겨 이 문제를 재현하지 못한다. module이 한 번만 불리므로 새 시험은 `vi.resetModules()`가 필요할 수 있다
  **Must DO**: 새 시험의 mock은 감싼 함수에 `https://public.example.test`로 바뀐 요청을 주고, 원래 요청은 `http://localhost:3000`으로 부른다. 고치기 전 실패를 기록한다. 기존 기대값은 바꾸지 않는다.
  **Must NOT do**: 판정의 순서와 결과, `/login`·`/` 이동 주소(공개 주소가 맞다), `config`(matcher·runtime), `auth.ts`를 고치지 않는다.
  **QA Scenarios**:
  - Happy: 원래 `http://localhost:3000/mypage`, 바뀐 주소 `https://public.example.test/mypage`, 확인 실패 → rewrite가 `http://localhost:3000/session-unavailable`
  - Edge: 같은 두 주소에서 로그인하지 않음 → `Location`이 `https://public.example.test/login?callbackUrl=%2Fmypage`
  - Negative: `/admin` 확인 실패에서 관리자 판정 함수가 불리지 않고 `Location`이 없다
- [x] T002 [P] 혜택 관리 재확인 뒤의 이동 주소에서 서버 주소를 뺀다 — `app/api/admin/benefits/reauth/google/complete/route.ts` `app/api/admin/benefits/reauth/google/complete/route.test.ts` `category:quick`
  **Goal**: 응답이 307이고 `Location`이 `/admin/benefits?stepUp=done` 또는 `?stepUp=failed`다. `npx vitest run app/api/admin/benefits/reauth/google/complete/route.test.ts` → exit 0.
  **References**:
  - `route.ts:14,31` — 고칠 두 줄. `NextResponse.redirect`는 상대 경로를 받지 않으므로 상태 307과 `Location`을 직접 넣은 응답을 쓴다
  - `route.test.ts:24-26` — `new URL(location)`은 상대 경로에서 던진다. 기준 주소를 더해 푼다(**바꾸는 이유**: 이동 주소에 서버 주소를 담지 않는 것이 이 task의 목적이다. `stepUp` 기대값은 그대로 둔다)
  **Must NOT do**: 관리자·Google 재확인·proof 판정의 순서와 결과를 바꾸지 않는다. 두 route를 위한 공용 함수를 새로 만들지 않는다.
  **QA Scenarios**:
  - Happy: 요청 주소 `https://0.0.0.0:3000/…/complete`, 정상 proof → 307, `Location`이 정확히 `/admin/benefits?stepUp=done`(고치기 전에는 실패)
  - Edge: proof cookie 없음 → `/admin/benefits?stepUp=failed`, proof 확인 함수가 불리지 않음
  - Negative: `Location`에 `0.0.0.0`과 `token-1`이 없다
- [x] T003 [P] 결제 검토 재확인 뒤의 이동 주소에서 서버 주소를 뺀다 — `app/api/admin/payment-reviews/reauth/google/complete/route.ts` `app/api/admin/payment-reviews/reauth/google/complete/route.test.ts` `category:quick`
  **Goal**: 응답이 307이고 `Location`이 `/admin/payments?stepUp=done` 또는 `?stepUp=failed`이며 `Cache-Control: private, no-store`가 남는다. `npx vitest run app/api/admin/payment-reviews/reauth/google/complete/route.test.ts` → exit 0.
  **References**:
  - `route.ts:10-11,17-18` — 고칠 곳과 지켜야 할 cache 머리말
  - `route.test.ts:16,21,34` — `https://potata.test/admin/…`을 기대하는 세 곳을 상대 경로로 바꾼다(이유는 T002와 같다)
  **Must NOT do**: `returnTo` 같은 요청 값을 이동 주소에 쓰지 않는다. 판정 순서와 오류 기록을 바꾸지 않는다.
  **QA Scenarios**:
  - Happy: 정상 proof → `Location`이 정확히 `/admin/payments?stepUp=done`
  - Edge: proof 확인이 오류를 던짐 → `/admin/payments?stepUp=failed`
  - Negative: 요청에 `returnTo=https://evil.test`가 있어도 `Location`에 `evil.test`와 `potata.test`가 없다
- [x] T004 [P] 설정 이름 목록과 빠짐을 잡는 시험을 만든다 — `deploy/site/README.md` `deploy/site/env-names.test.ts` `category:quick`
  **Goal**: README의 표에 이름 · build 때/켤 때/둘 다 · 필수 여부 · 쓰임(한 줄)이 있고 값은 없다. `npx vitest run deploy/site/env-names.test.ts` → exit 0.
  **References**:
  - `lib/catalog-source.ts:21-28` · `lib/catalog-image-source.ts:32-41` — **PR 102의 파일이라 `origin/main`에는 아직 없다.** `process.env.이름`이 아니라 `env.이름`으로 읽는 모양의 예로만 본다
  - `lib/prelaunch-access.ts:9` — 코드는 읽지만 `.env.example`에 없는 이름. 그래서 기준은 `.env.example`이 아니라 코드다
  - `lib/metadata.ts:8` — `NEXT_PUBLIC_BASE_URL`은 build 때 굳는다. 도메인이 정해지면 이미지를 다시 만들어야 한다고 적는다
  **Must DO**: `app/` `lib/` `components/` `auth.ts` `middleware.ts` `next.config.ts` `prisma.config.ts`에서 시험 파일을 빼고 두 모양을 모두 찾는다. 라이브러리가 읽는 `NEXTAUTH_URL` · `AUTH_TRUST_HOST`는 시험에 이름을 적어 더하고, `NODE_ENV`는 뺀다. 코드에만 있는 이름과 표에만 있는 이름 둘 다 실패다. 그래서 표에는 이 branch의 코드가 읽는 이름만 넣는다. PR 102·104가 더할 이름(`CATALOG_SOURCE` · `MEDUSA_URL` · `MEDUSA_PUBLISHABLE_KEY` · `MEDUSA_REGION_ID` · `CATALOG_SYNC_SECRET` · `CATALOG_IMAGE_BASE_URL`은 102, `PASSWORD_RESET_ENABLED`는 104)은 표 아래에 글로만 적는다. 이 PR과 102·104 가운데 나중에 병합되는 쪽이 표에 행을 더한다. 빠뜨리면 그 PR의 CI에서 이 시험이 알려 준다.
  **Must NOT do**: 값, 운영 주소, `.env.local`의 내용을 적지 않는다. `.env.example`을 고치지 않는다.
  **QA Scenarios**:
  - Happy: 위 명령 → exit 0
  - Edge: 찾는 함수에 `process.env.A_NAME`과 `env.B_NAME`이 든 짧은 글을 주면 둘 다 나오고, 저장소에서 찾은 이름에 `PRELAUNCH_ONBOARDING_EMAIL`이 들어 있다
  - Negative: README에서 `RATE_LIMIT_STORE` 행을 잠깐 지우면 그 이름을 알리며 실패한다(확인 뒤 되돌린다)

**Checkpoint**: 위 네 시험 파일과 `npx tsc --noEmit`, `npm run lint`가 exit 0이다. Vercel에서 브라우저가 가는 주소는 그대로다.

## Phase 2: 켜고 끌 수 있는 격리된 묶음

> **[구현자]** 는 docker와 network 없이 되는 확인, **[주 모델]** 은 docker를 쓰는 확인이다. 구현자는 [주 모델] 확인을 했다고 적지 않는다. **직접 돌려 확인할 것**은 아직 모르는 동작이다. 주 모델이 돌려 보고, 다르면 그 task를 고친다.
> 쓰는 이미지는 셋뿐이고 이 PC에 이미 있다: `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb` · `caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0` · `postgres:17-alpine@sha256:b0f9560a2de083e2cc7382e75f808c7381a32852a7ec49117deedb300e552b24`. 새 npm package도 없다. `../potata-commerce`는 읽기만 한다.

- [x] T005 [P] Linux 이미지를 만든다 — `deploy/site/Dockerfile` `deploy/site/Dockerfile.dockerignore` `category:ultrabrain`
  **Goal**: 이미지가 만들어지고, 그 안에 `.env*`가 0개이며, `node` 사용자로 켜진다. build에 진짜 DB·저장소·메일·AI 값이 하나도 없다. 아래 「확인」의 명령이 모두 기대대로다.
  **References**:
  - `../potata-commerce/Dockerfile:2-8,21-31` — 단계를 나누는 모양, `npm ci`, `USER node`. `COPY . .`는 따르지 않는다
  - `package.json:10` — `npm ci`가 `prisma generate`를 부른다. `prisma/schema.prisma`와 `prisma.config.ts`가 먼저 있어야 한다
  - `package.json:52` — `prisma`는 개발용 package다. 실행 단계에서 그대로 `npm ci --omit=dev`를 하면 postinstall이 실패할 수 있다
  - `app/layout.tsx:2` — Google Fonts를 build 때 받는다. `lib/metadata.ts:8` — `NEXT_PUBLIC_BASE_URL`은 build 때 굳는다
  - `tsconfig.json:25-32` — build가 `**/*.ts`를 모두 검사한다. 시험 파일이 들어오면 시험용 파일까지 필요해진다
  **Must DO**:
  - 단계는 셋이다. `build`(전체 `npm ci` 뒤 `npm run build`, T006의 `migrate`도 이 단계를 쓴다) → `prod-deps`(`npm ci --omit=dev --ignore-scripts`) → `run`(마지막). `run`에는 `prod-deps`의 `node_modules`, `build`가 만든 `node_modules/.prisma`, `.next`, `public/`, `lib/`, `next.config.ts`, `package.json`만 둔다. `lib/`는 PR 102부터 `next.config.ts`가 불러온다
  - `.next`는 `node`가 쓸 수 있어야 한다(`--chown=node:node`). 실행 중에 `.next/cache`를 쓴다
  - `ARG NEXT_PUBLIC_BASE_URL`에 기본값을 두지 않고, 비어 있으면 build를 멈춘다. 가짜 DB 주소 `postgresql://build:build@127.0.0.1:9/build`는 build하는 `RUN` 한 줄에만 적고 `ENV`로 남기지 않는다. `NEXT_TELEMETRY_DISABLED=1`은 build와 실행 둘 다에 둔다(사용 통계가 밖으로 나가지 않게)
  - 켜는 명령은 `node_modules/.bin/next start -H 0.0.0.0 -p 3000`
  - 무시 목록은 `*`로 전부 뺀 뒤 `app` `components` `data` `emails` `lib` `public` `store` `types` `prisma/schema.prisma` `prisma/migrations` `auth.ts` `middleware.ts` `instrumentation.ts` `next.config.ts` `postcss.config.mjs` `prisma.config.ts` `tsconfig.json` `package.json` `package-lock.json`만 넣는다. 그 뒤에 `**/.env*` `**/*.pem` `**/*.test.ts` `**/*.test.tsx`를 다시 뺀다
  - 주석은 「왜」만 한국어로 짧게 적는다
  **Must NOT do**: 저장소 맨 위에 Dockerfile이나 `.dockerignore`를 두지 않는다. `output: standalone`을 쓰지 않는다. `package.json` · `next.config.ts` · `auth.ts`를 고치지 않는다. 비밀값을 `ARG`나 `ENV`로 받지 않는다.
  **직접 돌려 확인할 것**: ① `node_modules/.bin/prisma migrate deploy`가 openssl 없이 도는가. 안 되면 `build` 단계에만, **`npm ci`보다 앞에** 넣는다(설치 때 openssl을 보고 도구를 고를 수 있다). ② 그 도구가 network 없는 container에서 다시 받으려 하지 않는가. ③ `npm ci`는 npm 말고 Prisma의 도구 서버에도, ①이 필요하면 Debian 서버에도 접속한다. build 때뿐이고 운영과 무관하지만 Implementation Log에 적는다.
  **확인**:
  - [구현자] 위 무시 목록의 이름이 저장소에 모두 있다. `git diff --name-only`에 `deploy/site/` 밖의 파일이 없다
  - [주 모델] `docker build -f deploy/site/Dockerfile --target run --build-arg NEXT_PUBLIC_BASE_URL=https://localhost:15533 -t potata-site-check:t005 .` → exit 0
  - [주 모델] `docker run --rm --network none potata-site-check:t005 sh -c "id -un; find / -xdev -name '.env*' | wc -l"` → `node`, `0`
  - [주 모델] `docker image inspect --format '{{json .Config.Env}}' potata-site-check:t005`에 `DATABASE_URL` `SUPABASE` `RESEND` `REPLICATE` `SECRET`이 없다. 끝나면 이 tag를 지운다
  **QA Scenarios**:
  - Happy: `docker run --rm --network none potata-site-check:t005 node -e "require('sharp'); require('@prisma/client'); console.log('ok')"` → `ok`
  - Edge: `--build-arg` 없이 build → 0이 아닌 코드로 멈추고 `NEXT_PUBLIC_BASE_URL`을 알린다
  - Negative: `deploy/site/.env.check`에 `X=1`을 두고 build한 `build` 단계와 `run` 단계 모두 `/` 아래에 `.env.check`가 0개다(확인 뒤 그 파일을 지운다)
- [x] T006 [P] network와 앞단 서버, 가짜 바깥 서비스를 만든다 — `deploy/site/docker-compose.check.yml` `deploy/site/Caddyfile` `deploy/site/fake-outside.mjs` `deploy/site/fake-outside.test.ts` `category:ultrabrain`
  **Goal**: Approach의 그림과 같은 연결이고 host에 여는 port가 `127.0.0.1:15533` 하나다. caddy가 넘기는 곳은 `site:3000`과 `fake-outside:8080`뿐이며 인증서 발급 요청이 밖으로 나가지 않는다. `npx vitest run deploy/site/fake-outside.test.ts` → exit 0.
  **References**:
  - `../potata-commerce/docker-compose.production.yml:9-22,50-73` — healthcheck, caddy의 `cap_drop`/`cap_add`, `internal: true`. `../potata-commerce/docker-compose.check.yml:14-20` — 가짜 서버와 별명. `../potata-commerce/deploy/Caddyfile:2-5` — `admin off`
  - `lib/supabase-storage.ts:51-58,87-91` — 올리기 `POST /storage/v1/object/<bucket>/<path>`, 삭제 `DELETE /storage/v1/object/<bucket>`
  - `app/api/try-on/route.ts:36-39,133-158` — 결과는 `https://`로 시작해야 한다. 사진 주소는 `input.garment_image`로 온다
  - `node_modules/replicate/index.js:60,145-204,417-434` — `/v1` 주소, 0.5초마다 조회, 끝나는 상태. `node_modules/replicate/lib/predictions.js:40,84,101` — 만들기 · 조회 · 취소의 경로
  **Must DO — compose**:
  - `name: potata-site-check`. service는 `db` · `fake-outside` · `caddy` · `migrate` · `site`. `restart`는 넣지 않는다. network는 `inside: { internal: true }`와 `edge`이고 `edge`에는 caddy만 붙는다. caddy에만 `inside`의 별명 `api.replicate.com`을 준다
  - `db`: 사용자와 DB 이름 `potata`, 자료 폴더 `/var/lib/postgresql/data`는 `tmpfs`, healthcheck는 `pg_isready`
  - `caddy`: `127.0.0.1:15533:15533`만 연다. `/data`와 `/config`는 `tmpfs`(끄면 인증서도 사라진다). `site`를 `depends_on`에 넣지 않는다
  - `migrate`: T005의 `build` 단계, 명령 `node_modules/.bin/prisma migrate deploy`, 환경값 `DIRECT_URL`과 `CHECKPOINT_DISABLE=1`, network는 `inside`만. `up`에서 이름을 불러 한 번만 돌린다. **profile은 쓰지 않는다**(`docker compose config`에서 빠져 주소 검사를 피하게 된다)
  - `site`: T005의 `run` 단계, `init: true`, `cpus: 2`, `mem_limit: 1536m`과 같은 값의 `memswap_limit`, network는 `inside`만. `./caddy-root.pem`을 읽기 전용으로 넣고 `NODE_EXTRA_CA_CERTS`로 가리킨다. healthcheck는 container 안에서 `http://127.0.0.1:3000/api/health`
  - 환경값은 `env_file`이 아니라 service마다 이름을 하나씩 적는다. 비밀값과 `DATABASE_URL`만 `${이름:?이름}`으로 받고 나머지는 T007 「설정」의 값을 그대로 적는다. `migrate`의 `DIRECT_URL`은 `${DATABASE_URL:?DATABASE_URL}`이다. build 인자 `NEXT_PUBLIC_BASE_URL`은 두 service 모두 `https://localhost:15533`
  **Must DO — Caddyfile**: 전역에 `admin off` · `local_certs` · `skip_install_trust` · `auto_https disable_redirects`. `https://localhost:15533` → `site:3000`, `https://api.replicate.com` → `fake-outside:8080`, 두 곳뿐이다. 받은 `X-Forwarded-For`를 믿는 설정(`trusted_proxies`)과 응답 제한 시간은 넣지 않는다(T009가 이 둘을 확인한다).
  **Must DO — 가짜 서버**: `node:http`만 쓴다. `createFakeOutside({ now })`를 내보내고, 직접 실행했을 때만 8080을 연다(`scripts/smoke.ts:107`의 방식).
  - 모든 응답에 머리말 `x-potata-fake: potata-site-check`. `GET /__fake`는 200과 종류별 도착 수(`upload` `remove` `create` `poll` `cancel` `unknown`)만 준다. 받은 본문 · 머리말 · 사진은 저장하거나 출력하지 않는다
  - 올리기는 본문을 끝까지 읽은 뒤 200, 삭제는 200, 모르는 주소는 404
  - 만들기는 201과 `{ id, status: "starting" }`. `garment_image`에 `/slow-260.`이 있으면 만든 지 260초 뒤 `succeeded`, `/never.`가 있으면 취소될 때까지 `processing`, 그 밖에는 바로 `succeeded`. 결과 주소는 `https://fake-outside.invalid/result.png`. 취소하면 `canceled`
  **Must NOT do**: `network_mode` · `extra_hosts` · `privileged` · 이름 있는 volume을 쓰지 않는다. `db`나 `site`의 port를 host에 열지 않는다. `.env.local`이나 `.env`를 가리키지 않는다.
  **직접 돌려 확인할 것**: caddy가 위 capability 제한과 `tmpfs`로 켜지는가 · internal network와 edge에 함께 붙은 caddy의 port가 이 PC에서 열리는가.
  **확인**:
  - [구현자] 위 vitest와 `node --check deploy/site/fake-outside.mjs`, `npx tsc --noEmit`이 exit 0. 시험은 `// @vitest-environment node`로 하고 port 0에 켠 뒤 닫는다
  - [주 모델] `docker compose -f deploy/site/docker-compose.check.yml config --no-interpolate --quiet` → exit 0. caddy 이미지로 `caddy validate --config /etc/caddy/Caddyfile` → exit 0. 켠 뒤의 연결은 T007 · T008이 본다
  **QA Scenarios**(vitest):
  - Happy: `/slow-260.jpg`로 만들고 시계를 259초로 두면 `processing`, 260초면 `succeeded`와 `https://`로 시작하는 결과
  - Edge: `/never.jpg`는 1시간 뒤에도 `processing`이고, 취소하면 `canceled`이며 `cancel`이 1이다
  - Negative: Caddyfile에서 찾은 `reverse_proxy` 대상이 정확히 `site:3000`과 `fake-outside:8080` 둘이다. 모르는 주소는 404이고 `unknown`이 1 는다
- [x] T007 묶음을 켜고 끄는 도구를 만든다 — `deploy/site/check.mjs` `deploy/site/check.test.ts` `deploy/site/README.md` (depends on T004, T005, T006) `category:ultrabrain`
  **Goal**: `node deploy/site/check.mjs up`이 Approach의 순서로 켜고 exit 0, `down`은 `potata-site-check`의 것만 지우고 exit 0(두 번 불러도 같다). 중간에 실패해도 `down`이 된다. 허용되지 않은 주소가 있으면 켜지 않는다. `npx vitest run deploy/site` → exit 0.
  **References**:
  - `../potata-commerce/scripts/prodcheck.mjs:10-49` — 비밀값 만들기(`wx`, `0o600`), port 확인. **따르지 않는 것**: 39줄의 `...process.env`(창의 운영 값이 섞인다)와 11줄의 「있으면 다시 쓰기」
  - `scripts/smoke.ts:107-109` — 직접 실행했을 때만 도는 모양. 시험이 함수만 불러올 수 있다
  - `prisma.config.ts:5,12` — `.env.local`을 읽고 `DIRECT_URL`을 쓴다. 그래서 host에서 `prisma`를 부르지 않는다
  - `node_modules/pg-connection-string/index.js:40-56` — 주소 뒤의 `?host=`가 앞의 host를 이긴다. 앞만 보면 뚫린다
  - `prisma/schema.prisma:9-19,439-494` — 자료의 필수 칸(`updatedAt`은 DB 기본값이 없다). `app/api/auth/signup/route.ts:93` — bcrypt 10
  - `deploy/site/env-names.test.ts:32-47` — `| 설정 이름 |`으로 시작하는 첫 표를 읽는다. README에 같은 머리의 표를 더 만들지 않는다
  **Must DO — 주소 검사**(순수 함수 둘을 내보낸다. 비밀값이 든 원문은 출력하지 않고 service와 이름, 판정만 낸다):
  - `addressProblems(env)`: 이름이 아니라 **모든 값**을 본다. 허용 host는 `db` · `fake-outside` · `localhost` 셋뿐이고 정확히 같아야 한다
    1. 값 안의 `어떤것://…`은 전부 꺼내 `URL`로 읽고 host를 본다. 읽지 못하면 거절. 뒤에 `host`나 `hostaddr`가 붙어 있어도 거절
    2. `host=…` · `hostaddr=…` · `server=…` 모양의 connection string은 그 값을 본다
    3. `이름:port` · `사용자:비밀번호@이름` · `[IPv6]:port` · `//이름` 모양과, 글자로 끝나는 점 있는 이름(`db.example.com`) · IPv4도 host로 본다. 쉼표로 나뉜 값은 하나씩 본다
    4. 이름이 `URL` `URI` `HOST` `ENDPOINT` `DSN`으로 끝나는데 값이 비어 있지 않고 위 모양도 아니면 거절한다(점 없는 이름을 놓치지 않게). `true`와 `false`만 통과다(`AUTH_TRUST_HOST`)
    5. 주소가 아닌 것: `/`로 시작하는 파일 경로(`//`는 제외), `이름@도메인`만 있는 이메일, `22.21.1` 같은 판본 번호
  - `composeProblems(config)`: `docker compose config --format json`의 **모든 service**에서 `environment`와 `build.args`를 위 함수로 본다. 더해서 host에 여는 port는 `127.0.0.1:15533` 하나, `inside`는 `internal`, `edge`에는 caddy만, `extra_hosts`와 `network_mode`는 없음을 본다
  - **`api.replicate.com`의 예외**: 환경값의 허용 host에는 **넣지 않는다.** 환경값에 나오면 거절이다. 이 이름은 caddy의 `inside` 별명으로만 있을 수 있다. `composeProblems`는 직접 적은 별명이 caddy의 `api.replicate.com` 하나뿐인지 따로 본다. 그 길의 끝이 가짜 서버인지는 T006의 Caddyfile 시험과 T008의 표시가 증명한다
  - `up`은 켜기 전 compose의 최종 값을, 켠 직후 site의 실제 `process.env`를 본다. 뒤의 것이 틀리거나 `VERCEL`로 시작하는 이름이 있으면 바로 `down`하고 1로 끝난다
  - `up --bad-address`는 `DATABASE_URL`의 host를 `db.example.invalid`로 바꿔 **같은 길**을 간다. 아무것도 켜지 않고 1로 끝나야 정상이다
  **Must DO — 켜기와 끄기**:
  - `up`: ① `.env.check`가 이미 있거나 15533이 쓰이는 중이면 「먼저 down」을 알리고 1 ② 설정을 새로 만듦 ③ 주소 검사 ④ build ⑤ `db` `fake-outside` `caddy`를 이름으로 켜고 기다림 ⑥ 인증서 꺼내기 ⑦ `run --rm migrate` ⑧ 시험 자료 ⑨ `site`를 켜고 기다림 ⑩ 실제 환경값 검사. 실패하면 어느 단계인지와 「down을 실행하세요」를 알리고 1. 주소 검사에서 거절되면 켠 것이 없으므로 `.env.check`를 바로 지운다
  - 인증서는 `docker compose exec -T caddy cat <root.crt>`로 읽어 `deploy/site/caddy-root.pem`에 쓴다(`docker cp`는 `tmpfs`를 읽지 못할 수 있다). 내용이 인증서인지 보고, `root.key`는 읽지 않는다
  - `down`: 설정 파일 없이도 되게 `docker compose -p potata-site-check down --volumes --remove-orphans`를 쓰고, `.env.check`와 `caddy-root.pem`을 지운다. 이미지는 다음 build를 위해 남기고 README에 이름을 적는다
  - docker에는 창의 환경값을 통째로 넘기지 않는다. `PATH` · `SystemRoot` · `USERPROFILE` · `ProgramFiles` · `ProgramData` · `APPDATA` · `LOCALAPPDATA` · `TEMP` · `TMP`만 준다(없으면 뺀다). 설정은 `--env-file`로 준다
  **Must DO — 설정**: `.env.check`에는 매번 새로 만든 값(DB 비밀번호 · `AUTH_SECRET` · `AUTH_GOOGLE_SECRET` · `SUPABASE_SERVICE_ROLE_KEY` · `REPLICATE_API_TOKEN` · 시험 계정 비밀번호)과 `DATABASE_URL`(`postgresql://potata:<비밀번호>@db:5432/potata`)만 둔다. 값은 16진수로 만들어 `$`가 없게 한다. compose에 바로 적는 값: `AUTH_TRUST_HOST=true`, `NEXTAUTH_URL=https://localhost:15533`, `RATE_LIMIT_STORE=db`, `COMMERCE_ORDERS_ENABLED=false`, `COMMERCE_SCHEMA_READY=false`, `RESEND_API_KEY=`(빈 값), `SUPABASE_URL=http://fake-outside:8080`, `SUPABASE_PROFILE_BUCKET=profile-images`, `AUTH_GOOGLE_ID=potata-site-check`, `ADMIN_EMAILS=admin@potata-check.invalid`. 시험 계정 비밀번호는 site에 넘기지 않는다.
  **Must DO — 시험 자료**: `check.mjs`가 SQL을 만들어 `docker compose exec -T db psql -v ON_ERROR_STOP=1 -U potata -d potata`의 입력으로 준다. bcrypt는 저장소의 `bcryptjs`를 쓴다. 회원 4명과 관리자 1명은 이메일 확인과 프로필을 마친 상태(`emailVerified`, `onboardingCompletedAt`), 이메일은 모두 `@potata-check.invalid`. 상품은 `/home-banner.jpg` 1개, `https://fake-outside.invalid/slow-260.jpg` 1개, `https://fake-outside.invalid/never.jpg` 1개다.
  **Must NOT do**: `.env.local`을 읽거나 있는지 묻지 않는다. host에서 DB에 연결하지 않는다. `docker system prune` · volume이나 network의 일괄 삭제 · Docker 재시작을 하지 않는다. `potata-commerce-*`를 건드리지 않는다. 비밀값, compose 최종 값의 원문, SQL을 출력하지 않는다.
  **직접 돌려 확인할 것**: 인증서의 자리(예상 `/data/caddy/pki/authorities/local/root.crt`) · compose 파일 없이 `-p`만으로 `down`이 되는가 · 위 환경값만으로 docker가 도는가(모자라면 이름을 하나씩 더하고 이유를 적는다) · `config --format json`이 port, 별명, build 인자를 어떤 모양으로 내는가.
  **확인**:
  - [구현자] `node --check deploy/site/check.mjs`, 위 vitest, `npx tsc --noEmit`, `npm run lint`가 exit 0. 인자 없이 부르면 사용법과 1
  - [주 모델] `up` → 0, `docker ps --format '{{.Names}} {{.Ports}}'`에서 우리 것 가운데 host port는 `127.0.0.1:15533` 하나. `down` → 0, 다시 `down` → 0. 그 뒤 `docker ps -a`와 `docker network ls`에 `potata-site-check` 0개, 두 파일 없음, 다른 container의 ID 그대로
  - [주 모델] `docker compose -p potata-site-check logs caddy`에 `acme-v02`와 `zerossl`이 0건
  **QA Scenarios**:
  - Happy(vitest): `postgresql://potata:ab@db:5432/potata`, `http://fake-outside:8080`, `https://localhost:15533`, `true`, 빈 값, 이메일, 파일 경로, `22.21.1` → 문제 0
  - Edge(vitest): `db.example.invalid:5432` · `host=evil.test port=5432` · `postgresql://a:b@db/x?host=evil.test` · `u:p@evil.test` · `10.0.0.5` · `https://localhost.evil.test` · `REDIS_HOST=cache` · 이름이 `NOTE`인 `see https://evil.test` · `REPLICATE_URL=https://api.replicate.com`이 모두 거절된다. `migrate`에만 나쁜 값이 있어도, site에 별명이 하나 더 있어도, `0.0.0.0:15533`으로 열어도 거절된다. 돌려준 글에 비밀번호가 없다
  - Negative([주 모델]): `up --bad-address` → 1, 출력에 `DATABASE_URL`은 있고 비밀번호는 없으며 container 0개. `up`을 ⑦에서 끊은 뒤 `down` → 0. 창에 `DATABASE_URL`을 가짜 이름(`postgresql://x:x@shell.example.invalid/x`)으로 두고 `up` → 정상이고 site의 host는 `db`
- [x] T008 안전과 로그인을 확인하는 `verify`를 만든다 — `deploy/site/check.mjs` `deploy/site/check.test.ts` (depends on T001, T002, T003, T007) `category:ultrabrain`
  **Goal**: `node deploy/site/check.mjs verify` → 항목마다 `PASS`, 하나라도 `FAIL`이면 1, 모두 통과하면 0이다.
  **References**:
  - `scripts/smoke.ts:36-69,92-104` — 7개 확인. 고치지 않고 `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/smoke.ts https://localhost:15533`으로 그대로 부른다(`package.json:15`와 같은 명령)
  - `node_modules/next-auth/react.js:152-161` · `node_modules/@auth/core/lib/utils/cookie.js:45-69` — 로그인 요청의 모양과 cookie 이름
  - `lib/auth-providers.ts:21-24,53-56` — 10분에 이메일당 10번, 발신지당 50번. `verify`는 로그인을 2번만 한다
  - `middleware.ts:26-46` — `/admin`과 `/mypage`의 이동. 두 complete `route.ts`(`benefits` 14-15줄, `payment-reviews` 10줄) — 상대 경로
  **Must DO — 순서**: 격리 → 인증서 → smoke → 이동 주소 → 로그인. **격리가 하나라도 실패하면 거기서 멈추고** 뒤의 확인을 하지 않는다.
  - **격리**: 탐침은 셋이다. `example.com`은 이름 찾기, `1.1.1.1:443`과 `host.docker.internal:15533`은 TCP 연결이고 각각 5초다. 같은 탐침 코드를 ① `docker compose exec -T site node -e …`로 돌려 **셋 다 실패** ② `docker run --rm --network potata-site-check_edge <위 node 이미지> node -e …`로 돌려 **셋 다 성공**해야 PASS다. 탐침은 결과를 JSON으로 내고, JSON이 없거나 셋이 다 없으면 「막혔다」가 아니라 `FAIL`이다. 이 PC로 가는 길은 우리 port로만 본다(다른 DB에 접속하지 않는다)
  - **인증서**: site 안에서 `fetch("https://api.replicate.com/__fake")`가 200이고 `x-potata-fake`가 `potata-site-check`다. 인증서 확인을 끄지 않은 채로다
  - **이동 주소**(로그인 없이): `/admin`의 `Location`이 `https://localhost:15533/login`으로 시작한다. 공급자 목록의 모든 `callbackUrl`이 `https://localhost:15533/`로 시작한다. 두 complete 주소는 307이고 `Location`이 정확히 `/admin/benefits?stepUp=failed`, `/admin/payments?stepUp=failed`다
  - **로그인**: `/api/auth/csrf` → `/api/auth/callback/credentials`(form, `X-Auth-Return-Redirect: 1`)로 회원 1명이 로그인한다. `__Secure-`로 시작하는 session cookie가 `Secure`이고, 그 cookie로 `/api/auth/session`의 이메일이 같으며 `/mypage`가 200이다
  - 이 PC에서 보내는 요청은 `node:https`에 `ca: caddy-root.pem`을 주고, smoke에는 `NODE_EXTRA_CA_CERTS`로 준다. 따라가기(redirect)를 하지 않아 받은 `Location` 글자를 그대로 본다
  - 판정 가운데 순수한 것(탐침 JSON 두 개 → PASS/FAIL)은 함수로 내보내 `check.test.ts`에서 시험한다
  **Must NOT do**: `NODE_TLS_REJECT_UNAUTHORIZED=0`이나 `rejectUnauthorized: false`를 쓰지 않는다. cookie, token, 비밀번호를 출력하지 않는다. 실패한 확인을 다시 해 통과로 만들지 않는다. 사용자의 Chrome을 열지 않는다. T009의 긴 요청 · 사진 · 횟수 제한 · DB 끊김을 여기서 만들지 않는다.
  **직접 돌려 확인할 것**: internal network에서 `example.com`과 `host.docker.internal`의 이름이 풀리는가, `edge`에서 `host.docker.internal:15533`이 이 PC의 `127.0.0.1` port에 닿는가. 이름만 풀리고 연결은 안 되는 경우에도 기준을 낮추지 말고 `FAIL`로 두고 보고한다.
  **확인**:
  - [구현자] `node --check deploy/site/check.mjs`, `npx vitest run deploy/site`, `npx tsc --noEmit`, `npm run lint`가 exit 0. 켜지 않은 상태의 `verify` → 1과 「먼저 up」
  - [주 모델] `up` → `verify` → `down`이 모두 0이고 smoke가 `전체 7개 통과`다. `verify`를 이어서 두 번 해도 0이다
  **QA Scenarios**:
  - Happy([주 모델]): 켠 뒤 `verify` → 모든 줄이 `PASS`, 0
  - Edge(vitest): 대조 container의 탐침 하나가 실패하면 site가 다 막혀 있어도 `FAIL`이다. 빈 결과와 깨진 JSON도 `FAIL`이다
  - Negative([주 모델]): `docker network connect potata-site-check_edge <site container>`로 길을 연 뒤 `verify` → 1이고 smoke부터는 실행되지 않는다(확인 뒤 `down`). 틀린 비밀번호로 한 번 로그인하면 session cookie가 없다(`verify`에 넣는다)

**Checkpoint**: `up` → `verify` → `down`이 모두 exit 0이고 `docker ps`에 `potata-site-check`가 0개다.

## Phase 3: 무거운 확인과 메모리 숫자

> **[구현자]** · **[주 모델]** · **직접 돌려 확인할 것**의 뜻은 Phase 2와 같다. 줄 번호는 `feat/site-container`의 Phase 2가 끝난 코드 기준이다. 한도에 걸려도 앱 코드를 고치지 않는다(T012의 한 파일만 예외).

- [x] T009 긴 요청, 사진, 횟수 제한, DB 끊김을 `verify`에 더한다 — `deploy/site/check.mjs` `deploy/site/check.test.ts` `deploy/site/fake-outside.mjs` `deploy/site/README.md` (depends on T008) `category:ultrabrain`
  **Goal**: 새로 `up`한 뒤 `node deploy/site/check.mjs verify` → 지금의 10개 확인에 이어 아래를 이 순서로 모두 `PASS`하고 exit 0이다. `npx vitest run deploy/site` → exit 0.
  - **AI 피팅**(동시 2건): 260초 요청은 200과 결과 주소, 끝나지 않는 요청은 270초를 넘겨 504 `TRY_ON_TIMEOUT`이고 가짜 서버에 취소 요청 1건이 도착한다.
  - **사진**: 5MB 이하 · 2,500만 화소에 가까운 JPEG 올리기 200과 가짜 저장소 도착 1건, `/_next/image`의 로컬 사진 200과 `image/*`.
  - **횟수 제한**: 10분 창의 앞쪽에서 시작해 이메일과 `x-forwarded-for`를 매번 바꿔 틀린 로그인 50번 → 그다음 **맞는 비밀번호도 실패**한다(거짓 머리말이 통하지 않는다). 다른 로그인 확인을 모두 마친 뒤에 한다.
  - **DB 끊김**: 맨 마지막에 시험 DB를 멈추고, 이미 로그인한 cookie로 `/mypage`를 열면 안내 화면 200이다. 자료가 메모리에만 있으므로 `verify`를 다시 하려면 `down` → `up`부터 한다.
  **References**:
  - `deploy/site/check.mjs:250-282,339-361` — 더 쓸 요청 함수(시간 제한 10초 고정, form만 보냄), `login`, 회원 로그인 순서
  - `app/api/try-on/route.ts:14,23-26,46-49,110-129` — 270초, 사진 글자 3MB, 회원당 1시간 20번 · 하루 10번, 전체 하루 100번. 상품은 `imageUrl`이 DB와 같고 `https://`여야 한다. 동시 실행 제한은 없다
  - `app/api/users/me/avatar/route.ts:11-18,73-101,114-121` — `POST /api/users/me/avatar`, multipart의 `image` 칸. JPEG · PNG · WebP, 5MB(5×1024×1024), 회원당 5분에 20번. 같은 회원이 동시에 올리면 409다. 이름의 확장자와 형식이 맞아야 한다
  - `lib/image-normalize.ts:5-6,47-61` — 2,500만 화소, 한 변 8,000 이하. 방향을 바로잡고 다시 저장한다
  - `lib/auth-providers.ts:21-24,53-56` — 10분에 발신지당 50번을 **먼저** 세고, 막히면 이메일당 10번은 세지 않는다. `lib/rate-limit.ts:84-86` — 창은 시계의 10분 단위로 끊긴다
  - `lib/rate-limit.ts:163-167` — 발신지는 `x-forwarded-for`의 **첫 값을 그대로 믿는다**. 그래서 안전은 앞단 서버가 받은 값을 버리는 데 달려 있다. `deploy/site/Caddyfile:8-10`에 `trusted_proxies`가 없다
  - `middleware.ts:7-20` · `lib/i18n/shell-messages.ts:4` · `lib/i18n/locale.ts:2-4` — 안내 화면과 그 글. cookie `potata-language=ko`가 있어야 한국어다
  - `node_modules/replicate/index.js:177-195` — 시간이 지나면 취소를 한 번 보낸다
  **한도 계산**(새 자료 기준):

  | 한도 | `verify`가 쓰는 양 | 결과 |
  |---|---|---|
  | AI 피팅 회원당 1시간 20 · 하루 10 · 전체 하루 100 | member1 1번, member2 1번 | 걸리지 않음 |
  | 사진 회원당 5분 20 | member3 1번 | 걸리지 않음 |
  | 로그인 이메일당 10분 10 | member1 2번, member2·3 각 1번, member4 2번 | 걸리지 않음 |
  | 로그인 발신지당 10분 50 | 틀린 로그인 앞에 많아야 5번, 틀린 로그인 50번 | 마지막 1번은 반드시 51번째 뒤 |

  **Must DO**:
  - 요청 함수에 머리말, 본문(bytes와 그 형식), 시간 제한을 고를 수 있게 하고 응답의 `content-type`과 본문을 돌려준다. 기존 10개 확인의 결과는 바꾸지 않는다. 가짜 서버의 도착 수는 `fake-outside` container 안에서 읽고 앞뒤의 **차이**로 본다
  - **AI 피팅**: member1은 상품 2(`slow-260`), member2는 상품 3(`never`)을 동시에 보낸다. 요청의 시간 제한은 290초다. 앞의 것은 260초 이상 걸려 200과 `https://`로 시작하는 `output`, 뒤의 것은 270초 이상 걸려 504와 `code`. 도착 수는 `create` +2, `cancel` +1. 두 요청이 모두 끝난 뒤 판정한다
  - **사진**: 저장소의 `sharp`로 4,900×5,100(2,499만 화소) JPEG를 만든다. 잡음을 넣어 4MB 이상 5MB 이하로 맞추고 크기를 확인한다. 휴대폰 사진처럼 방향 정보 6을 넣는다(전체를 메모리에 펼치게 된다). member3이 `photo.jpg`로 올려 200, `upload` +1. 이어서 `/_next/image?url=%2Fhome-banner.jpg&w=640&q=75` → 200과 `image/`로 시작하는 형식. 만든 사진은 파일로 남기지 않는다
  - **횟수 제한**: ① 창이 시작된 지 5초~5분이면 바로, 아니면 다음 창의 5초까지 기다리고 기다린다고 알린다 ② member4가 **맞는 비밀번호로 성공**한다(대조) ③ 없는 이메일 50개로 틀린 로그인 50번. `x-forwarded-for`는 `203.0.113.1`~`203.0.113.50`. 매번 session cookie가 없고 사유가 `CredentialsSignin`이다 ④ member4가 또 다른 `x-forwarded-for`로 맞는 비밀번호를 넣어 같은 사유로 실패한다 ⑤ ②부터 ④까지가 같은 10분 창이 아니면 `FAIL`이다
  - **DB 끊김**: 멈추기 전에 member1의 cookie와 `potata-language=ko`로 `/mypage`가 200이고 안내 글이 **없음**을 본다. `compose stop db` 뒤 같은 요청(시간 제한 30초)이 200이고 `로그인 상태를 잠시 확인하지 못했습니다`가 있다
  - 기다릴 시간(지금 시각 → 기다릴 ms)과 「같은 창인가」는 순수 함수로 내보내 `check.test.ts`에서 시험한다. README에 「`verify`는 DB를 멈춘 채 끝나므로 다시 하려면 `down` → `up`」을 적는다
  - `fake-outside.mjs`는 필요한 것이 이미 있다. 고칠 까닭이 없으면 그대로 둔다
  **Must NOT do**: 앱 코드, 한도, Caddyfile을 고치지 않는다. 실패한 요청을 다시 보내 통과로 만들지 않는다. DB의 횟수 기록을 지우지 않는다. cookie, 비밀번호, 받은 본문을 출력하지 않는다. 사진 올리기에 member1을 쓰지 않는다(바뀐 사진 주소가 `/mypage` 확인에 섞인다).
  **직접 돌려 확인할 것**: ① 이 PC와 container의 시계 차이가 5초보다 작은가 ② DB container가 멈췄을 때 `/mypage`가 30초 안에 답하는가(이름 찾기와 연결 대기 5초가 겹칠 수 있다) ③ 위 `sharp` 설정으로 4~5MB가 나오는가.
  **확인**:
  - [구현자] `node --check deploy/site/check.mjs`, `npx vitest run deploy/site`, `npx tsc --noEmit`, `npm run lint`가 exit 0. 사진을 만드는 함수는 시험에서 한 번 불러 크기, 화소, 방향 정보를 본다. 실제 묶음에 대고 한 확인은 「하지 않음」으로 적는다
  - [주 모델] `down` → `up` → `verify` → 모두 0. 그 뒤 `down` → 0
  **QA Scenarios**:
  - Happy([주 모델]): 위 명령 → 모든 줄이 `PASS`, 0
  - Edge(vitest): 창이 시작된 지 1초 · 5초 · 299초 · 301초 · 599초일 때 기다릴 시간이 각각 4초 · 0 · 0 · 304초 · 6초다. 창의 경계를 넘긴 두 시각은 「같은 창」이 아니다
  - Negative([주 모델]): Caddyfile의 `reverse_proxy site:3000`에 받은 `x-forwarded-for`를 그대로 넘기는 줄(`header_up X-Forwarded-For {http.request.header.X-Forwarded-For}`)을 잠깐 넣고 `up` → `verify`하면 횟수 제한에서 `FAIL`, 1이다(확인 뒤 되돌리고 `git diff --exit-code -- deploy/site/Caddyfile` → 0). DB가 멈춘 채 `verify`를 다시 하면 1이다
- [x] T012 상품 화면을 요청마다 그린다고 분명히 적는다 — `app/product/[id]/page.tsx` `app/product/[id]/page.test.ts` (depends on T009) `category:quick`
  **Goal**: build 때 DB가 없어도 묶음의 `/product/1`이 200이다. `npx vitest run "app/product/[id]/page.test.ts"` → exit 0.
  **References**:
  - `app/product/[id]/page.tsx:3-17` — 고칠 곳. build 때 상품을 읽지 못하면 목록이 `[]`가 되고, Next가 이 화면을 미리 만들어 두는 화면으로 정한다. `app/layout.tsx:36`이 요청마다 cookie를 읽는 것과 부딪혀 실행 때 `DYNAMIC_SERVER_USAGE` 500이 난다
  - `app/admin/dynamic-rendering.test.ts:28-33` — 관리자 화면이 쓰는 같은 한 줄과 그 시험
  **Must DO**: `revalidate` · `dynamicParams` · `generateStaticParams`와 쓰지 않게 된 `getAllProducts` import를 뺀다. `export const dynamic = "force-dynamic";` 한 줄과 왜인지 짧은 한국어 주석을 둔다. 시험을 먼저 써서 고치기 전 실패를 기록한다. 시험은 `@/lib/products`와 `ProductDetailClient`를 mock해 DB 없이 돈다.
  **Must NOT do**: `ProductDetailPage`의 내용, `lib/products.ts`, `app/layout.tsx`, `app/loading.tsx`, 다른 화면을 고치지 않는다. build 때 진짜 DB를 연결해 피하지 않는다.
  **직접 돌려 확인할 것**: 없는 상품의 응답 번호. `app/loading.tsx`가 있어 Next가 화면을 나눠 보내면 안내 화면이 404가 아니라 200으로 나갈 수 있다. 200이면 고치지 말고 운영의 같은 주소를 `curl`로 한 번 읽어 견준다. 운영도 200이면 원래 동작으로 Implementation Log에 적고, 운영이 404면 `FAIL`로 보고한다.
  **확인**:
  - [구현자] 위 vitest, `npx tsc --noEmit`, `npm run lint`가 exit 0. 닿지 않는 가짜 DB 주소로 `npm run build` → exit 0이고 화면 목록에서 `/product/[id]` 앞의 표시가 `ƒ`(요청마다 그림)다
  - [주 모델] `down` → `up`으로 이미지를 새로 만든 뒤 `curl -sk -w '%{http_code}' https://localhost:15533/product/1` → 200이고 본문에 상품 이름 `Basic`이 있다. `/product/no-such-product` → 404(위 「직접 돌려 확인할 것」). 이어서 `node deploy/site/check.mjs measure` → ② 「홈·목록·상세」가 300건 모두 성공하고 `정상`이다(T010의 측정과 한 번에 한다). Vercel에서 build가 되는지는 F7이 본다
  **QA Scenarios**:
  - Happy(vitest): 화면 파일의 `dynamic`이 정확히 `"force-dynamic"`이다(고치기 전에는 실패)
  - Edge([주 모델]): 켠 뒤 `/product/2`와 `/product/3`도 200이다. build 때 없던 상품이다
  - Negative(vitest): 화면 파일이 `generateStaticParams` · `revalidate` · `dynamicParams`를 내보내지 않는다. 상품이 없으면 `notFound`가 불린다
- [x] T010 사이트의 메모리와 DB 연결 수를 잰다 — `deploy/site/check.mjs` `deploy/site/check.test.ts` `deploy/site/docker-compose.measure.yml` `deploy/site/README.md` (depends on T009, T012) `category:ultrabrain`
  **Goal**: `node deploy/site/check.mjs measure`가 상황마다 site를 새로 켜 `memory.stat`의 `anon` 최댓값, `memory.peak`, `oom_kill` 횟수, 최대 DB 연결 수를 표로 내고 exit 0이다. 잰 요청에 실패가 1건이라도 있으면 그 상황은 무효다. `npx vitest run deploy/site` → exit 0.
  - **시작**: `verify`가 DB를 멈추고 로그인 횟수를 다 쓴 채 끝나므로, `measure`는 스스로 `down` → `up`으로 새 자료를 만든 뒤 잰다.
  - **조건**: CPU 2개, 메모리 상한 1,536MB. `memory.peak`에는 파일 cache가 들어 크게 나온다고 함께 적는다.
  - **상황**: ① 켠 뒤 60초 쉼 ② 홈·목록·상세를 동시 20개, 모두 300번 ③ 큰 사진 올리기 동시 4건(회원 4명) ④ cache에 없는 사진 크기 동시 8건 ⑤ AI 피팅 4건이 도는 동안 ③과 ④를 함께. 이어서 ⑤를 상한 1,024MB로 다시 해 OOM이 0인지 본다. OOM이 나면 실패로 숨기지 않고 결과로 적는다.
  - **연결 수**: 최대 2, 쉬고 10초 뒤 0.
  **References**:
  - `deploy/site/docker-compose.check.yml:67-70,90-94` — `cpus`, 메모리 상한, 5초마다 도는 healthcheck. 이 확인은 같은 container 안에서 node를 새로 켜고(메모리가 섞인다) `app/api/health/route.ts:14`에서 DB를 조회한다. 연결은 `lib/prisma.ts:18-20`에서 5초 쉬어야 닫히므로 **healthcheck를 켜 둔 채로는 「10초 뒤 0」을 볼 수 없다**
  - `deploy/site/check.mjs:128-159,169-216` — docker에 넘기는 환경값, `down`, `up`. `:246-248`의 `siteNode`는 site 안에서 node를 켜므로 재는 동안 쓰지 않는다
  - `app/layout.tsx:36` · `app/page.tsx` · `app/shop/page.tsx` · `app/product/[id]/page.tsx` — cookie를 읽어 요청마다 그린다. 주소는 `/`, `/shop`, `/product/1`
  - `node_modules/next/dist/shared/lib/image-config.js:82-91,121-123` — 허용 폭 8개(640 · 750 · 828 · 1080 · 1200 · 1920 · 2048 · 3840), 품질 75
  - `node_modules/next/dist/server/image-optimizer.js:859` — 머리말 `X-Nextjs-Cache`
  - `../potata-commerce/scripts/measure.mjs:50-69,88` — 실패가 있으면 값을 버리는 모양. Windows의 process 메모리를 재는 방식은 따르지 않는다
  **한도 계산**: 로그인은 처음에 회원 4명이 한 번씩 하고 cookie를 끝까지 쓴다(비밀 키와 DB가 그대로라 site를 새로 켜도 유효하다). 사진은 회원당 ③ 3번, ⑤ 3번, 다시 하는 ⑤ 3번으로 모두 합쳐도 9번이라 5분 20번 안이다. AI 피팅은 회원당 2번, 전체 8번이라 1시간 20 · 하루 10 · 전체 100 안이다. 같은 회원의 사진은 한 번에 하나만 보내므로 409가 나지 않는다.
  **Must DO — 켜기**:
  - `docker-compose.measure.yml`에는 `site`의 `mem_limit`과 `memswap_limit`을 `${SITE_MEMORY:?SITE_MEMORY}`로, healthcheck를 `disable: true`로만 적는다. `check.mjs`가 두 compose 파일을 함께 주고 `SITE_MEMORY`에 `1536m` 또는 `1024m`만 넘긴다. `up`과 `verify`는 이 파일을 쓰지 않는다
  - 상황마다 site만 `up -d --no-deps --no-build --force-recreate`로 새로 만든다(사진 cache와 `memory.peak`도 새로 시작한다). ①은 켜자마자 표본을 읽기 시작한다. `/api/health`가 200이 될 때까지 60초 안에서 기다린 뒤 상황을 시작한다. container 안의 `/sys/fs/cgroup/memory.max`가 정한 상한과 같은지 본다
  **Must DO — 재기**:
  - site 안에서는 `sh`, `grep`, `cat`만 쓴다. `docker compose exec -T site sh -c 'while read -r _; do …; done'` 하나를 상황 내내 열어 두고, 이 PC에서 0.2초마다 한 줄을 넣어 `anon` · `memory.peak` · `oom_kill`을 받는다. 입력을 닫으면 끝난다. 짧은 상황도 끝난 뒤 3초는 더 읽는다
  - DB 연결 수는 같은 방식으로 db container에서 0.5초마다 센다: `pg_stat_activity`에서 `datname = 'potata'`이고 `client_addr <> '127.0.0.1'`인 행(재는 연결과 DB의 자기 확인은 빠진다). 상황이 끝나고 요청 없이 10초 쉰 뒤의 값을 따로 적는다
  - ② 세 주소를 100번씩, 늘 20개가 돌게 한다. ③ T009의 사진을 회원 4명이 한 장씩 동시에, 3번 이어서 한다. ④ `/home-banner.jpg`를 위의 폭 8개로 한꺼번에 받고 모두 `X-Nextjs-Cache: MISS`인지 본다
  - ⑤ 회원 4명이 상품 2(260초)를 2.9MB 안팎의 `userImage`로 보낸다. 가짜 서버의 `create`가 4 늘어난 것을 본 뒤 ③과 ④를 함께 시작한다. ③과 ④가 끝났을 때 AI 피팅 4건이 아직 돌고 있어야 한다
  **Must DO — 판정**(순수 함수로 내보내 시험한다):

  | 판정 | 언제 | 종료 코드 |
  |---|---|---|
  | `정상` | 요청 실패 0, OOM 0, site가 처음 켠 그대로(같은 container ID와 시작 시각), 표본 10개 이상이고 빈틈 2초 이하, 연결 최대 2 이하이고 쉰 뒤 0 | 0 |
  | `OOM` | `oom_kill`이 1 이상이거나 docker가 `OOMKilled`로 적음. 그때까지의 값, 실패한 요청 수, 종료 코드를 함께 적는다 | 상한 1,024MB면 0, 1,536MB면 1 |
  | `무효` | 그 밖의 모든 것: 요청 실패, OOM이 아닌 멈춤이나 다시 켜짐(node 자신의 메모리 부족 포함), 표본 부족, 연결 조건 어김, ⑤의 겹침 실패 | 1 |

  - 한 상황이 `무효`나 `OOM`이어도 나머지를 잰 뒤 표를 모두 내고 끝난다. 같은 상황을 다시 재지 않는다. 표의 칸은 상황 · 상한 MB · `anon` 최대 MB · `memory.peak` MB · `oom_kill` · 연결 최대 · 쉰 뒤 연결 · 요청 성공/전체 · 표본 수(최대 간격) · 판정(이유)이다. MB는 1,024×1,024다. 읽지 못한 값은 0이 아니라 `미수집`이다
  - 표 아래에 한 줄씩 적는다: `memory.peak`에는 파일 cache가 들어 있다 · 0.2초 사이의 짧은 솟음은 놓칠 수 있고 `memory.peak`이 그 위쪽 한계다 · healthcheck를 끄고 쟀다 · ④의 사진은 100만 화소쯤이라 큰 상품 사진의 값이 아니다
  **Must NOT do**: `docker stats`의 값을 `anon`으로 적지 않는다. 재는 동안 site 안에서 node를 켜지 않는다. 한도를 피하려고 DB를 고치지 않는다. `restart`를 넣지 않는다. 결과 파일을 저장소에 만들지 않는다.
  **직접 돌려 확인할 것**: ① 위 세 cgroup 파일이 site 안에서 `node` 사용자로 읽히는가. `memory.peak`은 오래된 kernel에 없을 수 있다 — 없으면 `미수집` ② 두 compose 파일을 함께 줄 때 상한이 바뀌고 healthcheck가 꺼지는가 ③ 표본 읽기가 부하 중에도 빈틈 2초 이하인가 ④ OOM 때 docker가 `OOMKilled`를 적는가 ⑤ 새로 켠 site의 주소가 바뀌어도 caddy가 바로 따라가는가.
  **확인**:
  - [구현자] `node --check deploy/site/check.mjs`, `npx vitest run deploy/site`, `npx tsc --noEmit`, `npm run lint`가 exit 0
  - [주 모델] T012 뒤에 `measure`를 처음부터 다시 돌린다(첫 측정은 상품 화면 500으로 ②가 무효였다) → 0, 표에 여섯 줄. ⑤가 두 번이라 약 9분은 줄일 수 없고 전체는 12분 안팎으로 본다. `measure` 뒤 `down` → 0, `docker ps -a`에 `potata-site-check` 0개
  **QA Scenarios**:
  - Happy([주 모델]): 켜 둔 묶음이 있을 때와 없을 때 모두 `measure` → 0. 1,536MB의 다섯 줄이 `정상`, 1,024MB의 줄은 `정상` 또는 `OOM`
  - Edge(vitest): 1,024MB에서 요청 4건 실패와 `oom_kill` 1 → `OOM`과 종료 0. 같은 값이 1,536MB면 종료 1. 표본이 끊긴 뒤 `OOMKilled`만 참이어도 `OOM`
  - Negative(vitest): 실패 1건 → `무효`와 종료 1. 시작 시각이 다름 · 표본 9개 · 빈틈 2.1초 · 연결 3개 · 쉰 뒤 연결 1개도 각각 `무효`. 빈 표본은 0MB가 아니라 `미수집`
  - Negative([주 모델]): ② 도중에 `docker kill`로 우리 site만 끄면 그 줄이 `무효`이고 나머지를 잰 뒤 1로 끝난다
- [x] T011 Medusa 묶음의 메모리를 재고 4GB 판단을 적는다 — `docs/work-plans/site-container-local.md` (depends on T010) `category:writing`
  **누가**: 코드가 아니라 **[주 모델]** 이 직접 재고 적는 일이다. 구현자에게 맡기지 않는다.
  **Goal**: Implementation Log에 T010의 표, Medusa 묶음의 값, 아래 계산이 있다. 고르지는 않는다. 아래 「확인」이 모두 기대대로다.
  - **Medusa**: 먼저 `docker ps`와 port로 `potata-commerce-prodcheck`를 다른 창이 쓰는지 본다. 쓰는 중이면 켜지 않고 `미수집 — 다른 창이 사용 중`으로 적는다. 비어 있으면 새 창에서 그 저장소의 `node scripts/prodcheck.mjs up`으로 켜 container마다 T010과 같은 값을 쉼과 `/health` · 상품 목록 동시 10개에서 재고 `down`한다. 관리자 화면을 쓰는 중의 값은 `미수집`으로 적는다. 파일을 고치지 않고 volume을 지우지 않으며 `potata-commerce-postgres` · `potata-commerce-redis`를 건드리지 않는다.
  - **계산**: 한 대 = 사이트 최대 + Medusa 묶음 최대. 두 대 = 사이트만. 각각 새 판본을 올릴 때 사이트가 잠시 둘인 경우도 적는다. 3GB(4GB의 75%) 이하면 「된다」, 넘으면 「안 된다」로 적고 이 기준은 가정이라고 밝힌다. 시험 DB와 가짜 서버는 뺀다. 백업 실행의 몫은 `미수집`이다. 이미 기록된 695MB는 Windows에서 잰 Medusa process 하나의 값이라 묶음의 값으로 쓰지 않는다.
  **References**:
  - `../potata-commerce/scripts/prodcheck.mjs:7-8,51-64` — port 15443 · 15480 · 15490, `up`은 build와 DB 구조 적용까지 한다. `down`은 volume을 남긴다
  - `../potata-commerce/docker-compose.production.yml:9-69` · `docker-compose.check.yml:13-20` — 잴 것은 `postgres` · `redis` · `medusa` · `caddy`. `fake-s3`는 뺀다. 메모리 상한은 없다
  - `../potata-commerce/deploy/Caddyfile:36-51` — 앞단이 여는 주소는 `/health`와 `/store/potata-catalog`. `../potata-commerce/src/api/store/potata-catalog/route.ts:9-17` — 목록에는 읽기 key와 `region_id`가 필요하다
  **Must DO — 순서**:
  1. **다른 창 확인**: `docker ps -a --format '{{.ID}} {{.Names}} {{.Status}}'`를 적어 둔다. `potata-commerce-prodcheck`로 시작하는 것이 하나라도 있거나(멈춘 것 포함) 15443 · 15480 · 15490 가운데 쓰이는 port가 있으면 켜지 않는다. `git -C ../potata-commerce status --short`도 적어 둔다
  2. 우리 묶음을 `down`한 뒤 `up`한다. 실패하면 고치지 않고 `down`한 다음 `미수집 — <이유>`로 적는다. 비밀값 파일을 열거나 다시 만들지 않는다
  3. **재기**: 네 container에서 아래를 동시에 60초씩 돌린다. 쉼은 켜고 60초 뒤, 부하는 앞단 `https://localhost:15443`으로 60초 동안 `/health`와 상품 목록을 반씩, 늘 10개가 돌게 보낸다. 부하를 보내는 script는 저장소 밖 임시 폴더에 두고, 앞단 인증서는 caddy container의 `/data/caddy/pki/authorities/local/root.crt`를 읽어 믿는다
     ```bash
     docker exec <container> sh -c 'm=0; i=0; while [ $i -lt 300 ]; do a=$(grep "^anon " /sys/fs/cgroup/memory.stat | cut -d" " -f2); [ "$a" -gt "$m" ] && m=$a; i=$((i+1)); sleep 0.2; done; echo "anon_max=$m"; cat /sys/fs/cgroup/memory.peak; grep "^oom_kill " /sys/fs/cgroup/memory.events'
     ```
     DB 연결은 부하 중에 `postgres` container의 `pg_stat_activity`에서 T010과 같은 조건(`datname`만 `potata_commerce`)으로 1초마다 세어 최댓값을 적는다
  4. 상품 목록의 읽기 key와 지역 번호는 그 묶음의 DB에서 `SELECT`로 읽고 출력하지 않는다. 없으면 자료를 넣지 않고 「상품 목록 부하」를 `미수집 — 묶음에 자료 없음`으로 적고 `/health`만 잰다. 있으면 목록의 상품 수를 함께 적는다
  5. 요청에 실패가 1건이라도 있거나 container가 다시 켜졌으면 그 부하의 값은 쓰지 않고 이유를 적는다. 끝나면 `node scripts/prodcheck.mjs down`
  **Must DO — 적을 표**:
  - Medusa: container · 쉼 `anon` 최대 MB · 부하 `anon` 최대 MB · `memory.peak` MB · `oom_kill` · 연결 최대. 아래에 `anon` 합계(container마다 큰 쪽을 더한다), 상품 수, 「healthcheck가 켜진 채로 쟀다」를 적는다
  - 계산: 경우(한 대 · 한 대에서 판본 올리는 중 · 두 대 · 두 대에서 판본 올리는 중) · 더한 식 · 합계 MB · 3,072MB와 비교 · 된다/안 된다. 사이트 최대는 T010의 1,536MB 줄 가운데 가장 큰 `anon`이고, 판본을 올리는 중에는 그 값을 두 번 더한다
  - 계산 아래에 빠진 것을 적는다: OS와 Docker의 몫, 파일 cache, 관리자 화면, 백업. 두 대일 때는 사이트 서버에도 앞단 서버가 필요하므로 위 caddy의 값을 참고로 곁에 적는다. 필요한 값이 `미수집`이면 그 경우도 `미수집`이고 「된다」로 적지 않는다
  **Must NOT do**: `../potata-commerce`의 파일과 자료를 고치지 않는다. `docker volume rm` · `prune` · `down --volumes`를 그 묶음에 쓰지 않는다. 다른 창의 container를 멈추지 않는다. 비밀값, key, 운영 주소를 적지 않는다. 서버 크기나 수를 추천하지 않는다.
  **직접 돌려 확인할 것**: 네 container 모두에서 위 세 cgroup 파일이 읽히는가(alpine의 `sh`에서 `sleep 0.2` 포함) · 남아 있는 volume과 지금의 비밀값이 맞아 `up`이 되는가.
  **확인**([주 모델]):
  - `grep -nE 'anon|미수집|3,072' docs/work-plans/site-container-local.md`의 결과에 Implementation Log의 두 측정표와 계산표가 있다
  - 끝난 뒤 `docker ps -a`에 `potata-commerce-prodcheck` 0개이고, 1에서 적은 다른 container의 ID와 `git status`가 그대로다. 우리 묶음도 0개다
  **QA Scenarios**:
  - Happy: 빈 상태에서 1~5를 마치면 계산표의 네 경우에 합계와 판정이 모두 있다
  - Edge: 상품 목록의 key가 없으면 `/health` 값만 적고, 한 대의 계산에 「상품 목록 부하는 빠짐」을 함께 적는다
  - Negative: 15443을 다른 프로그램이 쓰고 있으면 `prodcheck.mjs up`을 부르지 않고, 한 대의 두 경우가 「된다」가 아니라 `미수집 — 다른 창이 사용 중`이다

**Checkpoint**: `up` → `verify` → `measure` → `down`이 exit 0이고 숫자가 이 문서에 있다.

---

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 시작점 |
| T002 | None | 시작점 |
| T003 | None | 시작점 |
| T004 | None | 시작점 |
| T005 | None | 이미지 만들기는 앞 Phase의 결과를 직접 쓰지 않는다 |
| T006 | None | 연결 모양은 따로 만들 수 있다 |
| T007 | T004, T005, T006 | 설정 목록, 이미지, 연결을 묶는다 |
| T008 | T001, T002, T003, T007 | 고친 앱과 켜진 묶음이 필요하다 |
| T009 | T008 | 같은 파일에 더한다 |
| T012 | T009 | 켜지는 묶음에서 확인한다 |
| T010 | T009, T012 | 같은 시험 요청을 다시 쓰고, 상품 화면이 200이어야 잴 수 있다 |
| T011 | T010 | 두 숫자를 더해 계산한다 |

## Parallel Execution Graph

```
Phase 1: T001 [P], T002 [P], T003 [P], T004 [P]   (deps: 없음)
Phase 2: T005 [P], T006 [P] -> T007 -> T008
Phase 3: T009 -> T012 -> T010 -> T011
Critical Path: T005 -> T007 -> T008 -> T009 -> T012 -> T010 -> T011
```

## Category + Skills

| Task | Category | Skills |
|------|----------|--------|
| T001 | ultrabrain | - |
| T002 | quick | - |
| T003 | quick | - |
| T004 | quick | - |
| T005 | ultrabrain | - |
| T006 | ultrabrain | - |
| T007 | ultrabrain | - |
| T008 | ultrabrain | - |
| T009 | ultrabrain | - |
| T012 | quick | - |
| T010 | ultrabrain | - |
| T011 | writing | - |

---

## Final Verification

- [x] F1. `git diff --name-only origin/main...HEAD`의 파일이 `deploy/site/` 아래, `middleware.ts`와 그 시험, complete route 두 개와 그 시험, `app/product/[id]/page.tsx`와 그 시험(`page.test.ts`), 그 결정을 적은 `docs/adr/adr-005-product-model.md`, 이 계획 파일뿐이다. 저장소 맨 위에 `Dockerfile` · `Containerfile` · `vercel.json`이 없다.
- [x] F2. `npx tsc --noEmit` · `npm run lint` · `npm run test` · `npm run build`(닿지 않는 가짜 DB 주소)가 모두 exit 0이다.
- [x] F3. 새로 시작해 `node deploy/site/check.mjs`의 `up` → `verify` → `measure` → `down`을 한 번에 돌려 모두 exit 0이다. 격리, 로그인, 긴 요청, 사진, 횟수 제한, DB 끊김 안내가 전부 PASS다.
- [x] F4. Implementation Log에 사이트와 Medusa 묶음의 숫자(또는 `미수집`과 이유), 한 대와 두 대의 계산이 있다. README와 이 문서에 비밀값과 운영 주소가 없다(공개 사이트 주소 제외).
- [x] F5. `docker ps -a`에 `potata-site-check`와 이번에 켠 `potata-commerce-prodcheck`가 없고, 15533이 비었으며, Prerequisites에서 적은 다른 container의 ID가 그대로다.
- [x] F6. (PR 뒤) PR의 CI가 모두 통과한다(`gh pr checks` → 실패 0, 통과 1건 이상).
- [x] F7. (PR 뒤) PR의 Vercel 미리보기 build가 성공한다.

---

## Decisions
- 2026-12-29: 앱 코드는 네 곳만 고친다. 처음의 「0줄」은 앞단 서버를 흉내 낸 실행에서 어긋남이 나와 세 곳으로 바꿨다. `NEXTAUTH_URL`을 비우는 길은 Google 로그인의 주소가 깨져 버렸다.
- 2026-12-29(승인 뒤 추가): 네 번째로 상품 화면을 더했다(T012). T010의 측정에서 상품 화면 100건이 모두 500이었다. build 때 DB가 없으면 나는 오류라, Vercel에서도 build 때 DB가 잠깐 끊기면 날 수 있다. T012는 `docs/adr/adr-005-product-model.md` 결정 3(상품 화면을 1시간마다 다시 만들기)의 코드 표시를 없앤다. 운영은 이미 요청마다 그리고 있어 그 결정은 지금도 적용되지 않는다. 새 상품이 재배포 없이 보인다는 목적은 지켜진다. 이 고침은 받아들였고(2026-12-29, 지휘 창 — 이 PC에만 있고 실제 서비스가 바뀌지 않아서) 달라진 점과 까닭은 ADR-005의 「보충」에 적었다. 운영에 나가는 병합은 사용자가 정한다.
- 2026-12-29: 관리자 이동 주소는 상대 경로로 한다. 설정값을 읽어 절대 주소를 만드는 것보다 단순하고 Vercel에서도 브라우저가 가는 곳이 같다.
- 2026-12-29 가정: Medusa 묶음의 메모리도 이번에 잰다(T011). 재지 않으면 한 대로 되는지 답할 수 없다.
- 2026-12-29 가정: 측정의 동시 수와 메모리 상한, 3GB 기준은 판단을 위해 고른 값이다. 실제 방문자 수에서 나온 값이 아니다.
- 2026-12-29: 모든 응답에 HSTS가 붙으므로 사용자의 Chrome에서 `https://localhost:15533`을 열지 않는다. 다른 localhost 작업에 영향이 갈 수 있다. 확인은 curl과 node로만 한다.
- 2026-12-29: **미검증으로 남는 것** — 진짜 Google 로그인, 외부 사진 최적화, 실제 AI 피팅, 실제 도메인의 인증서, 인도 서버의 속도와 CPU.

### Metis Review
- 반영: 695MB의 뜻 정정(T011) · CPU와 메모리 상한을 건 측정(T010) · compose 최종 값 검사와 창의 환경값 차단(T007) · 켜는 순서(Approach) · 탐침의 대조와 이 PC로 가는 길(T008) · 메일 끄기(T007) · 횟수 제한의 흔들림(T009).
- 바꾼 것: 「앱 코드 변경 0줄」 가정은 세 곳 고치기로, 측정 뒤 네 곳 고치기로 바뀌었다.

## Implementation Log
_(Phase 시작 후 누적. 측정 결과는 여기 한 곳에만 적는다)_

### 2026-12-29 사이트(T010, 이 PC · CPU 2개 · MB는 1,024×1,024)

| 상황 | 상한 MB | anon 최대 MB | memory.peak MB | oom_kill | DB 연결 최대 / 쉰 뒤 | 요청 성공/전체 | 판정 |
|---|---|---|---|---|---|---|---|
| ① 켠 뒤 쉼 | 1,536 | 189 | 197 | 0 | 1 / 0 | - | 정상 |
| ② 홈·목록·상세 동시 20개 | 1,536 | 174 | 203 | 0 | 2 / 0 | 300/300 | 정상 |
| ③ 큰 사진 올리기 동시 4건 | 1,536 | 1,319 | 1,365 | 0 | 2 / 0 | 12/12 | 정상 |
| ④ 새 크기 사진 변환 동시 8건 | 1,536 | 306 | 315 | 0 | 1 / 0 | 8/8 | 정상 |
| ⑤ AI 피팅 4건 + ③ + ④ | 1,536 | 1,462 | 1,482 | 0 | 2 / 0 | 24/24 | 정상 |
| ⑤ 다시 | 1,024 | 985 | 997 | 표본에는 0, docker 기록은 OOM(종료 137) | 2 / 0 | 6/24 | OOM(사이트가 꺼짐) |

- 메모리를 가장 많이 쓰는 것은 방문자 수가 아니라 **큰 사진을 동시에 올리는 일**이다. 2,499만 화소 사진 4장에 약 1.1GB가 더 든다. 5장 이상을 동시에 올리는 경우는 재지 않았다. ⑤의 값이 상한 1,536MB에 가까우므로 그때는 꺼질 수 있다.
- `memory.peak`에는 파일 cache가 들어 크게 나온다. 0.2초 사이의 짧은 솟음은 놓칠 수 있다. healthcheck를 끄고 쟀다. ④의 사진은 100만 화소쯤이라 큰 상품 사진의 값이 아니다.
- 고친 측정 도구로 처음부터 다시 돌린 값(F3): ③ 1,383, ⑤ 1,381, 1,024MB는 OOM. ⑤는 잴 때마다 약 1,330~1,460MB로 달라서 계산에는 가장 큰 1,462를 쓴다.
- 첫 측정은 ②가 무효였다(상품 화면 100건이 500). T012로 고친 뒤 처음부터 다시 쟀다. 없는 상품은 묶음과 운영 모두 200으로 나간다(원래 동작).

### 2026-12-29 Medusa 묶음(T011)

| container | 쉼 anon 최대 MB | 부하 anon 최대 MB | memory.peak MB | oom_kill | 연결 최대 |
|---|---|---|---|---|---|
| medusa | 182 | 602 | 649 | 0 | - |
| postgres | 18 | 28 | 71 | 0 | 10(쉼 2) |
| redis | 11 | 11 | 86 | 0 | - |
| caddy | 17 | 23 | 34 | 0 | - |
| **합계** | 228 | **664** | - | 0 | - |

- 부하: 앞단을 거쳐 `/health`와 상품 목록을 반씩 동시 10개, 60초, 14,912건 실패 0. healthcheck가 켜진 채로 쟀다.
- 묶음에 **상품이 0개**라 상품 목록의 부하는 실제보다 작다. 관리자 화면을 쓰는 중의 값은 `미수집`이다.

### 2026-12-29 4GB 서버 계산(고르지 않는다)

| 경우 | 더한 식 | 합계 MB | 3,072MB와 비교 | 판정 |
|---|---|---|---|---|
| 한 대 | 1,462 + 664 | 2,126 | 946 남음 | 된다 |
| 한 대, 새 판본 올리는 중 | 1,462 × 2 + 664 | 3,588 | 516 넘음 | 안 된다 |
| 두 대(사이트만) | 1,462 | 1,462 | 1,610 남음 | 된다 |
| 두 대(사이트만), 새 판본 올리는 중 | 1,462 × 2 | 2,924 | 148 남음 | 된다(거의 꽉 참) |

- 3,072MB(4GB의 75%)는 가정이다. 「새 판본 올리는 중」은 옛 사이트와 새 사이트가 **둘 다 가장 바쁠 때**를 더한 값이라 드문 경우다. 새 사이트가 쉬고 있으면(189MB) 한 대는 2,315MB다.
- 빠진 것: OS와 Docker의 몫, 파일 cache, 관리자 화면, 백업, 상품이 많을 때의 Medusa, 5장 이상의 동시 사진 올리기. 두 대일 때는 사이트 서버에도 앞단 서버가 필요하다(위 caddy 23MB 참고).

### 2026-12-29 그 밖에 확인한 것
- build할 때 npm, Google Fonts, Prisma의 도구 서버에 접속한다. 켜진 뒤에는 바깥으로 나가지 않는다. `prisma migrate deploy`는 openssl 없이 경고만 내고 적용된다.
- 「횟수 제한」 확인이 증명하는 것은 우리 앞단 서버가 거짓 `x-forwarded-for`를 버린다는 것이다. 서버에서 앞에 CDN이나 load balancer를 더 두면 다시 확인한다.
