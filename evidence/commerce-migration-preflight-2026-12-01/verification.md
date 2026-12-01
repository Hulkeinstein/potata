# 운영 migration 사전 점검 증빙 — 2026-12-01

main3cb5aa4167cd44f609b5260e0ca484ccc04d5a6f 기준. 운영 DB에는 metadata·집계 SELECT만 실행했다. migration/resolve/reset/DDL/DML/restore/seed 및 운영 환경변수 변경은 수행하지 않았다.

## 운영 조회

- Supabase potata ptosrqkdatrygksyuvpm main Production / postgres17.6 / Free/Nano/Mumbai.
- authenticated UI의 Scheduled backups: Free Plan does not include project backups. PITR Pro add-on 미활성. 최신 사용자 복원지점 미확인. platform-observations.json.
- SQL은 production-preconditions.sql와 catalog-fingerprint.sql. BEGIN READ ONLY/on 확인, statement_timeout10s, ROLLBACK. 원문으로 고객 행/주소/이메일/비밀값을 조회하지 않았다.
- 19 applied/0unfinished/0rolledBack, Order0·중복key0, oldunique valid·비constraint, new4tables없음. production-catalog.json.
- 적용19개 SHA256 개별조회:17개byte동일,2개CRLF변환 시운영checksum일치. normalizedLineEndingsMatch=true. migration-history-comparison.json.
- public 구조502정의+0policy/trigger/함수 카테고리8개 fingerprint를 PG18.7 및17.12 기준과 비교해 모두일치. catalog-comparison.json, synthetic-restore.json. owner/ACL/default privilege/확장·auth/storage·전체데이터 drift 검사는 별도다.
- 최초 fingerprint 쿼리의 char연결형 오류와 editor부분교체 오류는 수정 후 최종조회성공했다. 실패한 조회도 SELECT/read-only였으며 운영 schema/data 변경은 없었다.
- SQL Editor의 query draft metadata는 앱 DB 변경과 구분한다. 운영 _prisma_migrations 이력은 갱신하지 않았다.

## 합성 백업·복원·적용 리허설

기존 개발DB/운영과 분리한 임시 loopback PostgreSQL17.12(port55440), Prisma7.10.1. 기존19개 재구성·운영과같은 CRLF checksum 이력에 합성계정/상품/옵션/주문 각1개만 사용했다. 최신 운영 데이터 복원본이 아니다.

pg_dump17.12 custom public dump96,755bytes, SHA256는 synthetic-restore.json에 보존. binary는 /private/tmp에만 있고 Git에 넣지 않았다. pg_restore17.12 --single-transaction --exit-on-error --no-owner --no-acl, 기본public 생성TOC1건만 제외했다. auth/storage/객체파일/role/ACL/플랫폼 설정은 포함하지 않았다.

- public 앱29개 테이블 hash복원일치, PG17 public구조지문 운영일치, source19개history digest운영일치(ecf419e6c3998087ed2b3882f9529c74).
- 현재 신규3개를 합성복원본에 deploy성공, 기존29테이블 원컬럼hash보존, legacyOrder PENDING/total130/AED/NONE·hash/주소null, metadata22 applied/0unfinished, new4tablesRLS=true.
- Prisma migrate diff exit0/No difference detected. upgrade17.log, schema-parity17.log, synthetic-upgrade.json.

## 실패 경계 확인

별도 합성 복원본에만 `CREATE TABLE; INSERT; SELECT1/0; ENABLE RLS` 고의 실패파일을 붙였다. 운영/저장소 migration에는 추가하지 않았다.

- 원본 방식(noBEGIN): Prisma P3018/PG22012로 실패. 실패테이블과1행이 남았고RLS=false. 이전3개는commit, failedhistory1개. **파일·배치 자동rollback 없음**. failure-boundary.json, failure-unwrapped17.log.
- transaction 보호 후보(BEGIN/COMMIT): 동일고의실패 테이블없음(rollback). 앞선3개는commit이고 기존29테이블hash보존·신규4테이블RLS=true. atomic-candidate.json, failure-wrapped17.log.
- 후보timeout5s/30s는 로컬리허설 예시이며 운영승인값이 아니다. 실제 prisma SQL 3개는 이번에 수정하지 않았다. transaction-wrapper-proposal.md.

## 판매 차단·판정

Vercel Project/Shared의 COMMERCE 검색 모두0건. 값은 reveal하지 않았으며 설정도 바꾸지 않았다. main의 정확한true opt-in/defaultfalse로 판매/schema기능은 닫힘 유지. 실제 운영 주문 POST를 보내지는 않았다.

판정 NO-GO: 최신 운영백업 복원검증과 신규SQL transaction/실패복구 보호 보완이 필요하다. 구조가 맞는 것과 운영 적용 승인은 다르다. 자세한 적용범위·잠금·복구/중단 조건은 [점검 보고서](../../docs/work-plans/commerce-migration-preflight-2026-12-01.md)를 따른다.

로컬 점검자료만 작성했으며 commit/push/PR/운영 배포는 하지 않았다. 임시 PostgreSQL 프로세스는 점검 후 정상 종료하며 기존 DB/덤프/증거는 삭제하지 않는다.

후속 업데이트: [최신 운영 public 백업 복원](../production-backup-restore-2026-12-01/verification.md)과 [신규3개 실제 transaction 보호·복제본 리허설](../migration-transactions-2026-12-01/verification.md)을 로컬 완료했다. 위 NO-GO의 두 로컬 검증 조건은 해소했으나 PR/CI·운영 계획 및 별도 승인 전 운영 미적용·판매 차단은 유지한다.
