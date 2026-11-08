# Supabase 기존 DB 실제 업데이트 — 2026-10-04

## 승인·대상·백업

- 사용자 명시 승인 후 실행. 대상 project ref `ptosrqkdatrygksyuvpm`, Mumbai, DB `postgres`, session pooler, 현재 서버 역할 `postgres`를 확인했다.
- 완료 점검 시각: 2026-10-04 15:01 UTC. 기준 HEAD `d0932d751f555305dcc0c2f383913a0f91acd4ed`; migration 파일 변경 없음.
- 최신 public backup: Git 제외 `state/db-backups/potata-public-preapply-20261004.dump`, 41,430 bytes, SHA256 `DC23A4CA1A4D27F3BA025AF762B7CAA0748AC507ECBDF65CF99E7BDB7855FC49`.
- 같은 backup을 별도 로컬 `potata_preapply_20261004`에 다시 복원했다. 기존 개발 DB/최초 복원본은 쓰기 없이 보존했다.
- 최신 원격 복원본은 기존 14개 테이블, migration history 없음, policy 0. baseline 계약 및 기존 RLS/policy/trigger 포함 정의 194개가 이전 승인한 복원본과 차이 0이었다.
- 시작 전 현재 연결 역할의 다른 active query 0을 확인했다. 이는 다른 역할/미래 동시 쓰기가 전혀 없음을 보장하는 운영 maintenance lock은 아니다. 최종 원래 데이터 hash 검사를 추가 수행했다.

## 실행

1. baseline SQL 재실행 없이 `migrate resolve --applied 00000000000000_baseline` 성공.
2. 검증된 후속 16개 migration `migrate deploy` 성공.
3. `migrate status`: migration 17개, up to date.
4. Prisma 최신 schema diff: exit 0, No difference detected.
5. 원격과 빈 최신 DB의 컬럼/FK/PK/unique/CHECK/index/enum/RLS/policy 정의 492개: 차이 0.

DROP TABLE/DELETE/TRUNCATE/reset/seed/원격 restore 없이 수행했다. 새 필드 backfill과 신규 빈 benefits audit 필드 backfill은 기존 migration 그대로이며, 기존 상품 옵션 INSERT는 stock 0으로 시작한다.

## 원래 데이터 보존

최신 backup의 기존 14개 테이블 원래 모든 컬럼을 ID순 JSON hash와 행 수로 원격 적용 후 비교했다. 개인정보 값·hash는 기록하지 않았다. **전부 동일**이다.

- User 3행, Product 11행.
- Answer/CartItem/Follow/OOTDLike/OOTDPost/OOTDPostProduct/Order/Question/RecentTryOn/Review/VerificationCode/WishlistItem 각각 0행.
- 새 ProductVariant 59행: stock 최소/최대 0. 실재고 입력 전 구매 불가할 수 있다.
- LegalDocumentVersion/UserConsent 0행. 법률 동의를 날조하지 않았다.
- `onboardingCompletedAt`은 기존 migration의 호환 규칙에 따라 새 필드에만 추가될 수 있다. 원래 컬럼 보존과 구분한다.

## 보안·읽기 검증

- public 앱/이력 테이블에서 RLS 미적용 테이블 0개. 기존 RLS 해제 없음.
- `anon`/`authenticated`: superuser false, BYPASSRLS false. `postgres`/`service_role`: BYPASSRLS true. 역할 속성은 변경하지 않았다.
- 읽기 전용 transaction에서 `SET LOCAL ROLE anon` 및 `authenticated`로 User/Product SELECT: 모두 0행. 종료 ROLLBACK. 공개 역할의 기존 개인정보 읽기가 차단됨을 확인했다.
- 실제 서버 Prisma client 읽기 성공: users3, products11, variants59, questions/campaigns/notifications/settings/legalDocuments/consents0.
- browser 로그인/관리자 write, 실제 Supabase HTTP Data API, auth/storage 플랫폼 전체 복원, 이미지 업로드는 이 단계에서 추가 실행하지 않았다.
- 모든 migration은 public 앱 구조만 대상으로 하며 auth/storage schema와 이미지 객체를 쓰지 않았다. 전체 플랫폼 보존을 별도 backup/hash로 검증한 것으로 주장하지 않는다.

## 종료 상태

- `.env.local`의 개발 `DATABASE_URL`/`DIRECT_URL` 파일은 변경하지 않았다. 실행 프로세스에서만 승인된 원격 backup URL을 사용했다. 비밀값 기록 없음.
- 로컬 임시 trust 서버 `potata-migration-rehearsal-20261004`는 정지하여 55434 포트를 닫았다. 검증 DB는 삭제하지 않았다.
- 배포 환경 연결·법률 문서 확정·실재고 입력·배포 smoke는 여전히 별도 작업이다. commit/push는 하지 않았다.
