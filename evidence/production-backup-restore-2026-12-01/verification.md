# 최신 운영 public 백업·격리 복원 검증 — 2026-12-01

## 결과

**PASS — 운영 public 앱 데이터의 최신 logical snapshot 다운로드·암호화·격리 복원이 완료됐다. 운영 migration은 미적용이며 판매 차단은 유지했다.**

- 원본: Supabase potata `ptosrqkdatrygksyuvpm`, main Production, PostgreSQL17.6.
- 스냅샷: **2026-12-01 21:54:34 GST (UTC+4)** / `2026-12-01T17:54:34.520211+00:00`.
- 로그인된 SQL Editor에서 REPEATABLE READ / READ ONLY transaction 안에 public30테이블의 원본 JSON·컬럼 목록·행 수·행 hash·catalog 지문을 한 번에 읽고 CSV로 다운로드했다. readOnly=on. 운영 DDL/DML·migration·restore·설정 변경은 하지 않았다.
- 대상: 전용 PostgreSQL17.12, `127.0.0.1:55441`, `potata_backup_restore_20261201`. 기존 개발 DB·운영 DB와 별개다.
- 기존19개 migration 기준의 schema-only custom dump를 새 빈 DB에 복원했다. 운영 snapshot의 catalog8종·컬럼 이름 집합이 일치함을 확인한 뒤 데이터만 삽입했다. Product/Review/User의 물리 컬럼 순서는 달랐으므로 명시적 컬럼 이름 매핑을 사용했다. 물리 순서 동일성은 주장하지 않는다.
- 30개 테이블 **78행**(앱59행+원본 migration19행) 복원. Product9 / ProductVariant40 / User3 / Order0. 원본 migration history를 그대로 복원했고 unfinished0이다.
- FK 순서에 따라 한 transaction으로 삽입했다. FK/RLS/제약을 끄거나 기존 행을 삭제하지 않았다. 테이블30개 모두 행 수와 원본 `to_jsonb(row)` 정렬 MD5가 일치해야 COMMIT한다.
- 복원 후 catalog8종이 모두 일치했다. 새 독립 연결의 READ ONLY transaction에서도 30테이블 행 수·해시 및 이력19건을 재확인했다. 복원 데이터 처리·해시·catalog 검사54ms(전체 다운로드/스키마 준비 시간 제외).
- 복원 도구의 CSV·큰 정수 원문 보존·암호화 변조 검출·대상 제한·FK 순서 검사 **5/5 PASS**.

## 보관과 재현 범위

- 암호화 데이터: `state/db-backups/potata-public-20261201-latest.snapshot.enc` (AES-256-GCM,0600).
- 별도 키: `state/db-backup-keys/potata-public-20261201-latest.key` (0400, 상위0700). 별도 디렉터리이며 별도 장치/off-site 보관은 아니다. 둘 중 하나를 잃으면 복원이 불가능하다.
- 구조: `state/db-backups/potata-public-20261201-latest.schema.dump` (schema-only,0600), SHA-256 `2ca10027dca300b425c6e105a3a41f1ca9a9a5ff60017a4db7f4c7178bd9f6eb`.
- 도구·접속 설정: `state/backup-tools/` 비공개. 백업·키·복원 DB·설정은 모두 Git 제외다. 다운로드 원문 CSV 2개도 state/db-backups/에0600으로 제한해 보관하며 암호화 파일과 별개로 평문 데이터가 들어 있다. Downloads 원본은 해당 비공개 경로로 이동했다. 자동 삭제/보존 정책은 설정하지 않았다.
- 원문 JSON SHA-256 `4109ee351608e24ae523c63b7fce74896523606d20658e5542c43593de8f2bbc`.
- 암호화 파일 SHA-256 `631f24c1a25b602bed69ad1cd05d0fcddaa45d082b640890f0945e2c732f4381`.
- private snapshot.mjs의 encrypt/restore 명령으로 재현한다. 복원은 지정 loopback/DB/user 및 빈30테이블·catalog 일치 검사로 제한한다. JSON 숫자를 JS로 재직렬화하지 않고 원본 텍스트를 PostgreSQL에 바인딩한다.
- 일반 pg_restore로 복원 가능한 전체 운영 dump가 아니다. 이 schema-only artifact와 전용 JSON 복원 도구를 함께 사용한 public 앱 데이터 복원 검증이다.

격리 DB는 검증 후 정상 종료했으며 loopback55441 연결 거절을 확인했다. 비공개 복원 데이터 디렉터리는 보존했다. [종료 확인](shutdown-check.json).

## 제한 및 다음 gate

auth/storage 관리 schema, Storage 파일, role/owner/ACL/default privilege, 확장·플랫폼 설정은 포함하지 않았다. 전체 Supabase 재해 복구·PITR·자동 정기 백업을 증명하지 않는다. Free scheduled backup/PITR 미제공 상태는 그대로다. 같은 컴퓨터 안의 보관이므로 장치 손실 대비 별도 암호화 보관 및 키 분리 장소·보존기간 결정은 남아 있다.

최신 public 백업 복원 gate는 충족했지만 **운영 적용 NO-GO는 유지**한다. 신규3개 migration의 실제 transaction 보호 반영·CI·최신 복원본 실패/성공 리허설·잠금 timeout 계획 및 별도 운영 적용 승인이 남았다. 이번에는 복원본에도 신규3개를 적용하지 않았다. 판매/schema 환경값·기존 운영 데이터는 변경하지 않았다.

[30테이블/구조 대조 집계](restore-report.json), [독립 연결 재검증](independent-verification.json). 개인정보·비밀번호·키·DSN·행 원문은 증빙에 포함하지 않았다.

후속 업데이트: 신규3개 transaction 보호·최신 백업 복제본 리허설은 [후속 검증](../migration-transactions-2026-12-01/verification.md)에서 로컬 완료했다. 운영 적용과 판매 활성화는 하지 않았다.
