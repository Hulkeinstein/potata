# 신규 migration transaction 보호 및 최신 운영 백업 복제본 리허설

검증일: 2026-12-01 (Asia/Dubai). **로컬 검증 완료, 운영 적용·판매 활성화는 하지 않았다.**

## 코드 변경

운영 미적용인 `20261201120000_order_reservations`, `20261201130000_payment_ledger`, `20261201140000_payment_reviews`의 기존 SQL 본문을 보존하고 파일마다 다음 경계를 추가했다.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
-- 해당 파일의 기존 SQL 전체
COMMIT;
```

DDL·enum·index 교체·FK·RLS를 같은 transaction에 묶는다. lock5초/statement30초는 이 변경의 기본 안전 제한이며 운영 데이터 크기·부하에 충분한 값이라는 보장은 아니다. 운영 실행 전 잠금/부하 검토 및 별도 승인이 필요하다. SET LOCAL은 다른 연결의 설정이나 플랫폼 환경을 변경하지 않는다. 기존 적용19개 파일·운영 이력/checksum은 수정하지 않았다. 신규3개 checksum은 바뀌었으며 이미 적용한 개발 환경에서는 history를 확인하고 재생성 또는 별도 처리해야 한다. 운영 이력에 checksum을 덮어쓰지 않는다.

## 최신 백업 복제본 검증

원본은 [최신 운영 public 백업](../production-backup-restore-2026-12-01/verification.md)의 `2026-12-01T17:54:34.520211+00:00` snapshot이다. 원본 복원 DB `potata_backup_restore_20261201`은 template로만 사용하고 각 시나리오마다 별도 복제 DB를 생성했다. 모든 연결은 loopback55441/PostgreSQL17.12이며 운영 접속은 없었다. 도구는 실제 Prisma7.10.1 migrate deploy를 사용했다. 복제 데이터·접속 설정·원문 백업은 Git 제외 state에만 있다.

| 시나리오 | 결과 |
| --- | --- |
| 실제3파일 정상 deploy | 22개 applied/unfinished0, 신규4테이블 RLS=true, 신규3 checksum이 실제파일과 일치 |
| 각 파일 COMMIT 직전 `SELECT 1/0` 삽입 | 3/3 rollback, SQLSTATE22012 직접 대조, 해당 파일 전후 catalog8종·모든 앱 행 해시 동일 |
| 각 파일에 필요한 Order/PaymentAttempt 잠금 선점 | 3/3 약5초 후 실패, SQLSTATE55P03 직접 대조, DDL·enum·index·RLS 모두 파일 시작 상태로 rollback |
| 실패 후 이전 파일 보존 | 완료 이력은 각19/20/21개로 유지되고 실패한 파일의 unfinished 이력1개가 남음 |
| 실패 후 blind redeploy | 3/3 실패 이력 때문에 차단됨. resolve/이력 삭제·덮어쓰기 하지 않음 |
| 성공 DB 원래29개 앱 테이블 데이터 | 기존 컬럼 projection의 행 수·내용 해시 모두 보존 |
| 원본 백업 복원 DB | 원래30개 테이블 행 해시·catalog 모두 불변 |
| Prisma status / schema diff | up to date / diff exit0 |

Prisma는 명시적 transaction 안의 오류 후 history를 기록하려다 `current transaction is aborted`를 출력했고 이 환경에서는 P3018/원래 오류 코드를 표면에 노출하지 않았다. 실제 unfinished history의 logs도 null이었다. 동일 복제본에서 별도 직접 연결로 같은 SQL을 실행해 원래 오류22012/55P03을 확인하고 rollback을 다시 검증했다. 원래 오류가 안 보인다는 이유로 migration 성공으로 판단하면 안 된다.

**파일 단위 atomicity이며 배치 전체 atomicity가 아니다.** 두 번째/세 번째 파일이 실패해도 앞서 완료한 파일은 commit돼 있다. 실패 후 서버 연결 종료로 해당 transaction이 rollback되어도 Prisma unfinished 이력은 남으므로 catalog·데이터·이력·원인을 확인한 별도 복구 절차가 필요하다. 자동 재시도/자동 resolve는 추가하지 않았다.

[실제 리허설 집계](rehearsal.json), [상태·parity·재시도 차단](final-checks.json).

## 테스트·빌드

전체 비DB 테스트1210개 PASS(guarded DB71개 skip), route typegen·TypeScript PASS, Webpack production build58/58 PASS. 빌드는 DB 연결이 불가능한 명시적 dummy localhost 주소로 실행했다. 추가 합성 PG17.12의 새 빈 DB에서 실제22개 migration 적용 후 주문·결제·관리자 대조·배송비 통합42개(4파일)가 통과했다. schema parity·신규 checksum·RLS·fixture 정리도 확인했다. 이는 실제 운영 데이터 복제본 성공/실패 리허설과 별도의 앱 동작 검사다. 최종 lint는 오류0/기존경고3개다. [검증 집계](quality.json), [합성 DB 통합](synthetic-integration.json).

기본 Turbopack 빌드는 PostCSS worker의 포트 바인딩 EPERM으로 실패했고 권한 제한 밖 재시도에서도 동일했다. 코드 오류로 단정하지 않지만 기본 빌드 통과로 표기하지 않는다. Webpack 프로덕션 빌드 통과와 구분하며 원격 CI는 아직 실행하지 않았다.

백업 복제본55441과 합성 테스트55439 서버는 검증 후 정상 종료했고 데이터 디렉터리는 비공개로 보존했다. [종료 확인](shutdown-checks.json).

## 운영 경계

COMMERCE_SCHEMA_READY/COMMERCE_ORDERS_ENABLED 및 운영 환경값을 변경하지 않았다. 판매 차단은 유지한다. 운영 migration·restore·상품/재고/주문 데이터 변경도 없다. 이번 결과는 public 앱 데이터 복제본의 성공·실패 리허설이며 Supabase auth/storage/role/ACL 전체 재해복구, 운영 잠금 부하, 실제 결제 QA 완료를 의미하지 않는다.

다음 단계는 변경 검토·PR/CI와 운영 변경 계획/승인이다. 전체 플랫폼 복구 범위와 별도 장치 백업·키/보존 정책, 운영 적용 직전의 최신 백업·read-only 사전 점검은 계속 필요하다.
