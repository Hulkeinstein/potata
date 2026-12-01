# 판매 기반 migration 위험 검토 — 2026-12-01

> 후속 업데이트: 이 문서의 SQL checksum/BEGIN 부재 분석은 보호 전 원본 기준이다. 이후 운영 미적용 신규3개에 transaction 및 timeout 보호를 추가하고 최신 백업 복제본 리허설을 완료했다. [최신 변경·검증·새 checksum](../../evidence/migration-transactions-2026-12-01/verification.md). 운영 적용 승인은 아니다.

## 결론과 검토 범위

**운영 적용 승인 전 검토 초안이다. 이 문서만으로 운영 실행을 승인하지 않는다.** main `3cb5aa4`(PR #77)의 신규 SQL 3개와 기존 19개 migration, 로컬 검증 증빙을 읽었다. 이번 검토에서는 네트워크·DB 연결·SQL 실행·환경값 변경을 하지 않았다. 운영 대상·현재 history/drift·backup/복원 가능성·현재 PostgreSQL 버전은 별도 읽기 전용 실사 결과와 합쳐 판단해야 한다.

변경은 주로 추가형이지만 **무잠금·무중단·세 파일 전체 원자성·자동 롤백을 보장하지 않는다.** 특히 `Order`의 기존 멱등성 unique index 삭제/대체와 신규 테이블의 FK/RLS, 실패 시 migration history 처리가 실행 전 확인 대상이다. 기존 운영 history는 문서상 19개이며 재조회로 확정해야 한다. baseline을 다시 등록하거나 실행하는 작업이 아니다.

## 검토 artifact와 순서

| 순서 | 파일 | SHA-256 |
| --- | --- | --- |
| 20 | `20261201120000_order_reservations/migration.sql` | `d0bd871321c0e4139bd99de3616816f2672dbc62fe74b6cd0787c9a7e89a2487` |
| 21 | `20261201130000_payment_ledger/migration.sql` | `a7777632c90e6380e48c5acfb6172a4205b4389e962a5a93f9d659645552686b` |
| 22 | `20261201140000_payment_reviews/migration.sql` | `4490757b68a84b4ced1f7f127bc61722e1ab8abb0df4cf9a31bffaa951b34ae0` |

파일 위치는 모두 `prisma/migrations/` 아래다. 세 파일 모두 명시적 `BEGIN`/`COMMIT`이 없다. 파일 checksum은 현재 로컬 artifact에서 계산했으며 원격 history와 아직 대조하지 않았다. PR 병합 후 이 파일을 수정하거나 BEGIN을 덧붙이면 checksum이 바뀌므로 조용히 수정해서 적용하지 않는다.

## 변경 영향

| migration | 실제 변경 | 기존 데이터 의미 / 유의점 |
| --- | --- | --- |
| 주문 예약 | 새 enum `OrderReservationStatus`, Order 컬럼7개, old global key index를 user+key unique로 대체, 예약 테이블·FK·index·RLS | 기존 Order의 주소/hash/기한은 null, 통화AED·예약NONE 기본값. 기존 금액·상태·items·옵션 stock을 UPDATE하지 않는다. NONE은 과거 차감을 추정 반환하지 않는 정책이다 |
| 결제 원장 | enum3개, PaymentAttempt/PaymentEvent·금액CHECK·unique/index·FK·RLS | 기존 주문에 결제 시도나 이벤트를 만들지 않는다. 주문당 시도1개, provider+외부결제ID·provider+eventID 유일성. 외부ID null은 PostgreSQL 기본 unique 의미상 여러 행에 허용된다 |
| 관리자 대조 | `PaymentReviewStatus`, PaymentAttempt의 reviewStatus/reviewRevision, PaymentReviewRecord·CHECK·unique/index·FK·RLS | 기존 금융 상태를 해결/확정하지 않는다. 초기 검토OPEN/revision0. audit FK는 시도 및 기록한 User의 삭제를 막는다 |

총 신규 테이블은 4개, 신규 enum은 5개다. 기존 `OrderStatus` 값은 변경하지 않는다. `DELETE`/`TRUNCATE`/테이블 DROP·상품/재고 seed는 없지만 `DROP INDEX` 한 건은 존재한다. '파괴적 SQL이 전혀 없다'고 표현하지 않는다.

### 기존 주문과 호환성

- 과거 `currency`가 정말 AED였는지 데이터 원천/기존 코드와 확인한다. default 추가는 통화 환산이 아니며 과거 금액을 고치지 않는다. 과거 배송비도 재계산하지 않는다.
- 과거 `requestHash=null`인 주문은 새 payload-bound replay에 자동 편입하지 않는다. 같은 key의 과거 주문을 새 요청으로 덮어쓰지 않고 충돌로 처리하는 현재 서비스 계약을 QA한다.
- global unique에서 user+key unique로 좁히므로 서로 다른 사용자의 동일 key를 허용하게 된다. 기존 global index가 유효했다면 새 composite uniqueness를 충족하지만, 현재 index가 없거나 다른 제약으로 대체된 drift가 있으면 이 논리를 적용할 수 없다.
- `OrderReservation`은 Order 삭제 시 CASCADE지만 상품 옵션 FK는 RESTRICT다. 예약을 SQL로 삭제하면 재고 반환이 자동 실행되는 것이 아니다. 주문 정리는 취소/해제 서비스로 하고 단순 DELETE를 업무 절차로 쓰지 않는다.
- PaymentAttempt→Order, PaymentEvent→Attempt, PaymentReviewRecord→Attempt/User는 RESTRICT다. 결제·대조 원장이 생긴 뒤 기존 계정/주문 삭제 흐름과 개인정보 보관/가명처리 정책에 영향이 있다. migration 성공이 그 운영 정책 완료를 뜻하지 않는다.

## 잠금·용량·중단 위험

1. `ALTER TABLE "Order" ADD COLUMN ...`은 기존 테이블 DDL 잠금이 필요하다. 상수 기본값은 실제 버전/테이블 상태에 따라 빠르게 적용될 수 있어도 잠금 획득이 없어지지 않는다. 오래 열린 transaction이나 읽기 요청 때문에 DDL이 대기하고 이후 요청이 줄지어 대기할 수 있다. Order의 행 수·용량·활성/장기 transaction·현재 락을 확인하고 복원본에서 시간을 측정한다.
2. `DROP INDEX "Order_idempotencyKey_key"`와 보통의 `CREATE UNIQUE INDEX`/`CREATE INDEX`는 CONCURRENTLY가 아니다. index 생성 중 쓰기 차단·I/O와 디스크 사용을 고려한다. 이 배포에서 앱의 주문 gate는 닫혀 있어야 하지만 관리자 SQL/다른 연결까지 자동 중단되는 것은 아니다. 작업 창과 timeout/중단 담당자를 정한다.
3. FK 추가는 새 테이블만 보는 것이 아니라 기존 `Order`, `ProductVariant`, `User` 등의 참조 테이블 잠금에도 영향을 준다. 새 테이블이 비어 있다고 기존 앱에 영향이 0이라고 단정하지 않는다.
4. `PaymentAttempt`의 3번째 migration ALTER/기본값/CHECK도 필요하다. 정상 순서라면 직전에 만든 빈 테이블이지만, 사전 수동 생성이나 부분 적용이 있으면 그 가정은 깨진다.
5. 새 금액·수량·revision CHECK, FK·unique는 현재 서비스 계약을 보강한다. Prisma schema parity만으로 CHECK/RLS/role·grant/trigger 전체가 검증되는 것은 아니므로 PostgreSQL catalog 대조가 필요하다.
6. index 공간·작업 메모리·WAL·복제 지연/연결 수·스토리지 여유는 현재 실사 수치가 없다. 적은 상품 수가 Order 규모나 DDL 시간의 증거가 되지는 않는다. 행 수가 적어도 lock 대기로 실패할 수 있다.

## 원자성·부분 실패·RLS 경계

- SQL 파일에는 transaction 경계가 없다. Prisma 7.10.1 엔진이 이 환경에서 각 파일을 어떤 DB 요청/transaction 단위로 보내고 history를 언제 남기는지는 이 코드 검토로 확인되지 않았다. **세 migration이 통째로 자동 롤백된다고 가정하지 않는다.** 각 파일 또는 일부가 반영된 뒤 후속 파일이 실패하는 경우를 복원본에서 검증한다.
- 특히 기존 key index 삭제 뒤 새 unique 생성 실패가 발생할 때 실제 엔진의 원자성에 따라 중간 상태가 남는지, `_prisma_migrations`에 failed row가 남는지 확인해야 한다. 타이틀이나 성공한 이전 CI만으로 실패 경로를 보장하지 않는다.
- 모든 신규 테이블의 RLS는 파일 후반에 켜진다. DDL이 여러 번 commit되는 실행 방식이면 생성과 RLS 사이 노출 구간이 생길 수 있다. 복원본의 동일 엔진 실행에서 catalog/권한을 확인하고, 필요하면 리뷰된 transaction 전략 또는 사전 접근 제한을 별도 변경으로 설계한다. 현재 SQL이 이미 단일 transaction이라고 단정하거나 승인 없이 artifact/운영 grants를 고치지 않는다.
- transaction 사용 여부와 별개로 Prisma history write·파일 간 commit 경계는 따로 검증한다. 실패 후 `migrate resolve --applied`로 성공 처리하거나 원문 SQL을 임의로 재실행하지 않는다. 에러·반영된 object/history·checksum을 보존하고 다음 행동을 검토한다.

### 권장 복원본 리허설 — 아직 실행하지 않음

현재 운영 backup의 **별도 격리 복원본**에서만 다음을 시험한다. 기존 개발 DB나 운영 DB에 실험하지 않는다.

1. baseline19까지의 history/checksum과 schema/data/catalog 지문을 캡처한다. 현재 본문 3개 checksum도 고정한다.
2. SQL 문법·transaction 가능성 시험은 복원본 세션에서 `BEGIN;` → 변경 없는 원문 SQL 순서 → catalog/data 검증 → `ROLLBACK;`으로 수행할 수 있다. 이 시험은 DDL 자체가 transaction 안에서 동작하는지 보는 것이며, 운영에서 실행하거나 Prisma history가 적용됐다고 표시하지 않는다. ROLLBACK 뒤 원래 object·데이터가 돌아왔는지도 확인한다. transaction 중 잠금이 오래 유지되므로 리허설 시간 제한을 둔다.
3. 다른 깨끗한 복원 복사본에 **현재 commit 그대로 `prisma migrate deploy`**를 실행한다. history22 finished 상태·동일 checksum, schema parity와 catalog RLS/CHECK/FK/index·핵심 데이터 지문을 확인한다. 이 시험이 실제 배포 엔진/이력 경로 검증이다.
4. 실패 원자성 시험은 추가 disposable 복사본에서만 중간 실패/짧은 lock timeout을 주입해 object·old/new index·RLS/history가 어떻게 남는지 관찰한다. 실패한 복사본을 운영으로 승격하지 않고, 운영에 실패를 유도하지 않는다.
5. 운영과 같은 PostgreSQL major와 role/권한·연결 경로·장기 transaction 조건에서 DDL 시간/lock과 최소 앱 읽기·권한·주문 gate 닫힘을 확인한다. 일단 빈 DB에서 성공한 것만으로 대체하지 않는다.

운영 SQL을 GUI에서 수동 실행하는 방식은 Prisma 이력을 자동 관리하지 않는다. 운영에서 수동 적용 후 임의 resolve로 맞추는 계획은 현재 승인 대상에 포함하지 않는다. direct migration connection은 `prisma.config.ts`의 `DIRECT_URL`을 사용하며 pooler 세션 옵션·SSL·대상은 별도 확인한다. 연결 문자열/비밀번호는 보고서에 남기지 않는다.

## 실행 전 읽기 전용 checkpoint

- project ref·branch·DB·region·배포 환경을 식별하고 최신 main SHA를 고정한다. DB 버전 `server_version`과 role을 직접 확인한다.
- history가 기존19개와 정확히 일치하며 각 성공/rollback 상태와 checksum이 설명돼야 한다. baseline 재등록 금지. 실패/부분 적용·22개 선적용 또는 새 object 수동 생성이 있으면 그대로 deploy하지 않는다.
- old `Order_idempotencyKey_key`가 예상 정의의 유효 unique index인지, constraint-backed 대체물이 아닌지 확인한다. 새 enum/table/column/index 이름이 아직 없는지 점검한다. 기존 User/Order/ProductVariant PK와 FK 대상·userId nullability를 확인한다.
- 기존19개 artifact로 설명되는 운영 구조와 비교한다. **최신22개 schema와 단순 diff가 다르다고 모두 drift로 해석하지 않는다.** 예상된3개 미적용 차이를 기존19개 적용 결과와의 drift에서 분리한다. 아직 없는 새 object를 사용한 SQL 조회로 선행 상태를 오판하지 않는다.
- 기존 Order/상품옵션/User 등의 행 수·가격/stock·주문상태·키 중복·null·원래 컬럼 지문, RLS/policy/role·grants/trigger를 필요한 최소 범위로 보관한다. 고객 주소/이메일·백업 파일은 Git/채팅에 싣지 않는다.
- timestamped 최신 backup의 완료 ID·보존/복원 경로·운영과 분리된 복원 목적지, 복원 실측 결과·담당자·예상 중단/RPO/RTO를 확보한다. 10월 dump/복원은 현재 backup이 아니다. DB backup이 Storage 파일/전체 Supabase auth·설정까지 포함한다고 확대하지 않는다.
- 코드 `COMMERCE_SCHEMA_READY`는 아직 false/미설정, `COMMERCE_ORDERS_ENABLED`도 false/미설정임을 값 노출 없이 확인한다. 새 기능을 먼저 열지 않는다. 거래가 이미 열려 있으면 이번 무거래 전제를 중단하고 별도 전환 계획을 세운다.

## 검증 증거와 한계

- [묶음 릴리스 검증](../../evidence/commerce-foundation-release-2026-12-01/verification.md): 로컬184 files/1210 tests, Webpack build, readiness 호환 모드와 기존42개 통합 증빙을 기록한다.
- [관리자 검토 검증](../../evidence/payment-review-2026-12-01/verification.md): 별도 빈 PostgreSQL18.7에서 전체 migration·schema parity·금융/재고 경합42개를 검증했다. 운영 데이터 backup 복원본은 아니다.
- `.github/workflows/ci.yml`은 Node22/Linux/PostgreSQL16을 사용한다. PR #77의 실제 원격 실행 성공/로그·artifact SHA는 부모 실사에서 붙인다. 이 로컬 문서 자체는 원격 CI를 조회하지 않았다.
- 운영 PostgreSQL은 [ADR-009](../adr/adr-009-prisma-migration-baseline.md)의 **2026-10-03 관찰17.6**이 마지막 버전 근거다. 현재 버전은 미확인이다. PostgreSQL16 CI/18.7 로컬 성공은 운영17에서 최신 backup 복원·lock/실패 리허설을 한 결과가 아니다.
- 현재 운영 복원본 DDL/시간·장기 락·실패 원자성·최신 backup·role/grant·전체 drift는 이번 작업에서 확인하지 않았다. 따라서 이 보고서는 **조건부 위험 검토이며 운영 apply 준비 완료 판정이 아니다.**

## 승인 후 전환·복구 원칙

새 승인에서 정확한 DB/commit/checksum·backup/복원 증빙·실행 경계·작업 창과 담당자를 먼저 고정한다. schema 적용 뒤22개 history/메타데이터·원래 데이터 보존을 확인하고 그 다음 readiness를 켜 새 조회·대조/cleanup을 QA한다. 판매 주문 gate는 계속 닫는다. PSP·실재고·법무·물류 조건은 별도다.

실패 시 실행을 중단하고 당시 history/object/lock/error를 보존한다. 세 SQL은 IF NOT EXISTS/idempotent 재실행 스크립트가 아니므로 자동 재시도나 강제 성공 처리하지 않는다. 업무 데이터가 생기지 않은 상태에서도 enum/table/column을 자동 down/drop하지 않고 운영 복구 계획으로 처리한다.

정상 schema 적용 후 앱 문제는 우선 판매 차단과 이전 호환 코드/feature 설정으로 완화한다. 일부 또는 전체3개가 성공한 상태의 앱 rollback도 새 unique 의미와 생성된 원장/예약을 검토해야 한다. ACTIVE 예약·결제·감사 이력이 있으면 테이블 삭제·재고 일괄 가산으로 되돌리지 않는다. `COMMERCE_SCHEMA_READY=false`는 데이터/스키마 rollback이 아니며, 거래 시작 후 cleanup까지 막을 수 있어 일상 중단 스위치로 쓰지 않는다. 판매 중단은 `COMMERCE_ORDERS_ENABLED=false`를 사용한다.


## 후속 실제 사전 점검 결과

위는 로컬 SQL 위험 검토 이력이다. 후속 [운영 사전 점검](commerce-migration-preflight-2026-12-01.md)에서 운영19개/PG17.6·public구조일치를 확인했다. 현재 Free 플랜에는 사용자 scheduled backup/PITR 경로가 없고, 동일 Prisma/PG17 합성실패 주입에서 파일 부분 적용이 확인됐다. 적용 판단은 NO-GO이며 transaction 보호 후보의 로컬 검증만 수행했다. 실제 운영/저장소 migration과 이력은 변경하지 않았다.
