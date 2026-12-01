# Transaction 보호 제안 — 당시 검토안

> 후속 로컬 반영·최신 운영 백업 복제본 검증은 [최신 증빙](../migration-transactions-2026-12-01/verification.md)을 따른다. 아래 내용은 실제 파일 반영 전 기록이다. 운영 적용은 하지 않았다.

대상은 아직 운영에 미적용인 신규 SQL 3개뿐이다. 기존19개 적용 이력·checksum은 수정/resolve하지 않는다. 실제 prisma migration 파일은 이번 점검에서 수정하지 않았다.

각 신규 파일을 다음처럼 transaction으로 감싸는 별도 PR을 제안한다. timeout 값5초/30초는 로컬 합성 리허설 값이며 운영 승인값이 아니다.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
-- 검토한 해당 migration의 원래 SQL 전체
COMMIT;
```

동일 Prisma7.10.1 + PostgreSQL17.12에서 이 후보의 신규3개 적용·기존29테이블 행 보존·새4테이블 RLS를 확인했다. 뒤에 고의 실패를 추가한 파일은 테이블이 남지 않고 rollback됐다. 앞선3개 파일은 commit되어 있어 전체22개/배치 rollback을 보장하지 않는다.

실제 반영은 새 파일checksum·CI·복원 rehearsal을 다시 검토한 뒤 결정한다. 이 문서는 운영 실행용 SQL이나 적용 승인이 아니다. 이미 적용한 환경이 생기면 파일 변경 전에 그 이력과 별도 처리 계획을 먼저 확인한다.
