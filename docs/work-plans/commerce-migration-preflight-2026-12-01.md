# 운영 거래 DB migration 사전 점검 — 2026-12-01

**결론: 운영 적용은 보류(NO-GO)다.** public 앱 구조 drift는 발견하지 않았고 신규3개는 합성 PostgreSQL17 복원본에서 적용됐지만, 최신 운영 public 백업의 격리 복원은 후속 검증에서 완료했지만 후속 로컬 transaction 보호·성공/실패/잠금 리허설까지 완료했으며 PR/CI 및 운영 계획·승인이 남아 있다. 판매·스키마 활성화 설정은 변경하지 않았다.

## 후속 transaction 보호 — 로컬 완료

신규3개 실제 migration 파일에 BEGIN/COMMIT 및 SET LOCAL lock5초/statement30초를 추가했다. 최신 운영 백업의 별도 복제본에서 실제 Prisma 정상22개 적용·각 파일 실패3건/잠금 timeout3건 rollback·기존 행 보존·schema parity·실패 후 재시도 차단을 확인했다. 이전 파일은 commit되고 실패 파일의 unfinished history가 남는다. 운영에는 적용하지 않았다. 아래 "현재 SQL"·"후보" 표현은 보호 적용 전 사전 점검 시점의 기록이다. 최신 코드는 [후속 검증](../../evidence/migration-transactions-2026-12-01/verification.md)을 따른다.

## 운영 현황과 drift

대상은 Supabase potata `ptosrqkdatrygksyuvpm`, main Production, DB postgres, PostgreSQL17.6, Free/Nano/Mumbai다. 로그인된 dashboard와 SQL Editor에서 metadata·집계 SELECT만 `BEGIN READ ONLY`/`ROLLBACK`으로 조회했다. readOnly=on을 확인했다. 운영 DDL/DML, migrate deploy/resolve/reset, backup restore, 재고/계정/주문 변경은 하지 않았다.

- 적용 migration19개, latest20261014120000_rate_limit_bucket, 실패/미완료0·rolledBack0. 신규20~22번은 미적용이며4개 새 테이블은 모두 없다.
- 기존19개 재구성본과 public 컬럼248·제약99·인덱스100·enum25·RLS30 = **502개 정의** 및 policy/사용자trigger/비확장 public함수0개의 category별 fingerprint가 모두 일치했다. 로컬PG18.7뿐 아니라 PG17.12 재구성본에서도 일치했다.
- checksum은17개 byte-identical, RLS 및 rate-limit migration2개는 현재LF 파일을CRLF로 바꾸면 운영checksum과 정확히 일치했다. SQL 내용 변경 증거가 아니며 운영 이력을 수정하지 않았다. 동일 CRLF 이력을 만든 합성복원본에 현재LF 파일로 deploy도 성공했다.
- 대상 Order0행/PENDING0, user+key 중복0. 기존global unique index valid/unique=true, constraint-owned=false로 교체 대상이 맞다.
- 영향 테이블 총 크기: Order64KiB, User80KiB, ProductVariant64KiB. 조회 순간 active/idle-in-transaction/열린 transaction age 모두0. 적용 시점 잠금·부하는 다시 확인해야 한다.

이 비교는 public 앱 구조에 대한 drift 점검이다. 운영 DSN으로 직접 실행한 Prisma migrate diff 결과는 아니다. role/owner/ACL/default privilege·확장·auth/storage 관리 schema/Storage 파일·플랫폼 설정과 전체 데이터 동일성은 비교하지 않았다. 신규3개 미적용 차이는 예상된 변경이며 drift로 세지 않는다.

## 백업·복원 가능성

운영 Scheduled backups 화면은 **Free Plan does not include project backups**, PITR은 Pro add-on 안내다. 사용자가 선택할 최신 scheduled backup/PITR 복원 지점을 확인하지 못했다. 유료 전환·백업 생성·운영 restore는 하지 않았다. Supabase 내부 보관분이 전혀 없다는 판정이 아니라 현재 제공되는 복원 경로의 확인 결과다.

2026-10-03 public dump/복원 이력은 문서에 있지만 해당 dump는 현재 workspace `state/db-backups/`에 없다. 최신 운영 상태의 복원 증거로 사용할 수 없다. 공식 문서도 Free 프로젝트의 정기 off-site logical export와 Storage 파일 별도 보관을 안내한다. [Supabase backup 문서](https://supabase.com/docs/guides/platform/backups)

로컬에서는 개인정보가 없는 합성 데이터로 다음을 검증했다.

1. PG17.12에 기존19개 및 운영과 같은 checksum 이력을 재구성하고 합성 User/Product/Variant/Order 각1개를 만들었다.
2. pg_dump17.12 custom public backup96,755bytes를 만들고 별도 빈DB들에 pg_restore17.12 `--single-transaction --exit-on-error`로 복원했다. 기본public schema 생성TOC1건만 제외해 schema 삭제 없이 복원했다.
3. 기존29개 앱 테이블의 행 hash·구조가 일치했다. 새3개 적용 뒤에도 기존 컬럼의 행hash가 유지되고 legacyOrder는 PENDING/total130/AED/NONE, hash/주소null이었다. metadata22 applied/unfinished0, 새4테이블RLS=true, Prisma schema diff exit0이었다.

**이것은 도구·SQL·합성 데이터 복원 리허설이다. 최신 운영 백업 복원 성공을 의미하지 않는다.** production17.6과 같은 major지만 patch17.12이며 운영 데이터/role/ACL/Storage 복원과 실제 잠금 부하는 별도다. 덤프 binary는 Git에 넣지 않았다.

## 후속 최신 운영 백업 복원 — 완료

2026-12-01 21:54:34 GST에 운영 public30테이블을 동일 READ ONLY snapshot으로 다운로드하고 AES-256-GCM 암호화했다. 전용 로컬 PG17.12/55441에 복원하여 총78행(앱59+원본history19), 30테이블 행 수·내용 해시 및 catalog8종이 모두 일치했고 독립 새 연결에서도 확인했다. Product9/Variant40/User3/Order0이다. 합성 리허설과 구분되는 실제 운영 앱 데이터 복원 증거다.

기존19개 기준 schema-only artifact와 이름 지정 JSON 복원을 결합했다. 일부 물리 컬럼 순서는 달랐으며 논리 구조를 비교했다. auth/storage 객체·파일/role/ACL/플랫폼 전체 복원은 포함하지 않았다. 백업·키·복원 DB는 Git 제외 비공개 로컬 경로에 보관한다. 최신 public 백업 gate는 충족했다. 후속 로컬 transaction 보호·리허설도 완료했으며 PR/CI·운영 승인 gate는 남는다. 신규3개 migration과 판매 활성화는 실행하지 않았다. [실제 백업·복원 증빙](../../evidence/production-backup-restore-2026-12-01/verification.md).

## 적용할 변경과 확인된 위험

| 변경 | 영향·위험 |
| --- | --- |
| 주문 예약 | Order 컬럼7개·enum1개, global unique index→user+key unique, 예약 원장·FK/RLS. 기존주문은NONE, 재고 추정 반환 없음 |
| 결제 원장 | enum3개, 시도/이벤트 원장·금액CHECK·unique·FK/RLS. 기존 주문에 시도/이벤트를 생성하지 않음 |
| 관리자 대조 | enum1개, 검토 metadata·이력/FK/RLS. 결제 확정·환불·재고 변경이 아님 |
| DDL 잠금 | ALTER/일반index/FK가 Order·User·ProductVariant에 잠금을 요구한다. 일반 CREATE INDEX는 쓰기를 막을 수 있고 ALTER TABLE은 강한 잠금이 필요하다. [PostgreSQL17 index](https://www.postgresql.org/docs/17/sql-createindex.html), [잠금 문서](https://www.postgresql.org/docs/17/explicit-locking.html) |
| **실패 시 부분 적용** | 현재3파일에는BEGIN/COMMIT이 없다. 동일Prisma7.10.1/PG17.12 실패주입에서 실패 파일 앞의 CREATE/INSERT가 남고 RLS=false였으며 이전3개도commit됐다. 파일/배치 전체 자동rollback을 가정하면 안 된다 |
| 복구·재실행 | 중간 실패 후 재실행은 중복object/실패history로 막힐 수 있다. 실제 잔존object와history를 확인해 별도 복구 계획이 필요하다. checksum 직접수정·blind resolve/redeploy 금지 |

현재처럼 CREATE TABLE 뒤 마지막에RLS를 켜는 SQL은 파일 중간 실패 시 보호되지 않은 테이블이 남을 수 있다. 실제 Supabase default privilege는 별도 확인 대상이다. 명시적transaction 후보에서는 동일 실패 테이블이 남지 않았고 신규3개·기존29테이블 보존/RLS가 검증됐다. **아직 운영 미적용인 신규3개를 transaction으로 감싸는 별도 수정안**을 우선 권장한다. 사전 점검 당시에는 migration 파일을 변경하지 않았으며 후속 로컬 보호 반영은 문서 상단 결과를 따른다. [당시 보호 후보·실패 경계](../../evidence/commerce-migration-preflight-2026-12-01/transaction-wrapper-proposal.md)

## 판매 차단과 다음 순서

Vercel 프로젝트/공유 환경변수에서 COMMERCE 검색 결과 모두0건이며 값을 reveal하거나 변경하지 않았다. main3cb5aa4는 COMMERCE_ORDERS_ENABLED와 COMMERCE_SCHEMA_READY가 정확히true일 때만 각각 활성화되므로 현재 기본 닫힘 정책을 유지한다. 운영에 주문을 보내 확인하는 쓰기 QA는 하지 않았다.

1. **완료:** 최신 운영 public logical snapshot 확보·암호화·별도 PG17 복원·구조/행 hash 대조. **남음:** 별도 장치 보관·키/보존 정책 및 Storage/플랫폼 복구 범위 확정.
2. **로컬 완료:** 신규3개 transaction 보호 및 최신 백업 복제본 성공·실패·잠금 timeout/재시도 차단 검증. **남음:** PR/원격 CI와 운영 실패 복구 계획 검토. 기존19개 이력은 보존한다.
3. 적용 시간·담당·lock/statement timeout·관찰/중단·부분완료 복구 기준을 확정한다. 실행 직전history/drift·backup·장기transaction·판매 차단을 재확인한다.
4. 별도 운영 적용 승인 후에만 migration을 수행한다. schema 준비와 기능QA 이후에도 판매flag는 계속false다. 실제PSP/재고·법률/물류가 준비되어야 판매를 별도로 허용한다.

[조회·로컬 검증 증빙](../../evidence/commerce-migration-preflight-2026-12-01/verification.md), [SQL별 세부 위험](commerce-migration-risk-review-2026-12-01.md).
