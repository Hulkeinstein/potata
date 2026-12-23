---
title: "암호화한 외부 백업 — DB와 사진"
created: 2026-12-23
updated: 2026-12-23
status: approved
risk: 2
goal_source: "docs/work-plans/operations-runbook.md 백업 조건(2026-12-22 사용자 결정) + 2026-12-23 사용자 요청 '백업 plan 시작'과 저장소·보관·계정·키 결정"
roadmap_refs: ["roadmap#11"]
---

# Work Plan: 암호화한 외부 백업 — DB와 사진

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview

- **Objective**: 운영 DB와 사진이 암호화된 상태로 외부 저장소에 정기적으로 쌓이고, 그 사본만으로 별도 DB에 복원되며, 백업이 빠지면 대표에게 알림이 온다.
- **IN**
  - 백업 전용 비공개 GitHub 저장소: workflow(자동 실행 정의)와 script, 복원 절차 README
  - Backblaze B2(외부 파일 저장소) bucket(보관함) 1개, 올리기 전용 key 1개, Healthchecks.io(신호가 안 오면 알려 주는 서비스) 감시 2개
  - 운영 DB의 백업 전용 읽기 계정 1개(별도 승인)
  - DB와 사진 백업, 외부 사본의 실제 복원 확인, 누락 알림 시험
  - 이 저장소 문서 갱신, 12월 1일 백업의 위치 확인
- **OUT**
  - Supabase Pro·PITR(시점 복원), Sentry, UptimeRobot, Vercel 변경
  - 운영 migration 적용, 앱 코드·`package.json`·Prisma schema·이 저장소 CI 변경
  - auth/storage schema·플랫폼 설정·환경값 백업, 새 Supabase 프로젝트로의 전체 복구
  - 12월 1일 백업 파일의 삭제·재암호화(위치 확인만 한다)
  - DB가 가리키지 않는 사진(고아 파일) 백업, 바뀐 사진만 복사하는 방식, 삭제 요청 목록 자동화

## 위험 등급 근거

- **risk 2**: 백업에는 고객 이메일·주소·비밀번호 해시가 들어간다. 유출은 되돌릴 수 없고 피해가 다른 사람에게 간다.
- 운영 DB를 읽는 접속 정보를 새 장소에 두고 운영 DB에 계정을 만든다. 비어 있는 백업이나 키 분실은 사고가 난 뒤에야 드러난다.
- 따라서 plan 승인·최종 확인은 사람이 하고, 적대검증(결함을 찾는 독립 검토)은 최대 2회다.

## 확정된 결정 (다시 묻지 않는다)

| 항목 | 결정 | 날짜 |
| --- | --- | --- |
| 저장소 | Backblaze B2, EU Central(가입 때 고정) | 2026-12-23 |
| 보관 | 모든 백업 약 100일, 규칙 하나. runbook의 "일별 14개·월별 3개"를 대체 | 2026-12-23 |
| DB 계정 | 읽기 전용 백업 계정 방향 승인. **생성은 실행 직전 SQL 원문을 보고 별도 승인** | 2026-12-23 |
| 여는 열쇠 2개 | 하나는 비밀번호 관리 앱, 하나는 종이로 인쇄해 다른 장소 | 2026-12-23 |
| 주기 | 지금은 주 1회, 고객 개인정보가 쌓이면 매일, 운영 migration 직전에도 | 2026-12-22 |
| 원칙 | 올리기 전 암호화, public 저장소에 백업 금지, 사진은 따로, 월 1회 격리 복원, 누락은 GitHub 밖에서 감지 | 2026-12-22 |

## Success Criteria

- [ ] **예약 실행**으로 만들어진 암호화 백업이 외부 저장소에 있다 — 확인: 예약 실행 기록 + B2 화면
- [ ] 그 예약 백업을 외부에서 내려받아 별도 DB에 복원했고, 구조와 table별 행 수가 실행 기록과 같다 — 확인: 복원 명령 결과
- [ ] 사진 백업을 열었을 때 개수가 기록과 같고 샘플 사진이 보인다 — 확인: 개수 비교 + 대표 눈으로 확인
- [ ] 비밀번호 앱의 열쇠와 종이 열쇠가 **각각 혼자서** 실제 예약 백업을 연다 — 확인: 대표가 두 번 풀어 봄
- [ ] 올리기 전용 key로는 내려받기와 영구 삭제가 거부된다 — 확인: 거부 시험
- [ ] 백업을 빠뜨렸을 때와 백업이 실패했을 때 모두 대표에게 알림이 온다 — 확인: 두 가지 시험 알림 도착
- [ ] 백업은 90일 동안 지울 수 없고 약 100일 뒤 자동으로 지워지게 설정돼 있다 — 확인: B2 설정 조회
- [ ] public 저장소와 GitHub artifact(실행 결과 첨부 파일)에 백업 파일이 0개다 — 확인: 명령 결과

**Gap Probe(모두 통과해도 목표를 놓치는 경우)**: ① 수동 실행만 검증되고 예약 실행은 고장, ② 나중에 공개키가 바뀌어 종이 열쇠로 새 백업이 안 열림, ③ "성공"인데 0행이거나 사진 0장.
→ 복원·열쇠 확인 대상을 **예약 백업**으로 고정했고, 공개키 지문 대조와 0행·사진 0장 중단을 script 조건에 넣었다.

---

# 섹션 2 — 어떻게 (How)

## Approach

```
비공개 저장소의 GitHub Actions(주 1회 + 수동 버튼)
 → 운영 DB를 읽어 dump(DB 내용을 담은 파일) 생성
 → 실행 컴퓨터(runner) 안의 일회용 DB에 복원해 확인
 → age(파일 암호화 도구)로 공개키 2개에 암호화 → B2 업로드
 → 사진 묶음도 같은 방식 → Healthchecks.io에 성공 신호
```

- **왜 별도 비공개 저장소인가**: public 저장소는 60일간 활동이 없으면 예약이 꺼질 수 있고, 실수로 올린 artifact를 외부인이 받을 수 있다.
- **공개키만 runner에 둔다**: runner는 암호화만 할 수 있고 백업을 열 수 없다. private key(여는 열쇠)는 대표만 갖는다.
- **bucket 하나, 규칙 하나**: Object Lock(기간 안 삭제 금지) governance 90일, 업로드 100일 뒤 숨김, 숨김 1일 뒤 삭제. 잠금이 90일이라 올리기 key가 유출돼 파일을 숨기더라도 그 전에는 지워지지 않는다.
- **사진 목록은 DB dump에서 뽑는다**: 자기 프로젝트의 공개 사진 URL만 추출한다. Supabase 관리자 key가 필요 없다. 매번 전체를 묶음 1개로 만든다.

### 반드시 지킬 구현 규칙

1. `pg_dump`·`pg_restore`는 digest(이미지 고유값)를 고정한 `postgres:17.12` container만 쓴다. `runs-on: ubuntu-24.04`. runner 기본 버전은 쓰지 않는다.
2. `--enable-row-security` 금지. 모든 table에 RLS(행 단위 접근 제한)가 켜져 있고 policy가 0개라, 이 옵션은 0행 백업을 성공처럼 보이게 한다.
3. session pooler(Supabase 접속 중계) port 5432만 허용하고 다른 값이면 시작 전에 중단한다. TLS는 `verify-full`로 고정한다.
4. `--no-owner`는 dump 때 무시되므로 **`pg_restore`에** 넣는다. 복원 목록에서 `SCHEMA - public` 한 줄만 빼고, 정확히 1줄이 아니면 중단한다. DROP은 쓰지 않는다.
5. 업로드는 공식 b2 CLI만 쓴다(rclone은 올리기 전용 key로 실패할 가능성이 높다). 파일명은 UTC 시각이 들어간 고유 이름이며 덮어쓰지 않는다.
6. age는 v1.4.0 고정, `AGE_PQC_REQUIRED=YES`. apt 설치 금지. 공개키가 정확히 2개이고 저장소에 적어 둔 지문(SHA-256)과 같을 때만 암호화한다.
7. script는 `set -euo pipefail`, 비밀값·행 내용 출력 금지(`set -x` 금지). 평문은 runner 임시 폴더에만 두고 종료 때 지운다. artifact 업로드 없음.
8. 성공 신호는 업로드까지 끝난 뒤에만 보낸다. 중간 실패는 실패 신호를 보내고 0이 아닌 코드로 끝난다.
9. workflow에는 push/PR trigger를 두지 않는다. `permissions: contents: read`, `concurrency`, `timeout-minutes: 30`. `actions/checkout`은 전체 SHA로 고정하고 다른 외부 action은 쓰지 않는다.

## 누가 무엇을 하나

**대표만 할 수 있는 일**

| 일 | 단계 |
| --- | --- |
| GitHub 2단계 인증 확인 | 1 |
| Backblaze 가입(**지역 EU Central, 나중에 변경 불가**), 2단계 인증, 저장량 상한과 알림 설정 | 2 |
| Healthchecks.io 가입, 이메일과 휴대폰 앱 알림 연결(무료에는 문자·전화 없음) | 2 |
| 열쇠 2개 생성·보관, 두 열쇠로 직접 풀어 보기 | 2·3 |
| 모든 secret(비밀값)을 GitHub 화면에 직접 입력 | 2·3 |
| 백업 계정 비밀번호 설정 | 3 |
| 12월 1일 백업이 있는 컴퓨터 확인 | 1~3 중 아무 때나 |

**별도 승인이 필요한 일** (plan 승인에 포함되지 않는다)

| 승인 | 언제 | 보여 드릴 것 |
| --- | --- | --- |
| A1. 비공개 저장소 생성 | Phase 1 시작 | 이름과 생성 명령 |
| A2. 이 PC에서 Docker 기동 | Phase 3 | 대상 container와 이유 |
| A3. 운영 DB 읽기 전용 조회와 백업 계정 생성 | Phase 3 | SQL 원문, 영향, 되돌리기 |
| A4. 예약 켜기 | Phase 3 복원 성공 뒤 | 수동 백업의 복원 결과 |

**Claude가 하는 일**: script·workflow·문서 작성, 합성 데이터 시험, 비밀값이 없는 설정 조회, 개수와 지문만 출력하는 복원 확인.
🔴 Claude는 비밀번호·private key·secret 값을 입력하거나 보지 않는다. 그 값이 필요한 명령은 대표가 자기 terminal에서 실행하고 결과의 성공·실패만 알려 준다.

## Phase 분할 근거

| Phase | 여기서 멈춰도 괜찮은 이유 |
| --- | --- |
| 1 합성 데이터로 흐름 완성(선행물) | 운영·외부 계정과 연결이 없다. 뒤 단계가 모두 이 script를 쓴다 |
| 2 외부 저장·열쇠·알림 | 합성 파일만 올라간다. 예약은 꺼져 있다 |
| 3 실제 DB 백업 🎯 | DB 백업이 매주 쌓인다. 사진만 빠져 있고 그 사실을 runbook에 적는다 |
| 4 사진 백업 | DB 백업이 먼저 끝나므로 사진 실패가 DB 백업을 막지 않는다 |
| 5 운영 절차 마감 | 문서만 남는다 |

## Test Strategy

- Phase 1에서 실패 시험을 먼저 만들고 script를 맞춘다. 시험 container는 운영처럼 TLS와 비superuser 소유자를 쓴다.
- B2와 Healthchecks 호출은 시험 때만 가짜 `b2`·`curl` 명령을 `PATH` 앞에 두어 기록한다. `backup.sh` 안에는 시험용 우회 옵션을 만들지 않는다.
- 매 실행의 자체 복원 확인은 "비어 있거나 복원 안 되는 백업"을, 월 1회 확인은 "외부 사본과 열쇠"를 검증한다. 서로 대신하지 않는다.

---

# 섹션 3 — 할 일 (Tasks)

> `<owner>`·`<backup-repo>`·`<run-id>` 등은 실행 때 채운다. 실제 접속 주소와 프로젝트 식별자는 이 문서에 적지 않는다.
> 경로 앞 `[비공개]`는 새 비공개 저장소의 파일이다. 명령은 bash 기준이다.

## Phase 1: 합성 데이터로 전체 흐름 완성 (complexity: medium)

운영 접속, B2 계정, 실제 secret이 필요 없다. 시험은 GitHub runner에서 돌므로 이 PC의 Docker도 필요 없다.

- [x] T001 비공개 저장소 생성과 기본 설정 — `[비공개] README.md` `category:quick`
  - **Goal**: 승인 A1 뒤 본인만 접근하는 비공개 저장소가 있고, 실행 기록 보관이 400일이다(기본 90일은 백업 보관 100일보다 짧아 해시 기록이 먼저 사라진다).
  - **References**: 위 구현 규칙 7·9. README에는 구조와 "백업 파일을 commit하지 않는다"만 먼저 적는다.
  - **Must NOT do**: secret 등록, 예약, 백업 파일 commit. `.gitignore`에 `*.dump`·`*.age`·`*.key`를 넣는다.
  - **QA**
    - `gh repo view <owner>/<backup-repo> --json visibility --jq .visibility` → `PRIVATE`
    - `gh api repos/<owner>/<backup-repo>/collaborators --jq length` → `1`
    - `gh secret list -R <owner>/<backup-repo>` → 출력 없음
    - Settings → Actions → General의 보관 기간 → `400`(화면 확인)

- [x] T002 백업 계정 SQL과 합성 데이터 — `[비공개] sql/backup-role.sql`, `[비공개] test/fixture.sql`, `[비공개] sql/catalog-fingerprint.sql` (depends on T001) `category:ultrabrain`
  - **Goal**: 운영에 쓸 SQL 원문을 운영과 비슷한 권한 구조에서 시험할 수 있다. 권한은 `public` 읽기로만 좁힌다.
    ```sql
    create role backup_reader login bypassrls;
    alter role backup_reader set default_transaction_read_only = on;
    grant usage on schema public to backup_reader;
    grant select on all tables in schema public to backup_reader;
    grant select on all sequences in schema public to backup_reader;
    alter default privileges for role postgres in schema public grant select on tables to backup_reader;
    alter default privileges for role postgres in schema public grant select on sequences to backup_reader;
    ```
  - **References**
    - [migrations](../../prisma/migrations) — 시험 DB의 구조. public 저장소의 고정 SHA를 checkout해 폴더 이름순으로 `psql`에 넣는다(npm 설치 불필요)
    - [catalog-fingerprint.sql](../../evidence/commerce-migration-preflight-2026-12-01/catalog-fingerprint.sql) — 구조 지문 8종. 내용을 바꾸지 않고 복사하며 출처 commit을 README에 적는다
  - **Must NOT do**: `pg_read_all_data` 부여(실패가 확인될 때만 A3에서 다시 승인), SQL에 비밀번호 기재, 실제 고객 데이터 사용.
  - **QA**: T005의 S1·S4·S8. 시험 DB에서 `postgres`는 `NOSUPERUSER CREATEROLE BYPASSRLS`인 table 소유자다. 합성 `User`·`Product`는 각 1행 이상, `_prisma_migrations`는 `psql`로 migration을 넣으면 생기지 않으므로 fixture가 table을 만들고 폴더 수만큼 넣는다.

- [x] T003 복원 확인 script — `[비공개] restore-check.sh` (depends on T001) `category:ultrabrain`
  - **Goal**: `restore-check.sh <dump>`가 network 없는 일회용 container에 복원하고 table 수, table별 행 수, 구조 지문을 출력한다. 월 1회 복원에도 같은 script를 쓴다.
  - **References**: 구현 규칙 1·4. 핵심 명령은 다음과 같다.
    ```bash
    docker run -d --rm --name restore-check --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17.12@<digest>
    # pg_isready -h 127.0.0.1로 준비를 기다린 뒤(초기화용 임시 서버에 속지 않도록) dump를 /tmp/public.dump로 복사한다. 아래는 container 안에서 실행한다.
    pg_restore --list /tmp/public.dump > /tmp/toc
    grep -c ' SCHEMA - public ' /tmp/toc                       # 정확히 1
    grep -v ' SCHEMA - public ' /tmp/toc > /tmp/toc2
    pg_restore -U postgres -d postgres --use-list=/tmp/toc2 --single-transaction --no-owner --no-privileges /tmp/public.dump
    ```
  - **Must NOT do**: DROP, host port 공개, 행 내용 출력. 백업 안의 파일이나 명령을 실행하지 않는다.
  - **QA**: 정상 dump → exit 0. 잘린 dump(앞 1000 byte)와 `User` 0행 dump → 0이 아닌 코드. 끝난 뒤 `docker ps -aq --filter name=restore-check` → 출력 없음.

- [x] T004 백업 script와 workflow — `[비공개] backup.sh`, `[비공개] .github/workflows/backup.yml` (depends on T002, T003) `category:ultrabrain`
  - **Goal**: 순서가 고정된 script 하나가 있다: 입력 검사 → 시작 신호 → 원본 구조 지문 → dump → 복원 확인(원본 지문과 같고 `User`·`Product`·`_prisma_migrations`가 0보다 큼) → 암호화 → 업로드 → 파일명·크기·SHA-256·행 수를 실행 요약에 기록 → 성공 신호.
  - **References**: 구현 규칙 전부. dump 명령은 다음과 같고, 비밀번호는 `PGPASSWORD` 환경값으로만 넘긴다.
    ```bash
    pg_dump -h "$DB_HOST" -p 5432 -U "$DB_USER" -d postgres \
      --schema=public --format=custom --no-privileges --file=public.dump   # PGSSLMODE=verify-full, PGSSLROOTCERT 지정
    # age 내려받기 확인
    echo "63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd  age-v1.4.0-linux-amd64.tar.gz" | sha256sum -c
    ```
    b2 CLI 버전과 해시는 이때 공식 release에서 수집해 같은 방식으로 고정한다.
  - **Must NOT do**: `schedule` 추가(trigger는 `workflow_dispatch`만), secret 등록, 시험용 우회 옵션. 시작 신호 실패만은 경고 후 계속한다(백업이 더 중요하다).
  - **QA**
    - `bash -n backup.sh && bash -n restore-check.sh` → exit 0
    - `grep -nE -- '--enable-row-security|set -x|rclone' backup.sh` → 출력 없음
    - `grep -nE 'schedule:|push:|pull_request|upload-artifact' .github/workflows/backup.yml` → 출력 없음
    - 수동 실행은 workflow 파일이 기본 branch에 있어야 되므로 `backup.yml`·`selftest.yml`을 먼저 기본 branch에 올린다
    - secret 없이 `backup.yml` 수동 실행 → 입력 검사에서 실패, dump 단계에 도달하지 않음

- [x] T005 자체 시험 — `[비공개] test/selftest.sh`, `[비공개] .github/workflows/selftest.yml` (depends on T004) `category:ultrabrain`
  - **Goal**: secret을 하나도 참조하지 않는 수동 workflow가 아래 12개를 실행하고 마지막 줄에 `SELFTEST PASS 12/12`를 출력한다. 실패 시험은 모두 "0이 아닌 코드 + 성공 신호 0회"이고, S10 말고는 업로드도 0회다.

    | # | 상황 | 기대 |
    | --- | --- | --- |
    | S1 | 정상, `backup-role.sql`로 만든 계정 | exit 0, 업로드 1회, 성공 신호 1회 |
    | S2·S3 | 임시 열쇠 A만, B만으로 각각 복호화 | 둘 다 원래 dump와 SHA-256 같음 |
    | S4 | 계정 생성 뒤 새 table 추가 | 새 table도 백업에 있음 |
    | S5 | `User` 0행 | 실패 |
    | S6 | port 6543 | 접속 전에 실패 |
    | S7 | age 파일 해시 불일치 | 실패 |
    | S8 | `bypassrls` 없는 계정 | dump 실패(0행 성공이 아님) |
    | S9 | 공개키가 1개 또는 지문 불일치 | 암호화 전에 실패 |
    | S10 | 업로드 명령 실패 | 실패 신호 1회 |
    | S11 | 다른 CA(인증서 발급 기관) 인증서 | 접속 실패 |
    | S12 | 전체 로그 검사 | 시험 비밀번호·시험 이메일이 0번 나옴 |
  - **References**: 임시 열쇠는 실행 중 만들고 버린다. 양자내성 열쇠 생성 옵션은 고정한 버전의 `age-keygen --help`로 확인한다.
  - **Must NOT do**: 실패 원인을 확인하지 않고 "0이 아닌 코드"만 보기(각 시험은 기대한 오류 문구도 확인), 시험을 지우거나 기준을 낮춰 통과시키기.
  - **QA**
    ```bash
    gh workflow run selftest.yml -R <owner>/<backup-repo> --ref <branch>
    gh run list -R <owner>/<backup-repo> --workflow selftest.yml --limit 1 --json databaseId --jq '.[0].databaseId'   # <run-id>
    gh run watch <run-id> -R <owner>/<backup-repo> --exit-status                                    # exit 0
    gh run view <run-id> -R <owner>/<backup-repo> --log | grep -c 'SELFTEST PASS 12/12'             # 1 이상
    gh api repos/<owner>/<backup-repo>/actions/runs/<run-id>/artifacts --jq .total_count            # 0
    ```
    거꾸로 `backup.sh`에서 port 검사를 지운 임시 branch로 실행하면 S6이 실패해야 한다(시험이 실제로 잡는지 확인).

- [x] T006 적대검증 1회차 — `[비공개] backup.sh`, `[비공개] restore-check.sh`, `[비공개] .github/workflows/backup.yml`, `[비공개] sql/backup-role.sql` (depends on T005) `category:ultrabrain`
  - **Goal**: `adversarial-round` workflow로 위 4개 파일만 검토하고 지적을 반영한다. **운영 secret을 넣기 전에** 끝낸다.
  - **Must NOT do**: 이미 결정한 것(위 결정 표, OUT)을 결함으로 처리, 시험 파일로 범위 확대.
  - **QA**: 반영 뒤 T005 재실행 → `SELFTEST PASS 12/12`. 1회차 반영 실코드 줄 수를 Implementation Log에 적는다.

- [x] T007 [P] 확정된 보관 결정을 runbook에 반영 — [operations-runbook.md](operations-runbook.md#백업-조건) `category:writing`
  - **Goal**: "보관은 일별 14개·월별 3개"를 "모든 백업 약 100일"로, 저장소 줄을 "Backblaze B2 EU Central"로 바꾸고 이 plan을 연결한다. 백업이 이미 동작하는 것처럼 쓰지 않는다.
  - **Must NOT do**: 시나리오 F 수정(실제 백업이 생기는 T014에서 고친다).
  - **QA**: `grep -n '일별 14개' docs/work-plans/operations-runbook.md` → 출력 없음. `grep -c 'offsite-backup.md' docs/work-plans/operations-runbook.md` → 1 이상.

**Checkpoint**: 합성 데이터로 백업·암호화·복호화·복원과 실패 시험이 통과한다. 운영과 외부 저장소에는 아무 변화가 없다.

## Phase 2: 외부 저장·열쇠·알림 연결 (complexity: medium)

합성 파일만 쓴다. 착수 직전에 세부 명령을 채운다.

- [ ] T008 B2 bucket·올리기 key — `[비공개] README.md` (depends on T006) `category:quick`
  - **DoD 방향**: 대표가 가입하고 bucket을 비공개로, **생성할 때 Object Lock을 켜서** 만든다. 기본 잠금 governance 90일, 100일 뒤 숨김, 1일 뒤 삭제. key 권한은 이 bucket의 `listBuckets,writeFiles`만이며, 업로드가 실패할 때만 `listAllBucketNames`를 더한다. 설정 조회 결과가 이 값과 같다.
  - **영향**: 새 외부 계정. 카드 없이 Object Lock이 안 되면 멈추고 대표에게 카드 등록 여부를 묻는다.
- [ ] T009 열쇠 2개 생성과 공개키 등록 — `[비공개] README.md`, `[비공개] recipients.sha256` (depends on T006) `category:quick`
  - **DoD 방향**: 대표가 본인 컴퓨터에서 만들고 A는 비밀번호 앱, B는 종이에 둔다. GitHub secret에는 공개키 2개만, 저장소에는 그 지문만 둔다. 종이 열쇠는 **종이를 보고 직접 입력해** 푼다. 확인 뒤 컴퓨터의 열쇠 파일을 지운다.
  - **영향**: 둘 다 잃으면 모든 백업을 열 수 없다. 비밀번호 앱과 B2 계정이 같은 복구 이메일만 쓰지 않게 안내한다.
- [ ] T010 Healthchecks 감시 2개 — `[비공개] README.md` (depends on T006) `category:quick`
  - **DoD 방향**: ① 백업: 예약과 같은 cron(UTC `17 23 * * 6`), 여유 3시간. job 제한 30분보다 길어야 한다. ② 월간 복원: 31일, 여유 7일. "계속 멈춰 있음" 이메일 알림도 켠다.
- [ ] T011 연결 시험 — `[비공개] test/remote-check.sh` (depends on T008, T009, T010) `category:quick`
  - **DoD 방향**: 합성 백업이 실제 B2에 올라가고, 같은 key의 내려받기·영구 삭제가 **권한 오류로** 실패한다. B2 웹에서 내려받은 파일이 열쇠 A와 B로 각각 열린다. 신호를 보내지 않은 경우와 실패 신호를 보낸 경우 모두 알림이 온다(시험 뒤 감시 설정을 원래 값으로 되돌려 조회하고, 예약을 켤 때까지 감시를 일시 정지한다. 신호를 받으면 정지가 저절로 풀리는지는 미확인이라 이때 확인하고, 풀린다면 T013 뒤에 다시 정지한다). B2 웹 다운로드가 안 되면 읽기 전용 key를 비밀번호 앱에만 둔다. 정상 신호의 응답 본문이 정확히 `OK`이고 없는 감시 주소의 본문은 다른지 실제로 확인한다(`backup.sh`가 이 차이로 판정한다).

**Checkpoint**: 외부 저장소·열쇠·알림이 합성 파일로 검증됐다. 운영 접속 정보는 아직 어디에도 없다.

## Phase 3: 실제 DB 백업 🎯 (complexity: high)

- [ ] T012 운영 사전 확인과 백업 계정 생성(**승인 A3**) — `[비공개] sql/backup-role.sql`, `[비공개] certs/supabase-ca.crt` (depends on T011) `category:ultrabrain`
  - **DoD 방향**
    - 먼저 읽기 전용으로 public table 수·policy 수·table 소유자, bucket 공개 여부, 사진 수·용량을 확인한다. 소유자가 `postgres`가 아니면 멈추고 SQL을 고쳐 다시 승인받는다.
    - T002 SQL 원문을 보여 드리고 승인받아 실행한다. 비밀번호는 대표가 `psql`의 `\password backup_reader`로 설정한다. 그 전에는 로그인할 수 없다.
    - 생성 뒤 `rolsuper=f`, `rolbypassrls=t`, `User` table의 INSERT·UPDATE·DELETE 권한이 모두 `f`다.
  - **영향**: 운영 DB에 계정과 읽기 권한만 추가한다. 데이터와 구조는 바뀌지 않는다. 차단은 `sql/backup-role.sql` 머리말의 두 단계(새 접속 차단 → 열린 접속 끊기)를 따르며, 운영 `postgres`가 다른 계정의 접속을 끊을 수 있는지 먼저 조회한다. [ADR-009](../adr/adr-009-prisma-migration-baseline.md)의 대상 식별과 별도 승인을 따른다.
- [ ] T013 수동 백업 1회와 외부 사본 복원(**승인 A2**) — `[비공개] README.md` (depends on T012) `category:ultrabrain`
  - **DoD 방향**: 대표가 운영 secret을 입력한 뒤 수동 실행이 성공하고 artifact는 0개다. B2에서 내려받은 파일의 SHA-256이 실행 요약과 같다. 대표가 푼 dump로 `restore-check.sh`가 통과하고, table 수·행 수·구조 지문이 실행 요약과 같다(고정 숫자 30과 비교하지 않는다). 끝나면 복호화한 파일을 지우고 Docker를 종료한다.
  - **영향**: 복호화한 dump에는 개인정보가 있다. 화면에는 개수와 지문만 낸다.
- [ ] T014 예약 켜기(**승인 A4**)와 복구 문서 갱신 — `[비공개] .github/workflows/backup.yml`, [operations-runbook.md](operations-runbook.md) (depends on T013) `category:quick`
  - **DoD 방향**: UTC `17 23 * * 6`(두바이 일요일 03:17) 예약을 켜고 일시 정지한 감시도 다시 켠다. 첫 **예약** 실행이 성공하면 그 파일로 복원과 열쇠 A·B 확인을 반복한다. runbook 시나리오 F와 남은 실행에 새 백업 위치, 복원 README, "사진은 아직 없음"을 적는다.
  - **영향**: 이때부터 운영 DB를 매주 읽는다. 예약이 늦거나 빠지면 알림이 오고 수동 버튼으로 다시 실행한다.

**Checkpoint**: 매주 DB 백업이 외부에 쌓이고, 예약 백업 1개의 복원이 확인됐다.

## Phase 4: 사진 백업 (complexity: medium)

- [ ] T015 사진 묶음 생성·암호화·업로드 — `[비공개] backup-photos.sh`, `[비공개] backup.sh`, `[비공개] test/selftest.sh` (depends on T014) `category:ultrabrain`
  - **DoD 방향**
    - DB 업로드가 끝난 뒤 실행한다. 사진이 실패해도 DB 사본은 남고, job은 실패로 알린다.
    - dump 전체에서 자기 프로젝트의 `/storage/v1/object/public/` URL만 뽑는다. `Product.images`·`User.avatar`·OOTD와 리뷰의 `imageUrls`, JSON 속 URL을 포함한다. 다른 주소는 받지 않는다.
    - 사진 0장, 직전 기준보다 급감, 200이 아닌 응답은 실패다. 404만 재확인 뒤 개수를 기록하고, 대표가 확인한 허용 수(기본 0)를 넘으면 실패다.
    - 원래 경로에는 사용자 ID가 있으므로 묶음 안에만 두고, 외부 파일명은 시각만 쓴다.
    - 총 300 MB를 넘으면 경고하고 별도 plan을 검토한다(주 1회 15개면 약 4.5 GB, B2 무료 10 GB).
    - 위 실패 조건을 자체 시험에 추가한다.
  - **영향**: Supabase 무료 전송량(월 5 GB, 사이트와 공유)을 쓴다. bucket이 비공개로 바뀌면 조용히 건너뛰지 않고 실패한다.
- [ ] T016 사진 사본 확인 — `[비공개] README.md` (depends on T015) `category:quick`
  - **DoD 방향**: 예약 또는 수동 실행의 사진 파일을 외부에서 내려받아 열고 개수를 실행 요약과 비교한다. Supabase 화면의 파일 수와의 차이를 고아 파일 등으로 설명한다. 대표가 샘플 3장을 본다.
- [ ] T017 적대검증 2회차(조건부) — `[비공개] backup.sh`, `[비공개] backup-photos.sh`, `[비공개] .github/workflows/backup.yml` (depends on T015) `category:ultrabrain`
  - **DoD 방향**: 1회차 반영 실코드가 1줄 이상일 때만, 1회차 뒤 바뀐 파일만 본다. 0줄이었다면 생략하고 기록한다. 반영 뒤 자체 시험을 다시 통과시킨다. 3회차는 없다.

**Checkpoint**: DB와 사진이 모두 외부에 쌓인다.

## Phase 5: 운영 절차 마감 (complexity: low)

- [ ] T018 월간 복원·사고 절차 — `[비공개] README.md` (depends on T016, T017) `category:writing`
  - **DoD 방향**: 월 1회 복원(평소 열쇠 A, 반년에 한 번 종이 열쇠 B)과 완료 신호, 운영 migration 직전 수동 백업, 열쇠·key 유출과 분실 때 교체 순서를 적는다. 복원한 DB를 공개하기 전에 **백업 시점 이후의 탈퇴·삭제를 다시 적용한다**는 줄을 넣는다.
- [ ] T019 저장소 문서 갱신 — [operations-runbook.md](operations-runbook.md), [sales-launch-checklist.md](sales-launch-checklist.md), [roadmap.md](roadmap.md), [session.md](../../.claude/rules/session.md) (depends on T018) `category:writing`
  - **DoD 방향**: 매일 전환 조건을 대표가 정한 문구로 적는다. 분기 점검에 Healthchecks 로그인, 예약이 켜져 있는지, 100일이 지난 백업이 실제로 지워졌는지, B2 사용량을 추가한다. 백업 완료 상태는 한 곳(runbook)에 쓰고 나머지는 연결한다.

**Checkpoint**: 대표가 문서만 보고 월간 복원과 수동 백업을 할 수 있다.

---

## Task Dependency Graph

| Task | Depends On | Reason |
| --- | --- | --- |
| T001 | None | 저장소가 먼저(승인 A1) |
| T002, T003 | T001 | T001 뒤에 진행, 둘은 서로 의존하지 않음 |
| T004 → T005 → T006 | 앞 task | script → 시험 → 검토 |
| T007 | None | 이 저장소 문서만 |
| T008, T009, T010 | T006 | 같은 README를 고치므로 순차 |
| T011 | T008, T009, T010 | 세 연결을 함께 시험 |
| T012 → T013 → T014 | 앞 task(T012는 T011) | 계정 → 수동 복원 → 예약 |
| T015 | T014 | DB 백업이 안정된 뒤 |
| T016, T017 | T015 | 결과 확인과 검토 |
| T018 → T019 | T016, T017 | 확정된 절차를 문서화 |

Critical Path: T001 → T002 → T004 → T005 → T006 → T008 → T011 → T012 → T013 → T014 → T015 → T017 → T018 → T019

---

## 미확인 항목

| 항목 | 확정 시점 | 안 되면 |
| --- | --- | --- |
| public 읽기만 가진 계정으로 `pg_dump` 성공 | Phase 1(시험 DB), Phase 3(운영) | 필요한 권한만 더해 A3에서 다시 승인 |
| 카드 없는 B2 계정의 Object Lock, 무료 한도·상한 도달 시 동작 | Phase 2 | 대표가 카드 등록 여부 결정 |
| `listBuckets,writeFiles`만으로 업로드, B2 웹 다운로드 | Phase 2 | T008·T011의 대안 |
| b2 CLI 버전·해시, `postgres:17.12` digest, checkout SHA | Phase 1 | 고정 전에는 진행하지 않음 |
| pooler에서 새 계정 로그인, `verify-full`, `\password` | Phase 3 | 멈추고 보고. TLS 검증을 낮추지 않음 |
| bucket 공개 여부, 사진 수·용량, 현재 table·policy 수 | Phase 3 | 비공개 bucket이면 Phase 4 방식 재설계 |
| 비공개 저장소의 60일 예약 중지 예외, GitHub Actions 잔여량 | Phase 3 이후 관찰 | 누락 알림이 보완, 수동 실행 |
| Supabase Free 일시 정지를 주 1회 백업이 막는지 | 막지 못한다고 가정 | 누락 알림, Supabase 안내 메일 확인 |
| 100일 뒤 실제 자동 삭제 | 첫 업로드 100일 뒤 분기 점검 | 규칙 수정 |
| 100일 보관과 EU 보관의 법적 적정성 | 판매 전 전문가 확인([체크리스트](sales-launch-checklist.md)) | 보관 일수 조정 |
| enum 값을 중간에 끼워 넣는 migration을 하면 구조 지문이 달라져 백업이 계속 실패한다(시험으로 확인, 현재 그런 migration 없음) | 그런 migration을 만들 때 | 지문 SQL의 순번 계산을 바꾼다. 조용히 통과하지 않고 실패 알림이 온다 |
| 12월 1일 백업의 위치 | 대표 확인(늦어도 Phase 3) | 없으면 "찾지 못함"으로 기록 |

12월 1일 백업은 [증빙](../../evidence/production-backup-restore-2026-12-01/verification.md)에 `state/` 아래 보관으로 적혀 있지만 이 PC의 저장소에는 `state/`가 없다. 증빙에는 암호화하지 않은 CSV 2개도 같은 컴퓨터에 있다고 적혀 있으므로 위치 확인이 필요하다. 새 백업의 복원이 확인되기 전까지 유일하게 검증된 운영 백업이다.

## 결정 필요

- **매일 백업으로 바꾸는 시점**: 제안은 "공개 가입을 열기 전". Phase 5에서 대표가 정한다. 바꿀 때는 DB 예약과 Healthchecks 주기만 고치고 사진은 주 1회로 둔다. [체크리스트](sales-launch-checklist.md)의 "판매 전에는 매일" 조건은 그대로다.

## 남는 위험

- B2 계정 자체가 탈취되면 Object Lock으로도 막지 못한다. 2단계 인증이 필수다.
- GitHub 계정이 탈취되면 백업용 DB 접속 정보가 노출된다. 읽기만 가능하지만 고객 정보는 읽힌다.
- 복원되는 것은 앱 데이터(`public`)와 사진이다. Supabase 전체 복구는 아니다.
- 탈퇴한 고객의 정보도 백업에 최대 약 100일 남는다.

## Final Verification

- [ ] F1. 저장소 경계 — `gh repo view ... --jq .visibility` → `PRIVATE`. public 저장소에서 `git ls-files | grep -Ei '\.(dump|age|enc|key)$'` → 출력 없음. 모든 백업 실행의 artifact `total_count` → `0`
- [ ] F2. 최신 script로 자체 시험 재실행 → 마지막 줄이 전체 통과, 실패 0
- [ ] F3. 예약 실행 확인 — `gh run list --workflow backup.yml --event schedule --limit 1 --json conclusion` → `success`, 같은 이름의 파일이 B2에 있음
- [ ] F4. F3의 **예약** 백업을 내려받아 해시 일치 → 열쇠 A와 B로 각각 열림 → 격리 복원 결과가 실행 요약과 같음
- [ ] F5. 사진 묶음의 개수 일치, 샘플 3장 대표 확인
- [ ] F6. 올리기 key의 내려받기·영구 삭제 거부, 잠금 90일·삭제 규칙 100일/1일 조회
- [ ] F7. 누락 알림과 실패 알림을 대표가 실제로 받음
- [ ] F8. validator의 의도 검증 통과와 대표의 최종 확인(risk 2)

---

## Decisions

- 2026-12-23: 위 "확정된 결정" 표 — 사용자 결정.
- 2026-12-23: 복원 전용 key, 백업 서명, 두 번째 저장 업체는 넣지 않는다. 이 규모에서는 해시 기록과 월간 복원으로 충분하다고 판단했다(plan 제안, 승인 대상).
- 2026-12-23: plan 승인(사용자). A1~A4는 포함하지 않으며 각 시점에 따로 승인받는다. T017의 적대검증 2회차는 조건부 그대로 둔다.

## Implementation Log

- 2026-12-23 Phase 1(T001~T007) 완료. 비공개 저장소 생성(A1 승인), 실행 기록 보관 400일. 운영 DB·외부 저장소 접속 0회, 비밀값 등록 0개.
  - 자체 시험 `SELFTEST PASS 12/12`. 보호 코드를 일부러 망가뜨린 변이는 마지막 시험 기준으로 모두 실패로 잡힌다.
  - 적대검증 1회차: 보안·로직·데이터 관점. 확인된 지적은 모두 MINOR이고 반영 실코드는 17줄이다 — 복원 오류 원문 비출력, 해시를 확인한 도구만 경로로 호출, port 가림 해제, 무시된 신호 감지, 강제 종료 때 실패 신호. 1줄 이상이므로 T017(2회차)의 조건을 충족한다.
  - 의도 검증(validator): 첫 판정 INTENT_FAIL(실패 항목 이름 미출력, 변이 시험 부족, README 출처 누락). 세 가지를 고치고 12/12를 확인했다. 재판정은 받지 않았다.
  - plan과 다른 점: 도구 설치와 버전 고정을 `install-tools.sh`·`versions.sh`로 나눴다. `DB_PORT`는 secret이 아니라 고정값이다(가려지면 기록된 해시가 깨진다).
  - 미확인: GitHub 2단계 인증(대표만 볼 수 있음), 실제 B2 업로드와 Healthchecks 응답(T011).
