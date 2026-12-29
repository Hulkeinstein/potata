---
title: "사이트 서버 묶음과 배포 도구의 PC 연습"
created: 2026-12-30
updated: 2026-12-30
status: draft
risk: 1
goal_source: "포타타는 합치고 그다음에 어, 합치고 계속 자동화로 진행을 해야지 사이클 돌아야지. (사용자, 2026-12-30, 지휘 창을 거쳐 받음) — 2026-12-29에 정한 사이트 AWS 이전의 PC 준비 다음 단계"
---

# Work Plan: 사이트 서버 묶음과 배포 도구의 PC 연습

> **보류** — 사용자 결정(2026-12-30 「포타타 이전은 지금 하지 않을 거고 나중에 할 거야. 최종 서비스 때.」). 다시 시작할 때 줄 번호와 판본을 새로 확인하고 승인을 받는다.

---

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview
- **Objective**: 비용과 새 계정 없이 이 PC에서 사이트 서버 묶음과 배포 도구를 만들고, 요청을 끊지 않고 판본을 올리거나 되돌릴 수 있음을 확인한다.
- **Scope**:
  - **IN**: 서버용 Compose, 시작 전 설정 검사, 판본 교체·복귀와 선택형 중단 교체, 비밀값 입력, 시험 DB와 가짜 외부 서비스를 쓰는 연습, 이전·복귀 절차서.
  - **OUT**: 실제 서버·AWS 화면·서버 수 결정·가입·결제·도메인·DNS·Google 로그인 설정, 운영 DB와 설정, migration 자동 적용, Vercel 변경, Medusa 저장소 수정, `setup.sh`, 감시·백업·CI 배포.
  - **변경 금지**: `app/`, `lib/`, `auth.ts`, `middleware.ts`, `next.config.ts`, `package.json`, `prisma/schema.prisma`, `.github/workflows/ci.yml`, `docs/work-plans/roadmap.md`. 의존성 추가 금지.

## 사용자가 할 일

| # | 무엇을 | 언제(어느 task 뒤 · 어떤 조건) | 금액 | 통과해야 할 조건 | 되돌리는 방법 | 승인 때의 답 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | main에 병합해 Vercel 운영 사이트를 다시 배포 | T006 뒤, 최종 검증 완료 시 | 별도 결제 없음 | PC 연습·공개 내용 검토·PR 검사 통과 | 병합을 되돌리는 PR을 검토해 재배포 | |

서버와 도메인을 마련하는 일은 다음 계획에서 다룬다.

## 위험 등급 근거
1등급 — 비밀값 파일과 접속 주소별 요청 제한을 다루며, 시험은 이 PC의 가짜 값과 데이터로 한정한다.

## 사전 조사

| 조사 | 한 일(누가 · 무엇으로) | 결과 | 계획에 반영한 곳 |
|---|---|---|---|
| 겹침 — 진행 중 계획 | 주 모델 · `docs/work-plans` 33개의 제목과 검색어 `Dockerfile` `set-secret` `release.sh` | 같은 기능 0건. medusa-catalog-transition은 별도 저장소의 상품 서버를 다룬다(따로) | Overview · Project Context |
| 겹침 — 열린 PR·branch | 주 모델 · 열린 PR 4건(#64 #101 #102 #104)의 파일 · 병합 안 된 branch 후보 30개의 이름 · 작업 폴더 4개 | `deploy/`를 만지는 것 0건. #102와 #104는 `.env.example`과 새 환경값을 더한다(순서: 나중에 합치는 쪽이 README 표에 이름을 더한다) | Prerequisites · T002 |
| 겹침 — 기존 코드 | 주 모델 · 검색어 `deploy/site` `set-secret` `release.sh` `Dockerfile` | 재사용: `deploy/site/`의 Dockerfile·가짜 서버·check.mjs, `../potata-commerce/deploy/`의 모양 | T001 · T003 · T004 |
| 맥락·위치 | 주 모델 직접 · 읽은 파일 16개 | 새 파일은 `deploy/site/` 아래. 앱 코드 변경 0 | Overview · T001 |
| 외부 | web-fetch agent와 주 모델 직접 조회(새 기술·방식 선택) · 깊이: 보통 · 후보 출처: Caddy 문서 · Next.js 문서 전체 파일 | 아래 「기술 선택」 표 | Approach · T001 |

### 기술 선택

| 정한 것 | 버전 | 근거(주소 · 확인 날짜 · 원문) | 대안과 버린 이유 |
|---|---|---|---|
| 앞단에 upstream 두 자리를 고정하고 상태 확인으로 넘기기(Caddy) | 2.11.9(이미 쓰는 이미지) | https://caddyserver.com/docs/caddyfile/directives/reverse_proxy · 2026-12-30 — "remember to enable health checks along with this, otherwise failover will not occur" · "If the connection to the upstream failed, a retry is always allowed." 재시도는 기본이 꺼져 있다 | 설정 다시 읽기: `admin off`면 되지 않는다(https://caddyserver.com/docs/command-line · 2026-12-30 — "the admin endpoint must not be disabled"). 앞단 다시 만들기: 긴 요청이 끊긴다 |
| 옛 사이트를 SIGTERM으로 천천히 멈추기 | Next.js 16.4.6 · Docker compose | https://nextjs.org/docs/app/guides/self-hosting · 2026-12-30 — "The Next.js server will finish in-flight requests" · https://docs.docker.com/reference/compose-file/container-spec/ · 2026-12-30 — "Default value is 10 seconds" | 바로 끝내기: 진행 중인 AI 피팅이 끊긴다 |
| 판본 표시와 옛 화면의 판본 차이 처리(`NEXT_DEPLOYMENT_ID`) | Next.js 16.4.6 | https://nextjs.org/docs/app/api-reference/config/next-config-js/deploymentId · 2026-12-30 — "You can also set the deployment ID using the `NEXT_DEPLOYMENT_ID` environment variable" | `next.config.ts`의 deploymentId: Vercel 배포에 쓰는 파일을 고치게 된다 |

## Context

### Project Context (from docs/)
- **Product Goal**: 한국에서 UAE로 패션 상품을 판매하는 potata의 Vercel → AWS Lightsail 뭄바이 이전을 준비한다. PC 준비(PR 105) 다음, 서버 마련 전 단계다.
- **ADR Constraints Applied**: 회원 DB·사진은 Supabase에 유지한다. 상품 화면은 요청마다 그린다(ADR-005 보충). 운영 DB 변경은 별도 승인을 받는다(ADR-009). 상품·주문 이전은 Medusa 쪽에서 맡는다(ADR-010). 주문·결제는 닫아 둔다.
- **Aligned with Existing Plans**: 답변 대기 중인 medusa-catalog-transition과 가입 대기 중인 offsite-backup은 별개다. 화면 변경은 없다.

### Interview Summary
별도 답변은 없다. 전달받은 추천값으로 진행하며 서버 수와 실제 주소는 확정하지 않는다.

### Research Findings
- `docs/work-plans/archive/site-container-local.md:510-540` 기준으로 4GB 중 3,072MB를 쓴다고 가정한다. 두 판본은 1,462 × 2 = 2,924MB, Medusa 664MB까지 더하면 3,588MB다. 사이트만 둬도 여유는 148MB다.
- `lib/prisma.ts:18`의 연결 상한은 프로세스당 2개다. 겹치는 동안 사이트 두 개의 상한은 4개다. `unstable_cache` 무효화가 두 자리 사이에 전파되지 않는 짧은 차이는 허용하고 절차서에 적는다.

### Metis Review
빈 자리의 이름 조회, 유휴 연결의 POST, 긴 피팅 요청부터 실험한다. B에서 A로 돌아갈 때 A가 먼저 선택될 수 있으므로 시작 전 검사와 실제 응답 확인을 구분한다. 실패하면 교체 설계를 다시 검토한다.

## Success Criteria
- [ ] 양방향 교체 중 GET·POST 실패가 0건이고, 260초 피팅은 새 판본이 응답한 뒤 200으로 끝난다. 옛 사이트는 그 뒤에 정상 종료한다.
- [ ] 잘못된 설정과 시작 실패는 기존 판본을 보존한다. 직전 판본 복귀, 중단 후 재실행, 동시 실행 거절과 메모리 부족 시 중단을 확인한다.
- [ ] 앞단만 열리고 로그인 횟수 제한과 DB 중단 안내가 유지된다. 비밀값은 출력되지 않는다.
- [ ] 중단 교체의 닫힌 시간을 기록하고, 절차서에서 이전과 두 종류의 복귀, 대표 승인 지점을 구분한다.

---

# 섹션 2 — 어떻게 (How)

## Approach
앞단 Caddy는 그대로 둔다. 새 판본의 설정·이미지·남은 메모리를 검사한 뒤 빈 자리를 켠다. 새 자리에서 직접 `/api/health`와 판본을 확인할 때까지 앞단에 그 자리를 연결하지 않는다. 연결 뒤 옛 자리에 SIGTERM을 보낸다. 앞단 응답과 기존 요청 완료를 확인한 뒤 판본 기록을 확정한다.

## Prerequisites
- [ ] 구현 전에 `CLAUDE.md`와 설치된 Next.js의 self-hosting·deploymentId 안내를 확인한다. Node.js 22, 기존 npm 패키지, 로컬 Docker Compose와 Linux의 Bash·flock 사용 가능 여부를 본다.
- [ ] 매번 로컬 Docker 대상, 빈 포트, 프로젝트 이름과 기존 자원을 확인한다. 운영 환경값을 물려받지 않는다. #102·#104와 나중에 합치는 쪽이 `deploy/site/README.md:67-71`에 따라 설정 표를 맞춘다.

## 운영 영향
해당 없음 — 변경은 `deploy/site/`와 문서에 한정한다. 병합하면 Vercel이 재배포하지만 앱 코드와 Vercel 빌드 설정이 그대로라 사이트 내용은 같다.

## Decisions
- 2026-12-30 가정: 무중단이 기본이다. 두 대로 분리하는 경우를 기준으로 사이트 전용 Compose와 Caddy를 둔다. 주소는 비워 둔다. 한 대라면 앞단 통합과 중단 교체를 별도로 검토한다.
- PC에서 만든 이미지는 `docker save`와 `docker load`로 옮긴다. 현재와 직전 한 판본만 관리한다. registry, 자동 방식 선택, 범용 교체 도구는 만들지 않는다.
- 기존 단일 사이트 점검은 유지한다. 두 자리와 다른 포트가 필요한 연습만 별도 명령으로 둔다. Medusa의 배포 명령과 기록 방식을 따르고 Caddy 재생성은 제외한다.

## Phase 분할 근거
- **Phase 1 (Foundational)**: 두 자리 전환의 성립 여부가 뒤 작업을 결정한다. 실험만 끝내도 기존 PC 점검을 그대로 쓸 수 있다.
- **Phase 2**: 설정·입력·교체가 한 묶음으로 작동한다. 시험 자원은 실행 뒤 정리한다.
- **Phase 3**: 실패 복구까지 반복할 수 있고 절차서만으로 순서를 따라갈 수 있다. 실제 이전은 하지 않는다.

## Test Strategy
- [ ] 구현은 Codex, 검증은 Neon이 맡는다. 가정: 기존 Vitest 방식으로 구현 뒤 단위 시험을 보탠다. `npm run test -- deploy/site`와 격리 연습을 병행한다. 적대 검증은 마지막에 한 번만 한다.
- [ ] 셸 파일은 `deploy/site/.gitattributes`로 LF를 고정하고 Linux 컨테이너에서 시험한다. 설정 전문·환경값·인증 정보는 출력하지 않는다. 결과에는 건수, 판본, 순서, 경과 시간과 종료 코드만 남긴다.

## Implementation Log
구현을 시작한 뒤 측정값과 판정을 적는다.

---

# 섹션 3 — 할 일 (Tasks)

## Phase 1: Foundational — 두 자리 교체와 긴 요청을 먼저 실험한다

- [ ] T001 Caddy를 유지한 채 두 방향으로 판본을 바꾼다 — `deploy/site/rehearse.mjs` `deploy/site/docker-compose.rehearsal.yml` `deploy/site/Caddyfile.production` `deploy/site/Dockerfile` `deploy/site/check.mjs` `deploy/site/check.test.ts` `category:ultrabrain`
  - **Goal**: 저장소 루트에서 새 명령 `node deploy/site/rehearse.mjs probe`가 종료 코드 0으로 끝나고 양방향 모두 아래 기준을 만족한다.
  - **References**:
    - `deploy/site/Dockerfile:1-21,29-41`과 `deploy/site/docker-compose.check.yml:4-98`에서 빌드·실행 분리, 시험 DB, 내부망과 인증서 구성을 가져온다. `deploy/site/Caddyfile:1-14`의 시험 인증서와 가짜 서비스 연결은 연습에만 둔다.
    - `deploy/site/check.mjs:103-209,261-336,453-460,517-522`에서 데이터 준비·로그인·피팅·비동기 명령을 재사용한다. `deploy/site/fake-outside.mjs:17,34-60`의 생성·조회 횟수로 요청 진행을 증명한다.
    - `app/api/recents/route.ts:43-99`는 로그인한 시험 회원의 상품 기록을 받는다. `app/api/try-on/route.ts:12-14`는 300초와 생성 한도 270초, `app/api/health/route.ts:13-19`는 DB 포함 검사 기준이다.
  - **Must DO**:
    - 전용 프로젝트와 임시 파일을 쓴다. `127.0.0.1:15534`가 비었을 때만 연다. 기존 도우미에 주소·프로젝트를 인자로 넘기고 기존 기본값은 보존한다. 시험 DB 초기화는 기존 격리 절차로만 한다. 성공·실패 모두 직접 만든 자원만 정리한다.
    - `NEXT_DEPLOYMENT_ID`를 빌드에만 주고 서로 다른 두 이미지의 첫 화면 `data-dpl-id`를 대조한다. 서버용 Caddy 설정을 연습에도 쓴다. `admin off`, 고정 `site-a:3000`·`site-b:3000`, `lb_policy first`, `health_uri /file.svg`, `health_interval 1s`, `lb_try_duration 5s`, 사이트별 `mem_limit: 1536m`과 `stop_grace_period: 330s`로 시작한다.
    - 새 자리 시작 전 검사를 끝낸다. 앞단 전용 네트워크에 후보를 붙이는 시점은 직접 확인 뒤로 늦춘다. 가짜 서비스 연결은 분리한다. 각 방향에서 가짜 피팅 조회가 시작된 직후 교체한다. 교체 명령은 비동기로 실행해 요청 발송이 멈추지 않게 한다.
  - **Must NOT do**: Caddy 재생성·reload, POST 무조건 재전송, 클라이언트 재시도로 실패 숨기기, 기존 점검용 `down` 호출, 외부 연결, 다른 컨테이너·볼륨·이미지 삭제를 금한다.
  - **QA Scenarios**:
    - 정상 — `node deploy/site/rehearse.mjs probe`에서 A→B와 B→A 각각 전환 전·중·후에 `GET /api/health`와 로그인한 `POST /api/recents`(상품 번호 문자열 `1`)를 계속 보낸다. 구간별 두 종류 모두 1건 이상, 200과 본문 성공, 총수·실패 수 출력, 실패 0건이어야 한다. 빈 자리 이름이 조회되지 않는 구간과 유휴 연결을 다시 쓰는 POST도 포함한다.
    - 경계 — 같은 명령에서 두 방향 모두 옛 판본의 피팅 시작 → 새 판본 첫 화면 확인 → 260초 이상 지난 피팅 200과 결과 확인 → 옛 컨테이너 종료 순서를 기록한다. 종료 코드 137과 강제 종료는 실패다. 앞단 컨테이너 ID는 같고 옛 자리는 멈춰 있어야 한다.
    - 실패 — `node deploy/site/rehearse.mjs probe --bad-image`는 시작하지 못하는 후보로 교체를 시도한다. 종료 코드가 0이 아니고, 옛 판본의 두 요청 실패 0건, 후보 잔여 0개를 정리 전에 확인한다. 준비 오류는 이 결과로 세지 않는다.
    - 회귀 — `npm run test -- deploy/site` 종료 코드 0. 기존 포트·격리 검사를 유지하고 포트 중복과 빈 요청 표본은 각각 거절한다.

**Checkpoint**: `node deploy/site/rehearse.mjs probe`가 양방향을 통과하고 실패 시험과 회귀 시험도 기대값에 맞아야 한다. 빈 자리 연결이나 POST가 한 번이라도 실패하면 뒤 작업을 멈추고 설계를 다시 검토한다.

## Phase 2: 서버용 묶음과 교체 도구를 완성한다

- [ ] T002 [P] 서버 구성과 시작 전 검사 다섯 가지를 묶는다 — `deploy/site/docker-compose.production.yml` `deploy/site/preflight.mjs` `deploy/site/Dockerfile` `deploy/site/README.md` `deploy/site/env-names.test.ts` (depends on T001) `category:ultrabrain`
  - Caddy 80/443만 공개하고 자동 재시작은 `unless-stopped`, 로그는 10MB × 5, 서비스별 메모리 상한을 둔다. `RATE_LIMIT_STORE=db`를 고정하고 사이트에 `DIRECT_URL`을 주지 않는다.
  - 검사 파일 하나에서 필수 누락, HTTPS 위반, `COMMERCE_ORDERS_ENABLED`·`COMMERCE_SCHEMA_READY` 중 하나라도 true, 시험용 값, 이미지의 `NEXT_PUBLIC_BASE_URL` label과 `NEXTAUTH_URL` 불일치를 각각 거절한다. 시험값 허용은 연습 Compose에만 둔다. 출력은 이름만, `docker compose config`는 내부에서만 읽는다. 앱 이름 표와 도구 전용 값을 구분한다.
- [ ] T003 [P] 비밀값을 한 항목씩 안전하게 바꾼다 — `deploy/site/set-secret.sh` `deploy/site/.gitattributes` (depends on T001) `category:quick`
  - `../potata-commerce/deploy/set-secret.sh:1-25`의 출처를 한 줄 적고 사이트용 허용 목록과 파일 위치만 맞춘다. 숨김 입력, 권한 600, 임시 파일 교체, 같은 값 재입력, 잘못된 이름·값 거절과 원본 보존을 확인한다.
- [ ] T004 판본 올리기·복귀·재시작을 연습한다 — `deploy/site/release.sh` `deploy/site/rehearse.mjs` `deploy/site/docker-compose.rehearsal.yml` (depends on T002, T003) `category:ultrabrain`
  - `../potata-commerce/deploy/release.sh:3-34,60-61`의 판본 인자·`--back`·`--restart`를 따른다. 가정: 기본은 겹쳐 켜기, 중단 교체는 `--stop-first` 하나다. 여유 메모리가 새 자리 상한보다 적거나 측정할 수 없으면 겹쳐 켜지 않는다.
  - `flock`으로 중복 실행을 막고, 진행 기록과 실제 판본을 대조해 중단 뒤 복구한다. 성공 시에만 `.release-current`·`.release-previous`를 일관되게 갱신한다. 실패 시 후보를 치우고 옛 판본을 유지하거나 다시 켠다. 재부팅 뒤에도 한 자리만 켜진다.

**Checkpoint**: 연습에서 서버용 구성과 실제 스크립트로 첫 시작·교체·복귀·재시작을 마친다. 운영 파일만으로는 시험값을 허용할 수 없다.

## Phase 3: 실패 복구를 검증하고 이전 순서를 남긴다

- [ ] T005 교체 실패와 복구를 반복 검증한다 — `deploy/site/rehearse.mjs` `deploy/site/check.test.ts` (depends on T004) `category:ultrabrain`
  - `node deploy/site/rehearse.mjs all`로 실제 교체 명령에 T001 기준을 다시 적용한다. 시작 실패·메모리 부족·강제 중단 후 재실행·동시 호출·설정 오류별 판정과 중단 교체 시간을 남긴다.
  - `lib/rate-limit.ts:163-167`과 `deploy/site/check.mjs:478-506`의 대조 로그인·횟수 제한·DB 중단 안내를 서버용 앞단으로 확인한다. 실행 전후 공개 포트와 자원 목록을 대조한다.
- [ ] T006 이전과 두 가지 복귀 순서를 적는다 — `deploy/site/server-runbook.md` (depends on T005) `category:writing`
  - `../potata-commerce/docs/server-runbook.md:20-41`을 참고한다. 이미지 저장·전달·불러오기, 미적용 migration 수동 확인과 별도 승인, 설정 검사, 시작, 응답 확인, 주소 전환 순서로 쓴다. 서버 비용·운영 값 입력·Google 로그인 주소·DNS에 각각 **대표 승인 필요**를 표시한다.
  - 판본 문제는 `--back`으로, 이전 자체의 문제는 DNS를 Vercel로 돌려 복귀한다. 두 경우 모두 응답을 재확인한다. Vercel은 유지하며 주소 변경 시 재로그인, 캐시 차이와 중단 시간 측정값을 알린다.

**Checkpoint**: 연습 결과와 절차서의 명령·복귀 기준이 일치한다. 실제 인프라는 건드리지 않는다.

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 교체 방식 성립 확인 |
| T002 | T001 | 검증한 두 자리 구성 사용 |
| T003 | T001 | 실험 통과 뒤 도구 작성 |
| T004 | T002, T003 | 설정과 입력 도구 연결 |
| T005 | T004 | 실제 교체 명령 검증 |
| T006 | T005 | 확인된 순서와 측정값 기록 |

## Parallel Execution Graph

- Phase 1 — T001 (deps: None)
- Phase 2 — T002 (deps: T001)와 T003 (deps: T001) 병렬 → T004 (deps: T002, T003)
- Phase 3 — T005 (deps: T004) → T006 (deps: T005)
- Critical Path: T001 → T002 → T004 → T005 → T006

## Category + Skills

| Task | Category | Category Reason | Skills Included | Skills Omitted (Why) |
|------|----------|----------------|-----------------|----------------------|
| T001 | ultrabrain | 동시 요청과 종료 순서 | - | 화면 변경 없음 |
| T002 | ultrabrain | 설정과 이미지 대조 | - | 기존 도구 사용 |
| T003 | quick | 기존 스크립트 조정 | - | 기존 도구 사용 |
| T004 | ultrabrain | 동시 실행과 중단 복구 | - | 기존 도구 사용 |
| T005 | ultrabrain | 실패 조건 재현 | - | 기존 도구 사용 |
| T006 | writing | 운영 절차서 | - | 저장소 문서 형식 사용 |

## Final Verification

- [ ] F1. `npm run test -- deploy/site`와 `npm run lint`가 종료 코드 0이다. 설정 위반을 하나씩 넣으면 해당 이름만 나오고, 비밀값 입력 전후 출력과 변경 파일에 값이 없다.
- [ ] F2. `node deploy/site/rehearse.mjs all`에서 양방향 모두 T001의 건수·순서·종료 기준을 만족한다. `--back` 뒤 직전 판본 표시가 돌아오고 `--restart` 뒤 판본은 같다.
- [ ] F3. 같은 연습에서 시작 실패는 0 이외로 끝나고 옛 판본 실패 0건, 현재 기록 불변, 후보 0개다. 메모리 부족 시 시작 0건, 동시 실행은 한 건 거절, 전환·기록 도중 각각 중단 후 재실행하면 기록과 유일한 실행 판본이 일치한다.
- [ ] F4. 서버용 구성은 Caddy 80/443만, 연습은 로컬 앞단만 열리고 사이트 3000에 직접 닿지 않는다. 같은 10분 구간에서 대조 로그인 성공 뒤 가짜 `X-Forwarded-For`를 바꿔 가며 50회 실패하면 정상 계정의 다음 로그인도 거절된다. 시험 DB 중단 시 `/mypage`는 200이고 중단 안내가 보인다.
- [ ] F5. 중단 교체의 닫힌 시간은 측정값만 적고 합격선은 두지 않는다. 절차서에서 이전·판본 복귀·DNS 복귀와 승인 네 곳을 대조한다. 변경 범위와 연습 전후 자원 목록에 관련 없는 변경이 없다.
- [ ] F6. Neon이 마지막 적대 검증을 한 번 수행한다. 빈 표본, 시험값 허용 범위, 중간 실패 후 기록, 공개할 변경 내용을 재검토해 미해결 위반이 0건이다.
- [ ] F7. (PR 뒤) PR의 CI에서 Migration + Build + Quality가 통과한다.
