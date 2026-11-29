# ADR-009: Prisma migration baseline

- 상태: Accepted (운영 baseline 2026-10-04 완료, 후속 migration 2026-10-17까지 적용 기록)
- 날짜: 2026-08-21

## 현재 적용 상태 — 2026-11-08 문서 대조

- 10월 4일 승인된 운영 baseline 등록·후속 16개 migration 적용은 아래 실행 기록에 보존돼 있다. 10월 17일 설명·RateLimitBucket까지 총 19개 적용과 데이터 보존·구조 비교를 확인한 [후속 운영 기록](../../evidence/bilingual-production-release/2026-10-17.md)이 있다.
- 이미 이력이 있는 기존 운영 DB에 baseline을 다시 등록하거나 baseline SQL을 실행하지 않는다. 아래 최초 baseline 절차는 이력이 없는 대상에만 적용하며 향후 변경은 최신 대상·backup/restore·history/drift와 별도 승인을 다시 확인한다.
- [11월 8일 인계](../work-plans/handoff-2026-11-08.md)의 11월 3일 상품 정리 후 운영 수치는 9상품/40옵션이다. 아래 11상품/59옵션은 과거 적용 당시 수치다. 이번에는 운영 상태를 다시 조회하지 않았다.
- 이번 새 로컬 DB의 19개 migration 적용은 [로컬 검증](../../evidence/local-setup-2026-11-08/verification.md)에 있으며 운영 복구·외부 연동 검증을 대신하지 않는다. 아래 날짜별 미실행·대기 표현은 당시 기록으로 읽는다.

## Context (결정 당시)

Potata는 기능별 schema 변경을 개발 DB와 CI의 `prisma db push`로 반영해 왔다. 현재 `schema.prisma`에는 운영 데이터를 가진 DB가 존재할 수 있지만 migration 이력이 없다. 현재 schema 전체를 기존 DB에 initial migration으로 실행하면 이미 존재하는 enum·table·index와 충돌하므로 데이터 안전성을 보장할 수 없다.

## Decision

현재 `prisma/schema.prisma`를 empty PostgreSQL 기준으로 생성한 `00000000000000_baseline`을 migration 이력의 시작점으로 고정한다.

- 신규·빈 DB와 CI는 `prisma migrate deploy`로 baseline부터 적용한다.
- 기존 운영 DB에는 baseline SQL을 직접 실행하지 않는다.
- 기존 운영 DB는 backup/restore 확인과 schema drift 비교가 먼저다.
- drift가 없을 때만 별도 사용자 승인 후 baseline을 `migrate resolve --applied`로 기록한다.
- drift가 있으면 resolve/deploy를 중단하고 차이를 보존하는 migration 또는 backfill을 별도로 설계한다.
- seed는 migration과 분리하며 운영 DB에 자동 실행하지 않는다.

## Prisma 7 CLI 보완 — 2026-11-29

Prisma 7 전환은 config/adapter 변경이며 모델과 migration SQL을 바꾸지 않는다. prisma.config.ts는 환경변수를 로드하고 명시적 DIRECT_URL을 migration용으로 사용한다. 아래 현재 절차의 diff 명령은 Prisma 7 옵션으로 갱신했다. 날짜별 과거 실행 기록의 옛 CLI 표기는 당시 증거로 보존한다. [전환 검증](../../evidence/prisma7-upgrade-2026-11-29/verification.md)에서 기존 개발 DB parity와 새 빈 검증 DB의 19개 migration을 확인했으며 운영 작업은 하지 않았다.

## Existing database approval procedure

이 문서가 기존 DB baseline 정책의 SSoT다. 아래 preflight는 대상 식별과 증거 수집
단계이며, write 단계인 `migrate resolve`는 마지막 별도 승인을 받기 전까지 실행하지
않는다. 명령 출력에는 연결 문자열이나 비밀값을 기록하지 않는다.

1. **대상 DB 신원 고정**: 운영 담당자가 project ref/instance ID, database name,
   PostgreSQL host, region, 환경명, 점검 시각(UTC)을 콘솔 화면과 함께 기록한다.
   승인된 대상과 하나라도 다르거나 연결 대상을 식별할 수 없으면 즉시 중단한다.

2. **backup 증거 확보**: 점검 직전의 timestamped backup ID, 생성 시각, 보존 기간,
   상태 `Completed`를 기록한다. 별도의 격리된 DB에 해당 backup을 복원하고 접속,
   핵심 table/row count, 앱 smoke test로 복원 가능성을 확인한다. backup 또는 restore
   rehearsal 증거가 없거나 복원이 실패하면 중단한다.

3. **CI artifact 확인**: 빈 PostgreSQL에서 `migrate deploy` → `migrate status` →
   schema parity → production build가 통과한 동일 commit SHA를 기록한다. 하나라도
   실패하면 운영 baseline 절차를 시작하지 않는다.

4. **migration history 읽기 전용 점검**: 승인된 read-only 연결로
   `_prisma_migrations`의 존재와 migration name, started/finished/rolled-back 시각,
   applied step 수를 조회해 결과를 보관한다. table이 이미 있고 history가 비어 있지
   않거나, baseline 이름이 부분/실패 상태로 존재하면 중단한다. baseline SQL은 직접
   실행하지 않는다.

5. **읽기 전용 schema 비교**:

   ```bash
   npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
   ```

   exit `0`과 empty diff만 통과다. exit `2`, 명령 오류, 또는 SQL 차이가 있으면
   resolve/deploy를 중단하고 차이를 보존할 reconciliation migration을 별도 설계한다.

6. **write 승인 checkpoint**: 위 증거 묶음과 정확한 대상 DB를 사용자에게 제시하고
   baseline 이력 등록에 대한 별도 명시적 승인을 받는다. 승인이 없으면 여기서 종료한다.

7. **승인 후 baseline 이력 등록**(운영 DB의 `_prisma_migrations`를 변경함):

   ```bash
   npx prisma migrate resolve --applied 00000000000000_baseline
   npm run db:migrate:status
   ```

8. 이후 migration은 staging의 backup 복원본에서 먼저 `migrate deploy`하고
   데이터·앱 smoke를 검증한 뒤 운영 승인을 받는다.

## Safety constraints

- 운영 DB에서 `prisma db push`, `migrate reset`, baseline SQL 직접 실행 금지.
- CI의 migration/schema parity와 운영 drift 검증 없이 `migrate resolve` 금지.
- 대상 불일치, backup/restore 증거 누락, non-empty migration history, partial baseline,
  drift exit `2`, SQL 차이 중 하나라도 있으면 즉시 중단.
- `DIRECT_URL`은 migration용 direct connection이며 비밀값을 commit하지 않는다.
- schema/migration 변경과 운영 apply는 Ask First 경계다.

## Verification

- baseline SQL은 Prisma `migrate diff --from-empty --to-schema-datamodel ... --script` 생성 결과다.
- baseline에는 `DROP`, `DELETE`, `TRUNCATE`가 없다.
- CI의 빈 PostgreSQL은 `npm run db:migrate:deploy` 후 `prisma migrate diff --exit-code`로 migration artifact와 현재 schema의 parity를 검증한다.

## 2026-10-03 준비 상태와 실행 경계

- 로컬 앱의 `DATABASE_URL`과 `DIRECT_URL`은 개발 PostgreSQL `127.0.0.1:5432/potata_dev`를 가리킨다. 로컬 migration 17개 적용과 production build 검증은 운영 DB 검증을 대신하지 않는다.
- 원격 `SUPABASE_URL`은 현재 이미지 Storage 연결이다. 이 값만으로 운영 PostgreSQL의 대상이나 연결 상태를 확정하지 않는다.
- 현재 로컬 설정에서 운영 DB 연결은 확인되지 않았다. 운영 대상의 project ref/instance ID, DB 이름, host, region, 환경명을 먼저 소유자가 식별해야 한다. 비밀번호·전체 연결 문자열은 문서나 채팅에 기록하지 않는다.
- 운영 backup 생성, 격리 복원, drift 조회, migration 이력 등록, 운영 deploy는 아직 수행하지 않았다. 이번 단계는 절차 준비이며 실제 운영 write 승인으로 해석하지 않는다.

### 대상 식별 후 분기

1. **빈 DB**: 비어 있다는 증거를 확인하고 별도 승인 후 migration 전체를 적용한다. baseline resolve로 이미 적용됐다고 표시하지 않는다.
2. **데이터가 있으나 migration 이력이 없는 DB**: 위 기존 DB 절차를 사용한다. baseline 이력 등록 전에는 최신 schema와 같다는 사실만이 아니라 baseline으로 설명되는 schema인지 확인해야 한다. 더 최신 구조가 이미 존재하면 개별 migration의 적용 여부를 조사해 별도 reconciliation 계획을 세운다.
3. **유효한 migration 이력이 있는 DB**: 위 절차의 non-empty history 중단은 baseline 등록 절차에 대한 것이다. baseline을 재등록하지 않고 이력과 적용된 migration 파일을 대조한 후, 복원본에서 미적용 migration을 검증하는 별도 배포 절차로 전환한다.
4. **실패·부분 적용·설명되지 않는 drift**: resolve/deploy를 중단하고 복구 계획을 먼저 승인받는다.

### 다음 검증에 남길 증거

- 정확한 대상 식별 정보, 점검 UTC 시각, 검증할 commit SHA
- backup ID·완료 상태·보존 기간과 격리 복원 대상
- 복원본 핵심 테이블 count 및 로그인·상품 조회·관리자 권한 smoke 결과
- migration history·schema diff·복원본 migration 실행 결과
- 승인 대상, 예상 변경, 실패 시 복원 절차와 담당자

운영 데이터를 로컬 개발 DB에 덮어쓰거나 seed를 자동 실행하지 않는다. 복원 검증용 DB는 기존 개발·운영 DB와 분리하며, 개인정보 접근과 보존 범위를 먼저 제한한다.

### 기존 Supabase 프로젝트 실사 — 2026-10-03

- 사용자 승인으로 dashboard SQL Editor에서 SELECT만 실행했다. 대상은 `potata`, project ref `ptosrqkdatrygksyuvpm`, main branch, Mumbai(ap-south-1), DB `postgres`다. 배포용 최종 지정은 아직 별도 확정 전이다.
- `public` BASE TABLE은 14개이며 `_prisma_migrations`는 없다. User 3행, Product 11행, Order 0행이다. Table Editor의 초기 빈 화면은 빈 DB의 증거가 아니었다.
- 기존 테이블: Answer, CartItem, Follow, OOTDLike, OOTDPost, OOTDPostProduct, Order, Product, Question, RecentTryOn, Review, User, VerificationCode, WishlistItem.
- 최신 로컬 schema의 Notification/OOTDComment, UserSettings, 법률 동의, 쿠폰·포인트, ProductVariant/InventoryAdjustment 등의 테이블이 원격에는 없다. 기존 Product 컬럼에도 최신 판매 제어/Size Guide 구조가 없어 최신 schema와 동등하지 않다. 이 확인은 목록·컬럼 수준이며 enum/index/FK/CHECK/RLS까지 포함하는 완전한 drift 검증은 아니다.
- Scheduled backups 화면에서 최신 PHYSICAL 항목 `2026-10-03 00:43:41 UTC`와 9월 26일까지의 일별 항목을 확인했다. 새 수동 백업이나 파일 다운로드는 하지 않았고, 복원 가능성은 미검증이다. Storage 객체 자체는 DB 백업에 포함되지 않는다는 화면 안내를 확인했다.
- 기존 DB를 덮어쓰는 Restore와 migration/resolve는 실행하지 않았다. 연결 credential도 수집·노출하지 않았다.
- 다음 단계: 기존 DB와 분리된 복원 대상·비용을 확정하고 복원 rehearsal을 수행한 뒤, 승인된 전용 연결로 전체 구조를 baseline 및 적용 migration 파일과 비교한다. 차이를 설명할 reconciliation 계획을 확정하기 전 baseline resolve/deploy 금지. Supabase auth/storage 관리 schema와 기존 이미지 객체는 보존한다.

### 로컬 백업·복원 rehearsal 결과 — 2026-10-03

- 유료 새 프로젝트 복원은 취소했다. Session pooler를 통해 승인된 프로젝트에 접속했으며 원격 PostgreSQL은 17.6이다.
- 공식 `postgres:17`의 pg_dump로 **public 앱 schema만** custom-format 백업했다. 파일은 Git 제외 경로 `state/db-backups/potata-public-20261003.dump`, 41,430 bytes, SHA256 `41EFF125D2AD7D1095FA93E0E667D58C5AE11B350DB627DE101A062535D46838`다. 개인정보가 포함될 수 있으므로 commit/공유하지 않는다.
- 별도 컨테이너 `potata-restore-check-20261003`, DB `potata_restore`에 복원했다. `--network none`, 호스트 포트 미노출이며 기존 `potata_dev`와 분리되어 있다.
- 최초 복원은 새 DB의 기본 public schema와 CREATE SCHEMA 충돌로 중단됐다. 검증 대상 public 테이블 0개를 확인한 뒤 빈 기본 schema만 제거하고 `pg_restore --exit-on-error`를 다시 실행해 성공했다.
- 복원 결과: public 테이블 14개, User 3행, Product 11행, Order 0행으로 원격 확인 수치와 일치한다. 원격 schema/data write는 하지 않았다.
- 이 파일은 전체 Supabase 재해복구 백업이 아니다. auth/storage schema, Storage 이미지 파일, 플랫폼 설정과 role/ACL은 포함하지 않는다. 최신 migration 시험·FK/index/enum/RLS 전체 parity·앱 smoke는 아직 미수행이다.
- 다음은 복원본과 baseline의 완전한 구조 비교, 차이 reconciliation, 복원본에서만 후속 migration 시험이다. 기존 원격 DB의 baseline SQL 재실행이나 즉시 최신 deploy는 금지한다.

### 로컬 업데이트 rehearsal — 2026-10-04

- 최초 복원본과 별도 baseline DB의 컬럼/FK/PK/unique/CHECK/index/enum 정의 180개가 일치했다. 기존 14개 테이블의 RLS enabled는 baseline보다 강화된 차이이며 해제하지 않았다. policy·사용자 trigger는 0개다.
- 동일 backup의 추가 로컬 복사본에서 실제 Prisma `migrate resolve --applied 00000000000000_baseline` 후 후속 migration 16개를 적용했다. baseline SQL을 데이터가 있는 DB에 재실행하지 않았다. status 17개 up-to-date, 현재 schema diff exit 0.
- 별도 빈 DB의 17개 migration 전체 결과와 복사본의 컬럼/제약/index/enum/RLS/policy 정의 492개는 차이 0이다. CHECK/RLS는 Prisma diff 외에 PostgreSQL catalog로 검사했다.
- 기존 14개 테이블의 원래 컬럼 hash·행 수가 모두 유지됐다(User 3, Product 11, Order 0). 새 옵션 59개는 stock 0이며 법률 문서·동의를 생성하지 않았다. 관리자 실재고 입력은 별도 필요하다.
- 실제 Prisma client의 사용자·상품/옵션·설정·문의·쿠폰·알림 읽기 성공. 복사본으로 브라우저 로그인/write와 원격 Supabase role/ACL/Data API 권한까지 검증한 것은 아니다.
- 세부 증거: `evidence/supabase-rehearsal/2026-10-04.md`. 원격 apply는 하지 않았으며 운영 write 전 최신 백업·원격 drift 재확인·정확한 대상 승인이 필요하다.

### 승인된 기존 Supabase 실제 적용 — 2026-10-04

- 사용자 승인 후 정확한 기존 project ref `ptosrqkdatrygksyuvpm`/DB `postgres`를 재확인하고 최신 public backup을 별도 로컬 DB에 다시 복원했다. 기존 baseline/RLS/policy/trigger 정의 194개가 이전 승인 복원본과 동일했다.
- baseline 이력 등록과 후속 migration 16개를 원격에서 성공했다. status 17개 최신, Prisma diff exit 0. 빈 최신 DB와 컬럼/제약/index/enum/RLS/policy 정의 492개 차이 0.
- 최신 backup 대비 기존 14개 테이블 원래 컬럼 hash/행 수 모두 보존(User 3/Product 11). 옵션 59개 stock 0, 법률문서·동의 0. seed와 재고 날조 없음.
- public RLS 미적용 테이블 0. anon/authenticated로 User/Product 읽기 0행, 서버 Prisma 읽기 정상. role/ACL 접근 확대 없음.
- 개발 연결 파일 변경·배포·브라우저 인증/관리자 write·auth/storage 전체 플랫폼 검증은 수행하지 않았다. 세부 범위와 한계는 `evidence/supabase-rehearsal/remote-apply-2026-10-04.md` 참조.
