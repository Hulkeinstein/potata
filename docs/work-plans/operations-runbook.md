# 운영 장애 대응 runbook

> 상태: 운영 기준 결정됨(2026-12-22 사용자 결정), 도구 가입·설정·구현 전 · 작성 2026-12-16 · 로드맵 #11 "운영 관찰성·정책 보완"(P1 / 공개 전)
> 이 문서는 절차의 순서만 정한다. DB 변경·운영 환경값 변경·재배포·rollback은 각각 대표의 별도 승인을 받는다. 계약 본문은 아래 링크 문서가 SSoT(단일 출처)이며 여기에 복제하지 않는다.

## 대상

- 운영 주소: `https://potata.vercel.app` (Vercel, 마지막 관찰 플랜 Hobby)
- 운영 DB: Supabase main Production, PostgreSQL 17, Free 플랜 — scheduled backup·PITR(시점 복원) 없음, 저활동 7일이면 pause될 수 있음([출시 조사](../research/launch-readiness-2026-12-01.md))
- 판매 스위치: `COMMERCE_ORDERS_ENABLED`·`COMMERCE_SCHEMA_READY` 모두 기본 닫힘, 정확히 `true`일 때만 열림([판매 기반 릴리스 계약](commerce-foundation-release-2026-12-01.md)). 12월 1일 Vercel 환경값에서 COMMERCE 검색 0건을 관찰했다([사전 점검](commerce-migration-preflight-2026-12-01.md)). 이 스위치는 PR #77(`3cb5aa4`) 이후 코드에만 있다.

## 담당과 연락

| 역할 | 담당 | 연락 채널 |
| --- | --- | --- |
| 장애 판단·운영 쓰기 승인·고객 안내 | 대표(1인 단독) | 휴대폰·이메일(주소와 번호는 문서에 적지 않는다) |
| 자동 알림 수신(uptime·오류) | 대표 | UptimeRobot 앱 push + 이메일, Sentry 이메일 — 둘 다 설정 전이라 아직 알림이 오지 않는다 |
| 플랫폼 지원 | Vercel·Supabase 공식 지원 | 플랜별 지원 범위 미수집 |

- 대체 담당이 없다. 대표 부재 시 대응이 멈추는 위험을 받아들인 상태다.
- 비밀값(DB 비밀번호, API key, secret)은 장애 중에도 문서·로그·채팅에 적지 않는다.

## 심각도 등급

운영 어시스턴트의 `즉시 확인/주의/정보`(데이터 품질)와 로드맵의 P0~P3(작업 우선순위)와는 다른 축이다.

| 등급 | 기준 | 예 | 목표 첫 대응 |
| --- | --- | --- | --- |
| S1 | 서비스 전체 사용 불가 또는 돈·개인정보 위험 | health 503 지속, 전 페이지 5xx, 결제 금액·주문 불일치, 개인정보 노출 의심 | 1시간 |
| S2 | 핵심 기능 일부 실패 | 로그인·가입 실패, 인증 메일 미도착, 장바구니·주문 API 5xx, 사진 업로드 실패 | 4시간 |
| S3 | 품질 저하·운영 데이터 문제 | 상품 이미지 누락, 저재고, 미답변 Q&A 적체, 일부 화면 지연 | 2영업일 |

목표 시간은 대표가 깨어 있는 시간 기준의 내부 목표이며 고객에게 약속한 값이 아니다. 고객 문의(Q&A) 답변 목표는 1영업일이다. 판단이 애매하면 한 단계 높게 잡는다.

## 지금 있는 감지 경로

| 신호 | 확인 위치 | 자동 알림 |
| --- | --- | --- |
| DB 연결 | `GET /api/health` 200/503 — DB `SELECT 1`만 확인 | 없음(UptimeRobot 설정 전) |
| 공개 화면·권한 경계 | `npm run smoke -- https://potata.vercel.app` (읽기 전용 7항목, [health-smoke](health-smoke.md)) | 없음(수동 실행) |
| 서버 오류 | Vercel runtime log의 `console.error/warn` — route가 잡은 오류는 각 태그, 잡지 못한 오류는 `[request error]`(`routePath`·`routeType`·`method`·`digest` 포함) | 없음(Sentry 도입 전) |
| 인증 메일 발송 실패 | 서버 로그 `[signup] Failed to send email:`·`[resend] Failed to send email:`(모든 실패), `[Email Sending Error]`·`[Email Exception]`(Resend 응답 오류·예외만) — 재시도·기록 없음 | 없음 |
| 비밀번호 재설정 메일·변경 알림 실패 | 서버 로그 `[password-reset] link mail failed:`·`[password-reset] notice mail failed:`(발송 실패), `[password-reset] after response failed:`(회원 조회 오류), `[password-reset] limit reset failed:`(비밀번호 저장 후 재설정 요청 횟수 초기화 실패), `[password-reset/request] error:`·`[password-reset/confirm] error:`(요청 처리 오류) — `[password-reset`로 찾으면 모두 나온다. 자동 재시도 없음 | 없음 |
| 상품·재고·Q&A·쿠폰 데이터 | `/admin/operations` 운영 어시스턴트(요청 시점 계산) | 없음 |
| 미답변 문의 | `/admin/questions` | 없음 |
| 결제 검토·대조 | `/admin/payments` — `COMMERCE_SCHEMA_READY=true`일 때만 동작 | 없음 |

**서버 로그에 남는 것** — 서버 오류 로그는 `lib/server-log.ts` 헬퍼로만 남긴다. 한 줄은 `태그 { name, code?, dbCode?, kind?, 추가 숫자·상수 }` 모양이다. `name`은 오류 종류, `code`는 Prisma `P2002`·DB 연결 `P1001`·Node `ECONNREFUSED`·메일 사유 `RESEND_API_KEY_MISSING` 같은 코드, `dbCode`는 PostgreSQL SQLSTATE(`23505`)다. 오류 문장·stack·입력값·요청 헤더·쿠키·이메일은 남기지 않는다(2026-12-16 결정). 그래서 원인은 코드와 태그로 위치를 좁힌 뒤 Vercel·Supabase·Resend 화면에서 확인한다. 고객·관리자 오류 화면의 "오류 번호"는 `digest`이며, 로그의 `[request error] … digest`와 같은 값이다. 새 로그를 추가할 때 `console.error(태그, error)`를 쓰면 정적 검사 테스트(`lib/server-log.static.test.ts`)가 실패한다.

## 공통 첫 대응

1. **증상 확인** — 운영 주소로 smoke를 돌리고 health를 캐시 없이 한 번 더 확인한다. 결과 원문을 남긴다.
2. **기록 시작** — `evidence/incident-YYYY-MM-DD/`에 시각(Asia/Dubai와 UTC), 증상, 확인한 명령과 결과를 적는다.
3. **최근 변경 확인** — Vercel의 현재 Production 배포 ID·소스 SHA·배포 시각, 최근 환경값 변경, Supabase 프로젝트 상태를 읽기만 한다.
4. **등급 판정 후 아래 시나리오로 이동** — 원인이 확인되기 전에는 DB·환경값을 바꾸지 않는다.

## 시나리오

### A. health 503 — DB 연결 실패

1. Vercel runtime log에서 Prisma·pg 오류를 찾는다. 11월 29일 사례: `XX000`, `tenant/user ... not found`, Prisma `P2010`/`P2039`([복구 기록](../../evidence/production-smoke-2026-11-29/recovery.md)).
2. Supabase dashboard에서 프로젝트 상태를 본다 — paused, `Restoration in progress`, 플랫폼 장애 여부.
3. pause면 dashboard에서 재개(restore)한다. 복원 중이면 완료를 기다린다. 이때 DB 비밀번호·Vercel 환경값을 추측으로 바꾸지 않는다.
4. 코드·환경값 변경 없이 health가 200으로 돌아오는지 확인한 뒤 smoke 7/7을 다시 돌린다.

### B. 배포 직후 오류 증가 — 나쁜 배포

1. 직전 배포 뒤부터 5xx가 늘었는지 Vercel log로 확인한다.
2. 승인을 받아 Vercel Instant Rollback으로 직전 Production 배포로 되돌린다(dashboard 또는 `vercel rollback`). 빌드 없이 수 초 안에 routing만 바뀐다.
   - Hobby 플랜은 **바로 직전 Production 배포로만** 되돌릴 수 있다. 더 이전 배포로 가려면 Pro 이상이 필요하다.
   - rollback 뒤에는 새 배포가 production 도메인에 자동 연결되지 않는다. 수정 배포 후 `vercel promote <배포>`(또는 dashboard Promote)로 자동 연결을 되살린다.
   - 되돌릴 직전 배포의 소스 SHA를 먼저 확인한다. PR #77(`3cb5aa4`) 이전 코드(예: `767b0d8`)로 돌아가면 판매 스위치 검사가 없어, 재고가 있는 옵션은 로그인 사용자의 PENDING 주문·즉시 재고 차감이 스위치와 무관하게 열린다. 실재고를 입력한 뒤에는 이런 rollback 대신 수정 배포를 먼저 검토한다.
   - rollback은 코드만 되돌린다. **DB와 환경값은 되돌아가지 않는다.** 신규 commerce migration이 운영에 적용된 뒤에는 이전 코드와 새 schema가 맞는지 따로 검토한다([ADR-009](../adr/adr-009-prisma-migration-baseline.md)).
3. rollback 후 health·smoke를 다시 확인하고 5xx가 줄었는지 본다.
4. 원인 수정은 PR·CI를 거친다. main에 바로 넣지 않는다.

출처: Vercel 공식 문서 "Roll back production to a previous deployment", "vercel promote"(2026-12-16 확인).

### C. 주문·결제 이상 — 판매 시작 후

1. 새 주문만 멈춘다: `COMMERCE_ORDERS_ENABLED`를 `false`로 바꾸고 재배포한다(Vercel 환경값은 변경 뒤 새 배포부터 적용된다).
2. `COMMERCE_SCHEMA_READY`는 `true`로 둔다. 꺼 버리면 기존 예약 해제·취소·결제 상태·대조 조회까지 막힌다.
3. `/admin/payments`에서 검토 대기 건과 대조 기록을 본다. 대조 기록은 주문·재고·금액 상태를 바꾸지 않는다([관리자 대조](payment-review-operations.md)).
4. 고객 안내 문구와 환불 처리 기준은 결제사·정산 정책 확정 뒤 정한다(현재 PSP 미연결).

### D. 인증 메일 미도착

1. 서버 로그에서 `[signup] Failed to send email:`·`[resend] Failed to send email:`을 먼저 찾고 `code`를 본다. `EMAIL_FROM_MISSING`·`RESEND_API_KEY_MISSING`은 운영 환경값 누락, `RESEND_<종류>`(예: `RESEND_VALIDATION_ERROR`)는 Resend 응답 오류, `EMAIL_EXCEPTION`은 발송 중 예외다. Resend 응답 오류·예외는 `[Email Sending Error]`(`statusCode` 포함)·`[Email Exception]`도 함께 남는다.
2. Resend dashboard에서 발송 기록과 반송을 본다. 발신 도메인 인증 전에는 sandbox 발신자로 소유자 주소에만 보낼 수 있다.
3. 고객 발송은 도메인 인증 후 별도로 검증한다(로드맵 #5).

**비밀번호 재설정 메일** — 기본으로 닫혀 있고, `.env.example`의 `PASSWORD_RESET_ENABLED` 설명에 적힌 조건이 모두 맞을 때만 열린다.

1. 서버 로그에서 `[password-reset`을 찾고 `code`를 본다. 뜻은 위 1번과 같다.
2. 로그가 없는데 메일이 오지 않으면 가입되지 않은 이메일, 이메일 인증을 마치지 않은 가입, 관리자 계정일 수 있다. 이 경우에는 로그도 남기지 않는다. 관리자는 Google 로그인으로만 되찾는다.
3. 한 이메일은 30분에 2번까지 요청할 수 있다. 화면에는 가입 여부와 관계없이 같은 안내가 나온다.
4. 닫으려면 `PASSWORD_RESET_ENABLED`를 지우고 다시 배포한다. 이미 보낸 링크도 함께 쓸 수 없게 된다.

### E. 상품·재고 이상

1. `/admin/operations`에서 "모든 옵션 구매 불가", 저재고(1~3개), "재고가 남은 옵션의 수동 품절"을 확인한다.
2. 특정 옵션의 판매를 바로 멈춰야 하면 상품 편집 화면(`/admin/products/<상품>/edit`)에서 그 옵션을 수동 품절로 바꾼다. 재고 수량 변경은 `/admin/inventory`의 재고 조정(사유 필수, 이력 기록)으로만 한다.
3. 운영 재고 입력은 판매 담당 확인과 승인 뒤에만 한다([실재고 입력 양식](production-stock-input-2026-11-30.md)).

### F. 데이터 손상·DB 복구가 필요한 경우

1. 쓰기를 멈추고 대표에게 보고한다. 복구 명령을 바로 실행하지 않는다.
2. Free 플랜이라 시점 복원이 없다. 최신 수동 백업은 12월 1일 21:54:34 GST에 받은 public 30개 테이블 데이터 logical snapshot(암호화)과 schema-only dump이며, 격리 DB 복원을 검증했다([백업·복원 증빙](../../evidence/production-backup-restore-2026-12-01/verification.md)). 일반 `pg_restore`용 전체 dump가 아니어서 비공개 전용 복원 도구와 별도 키 파일이 있어야 한다. 둘 다 같은 컴퓨터에만 있다(off-site 아님). 12월 1일 이후 변경분은 백업에 없다.
3. DB 백업에는 Storage 사진 파일, auth/storage 관리 schema, role/owner/ACL, 확장·플랫폼 설정이 들어 있지 않다.
4. 복구 계획은 ADR-009의 대상 식별·backup·drift 확인 순서를 따르고, 실행 전 명령 원문과 부작용을 보고해 승인을 받는다.

## 종료 조건

- health 200, smoke 7/7, 처음 증상이 다시 나타나지 않음.
- 롤백·환경값 변경을 했다면 원래 상태로 되돌릴지, 수정 배포로 대체할지 정해 기록한다.
- incident 기록에 원인(확인/추정 구분), 조치, 남은 일을 적고 로드맵의 해당 항목을 갱신한다.

## 운영 기준 결정 (2026-12-22, 사용자 결정)

요금·한도는 2026-12-22에 각 공식 페이지에서 확인한 값이다. 가입·결제 직전에 다시 확인한다.

| 항목 | 결정 | 조건·주의 |
| --- | --- | --- |
| 사이트 감시·알림 | UptimeRobot 무료. `/api/health`와 첫 화면을 5분 간격으로 확인, 앱 push + 이메일 | 6개월 동안 로그인하지 않으면 감시가 멈춘다 — 분기마다 로그인과 시험 알림. 무료에는 반복 알림과 SSL·도메인 만료 감시가 없다. 기본 HEAD 요청에 운영 health가 200으로 답하는 것은 확인했다 |
| 첫 대응 목표 | S1 1시간 · S2 4시간 · S3 2영업일 · Q&A 답변 1영업일 | 깨어 있는 시간 기준 내부 목표 |
| 오류 모니터링 | Sentry 무료(Developer), EU 저장 | 아래 "Sentry 도입 조건"을 지킨다 |
| DB 백업·요금제 | 지금은 Supabase Free + 암호화한 외부 백업. 실결제·실재고를 열기 전 Supabase Pro로 전환하고 외부 백업도 유지 | 아래 "백업 조건"을 지킨다. PITR을 켜는 조건은 [체크리스트 2번](sales-launch-checklist.md) |
| Vercel 요금제 | 실결제·실재고를 열기 전 Pro로 전환(필수 조건) | Hobby는 약관상 개인·비상업 용도 전용이며 예고 없이 중지될 수 있다. 판매 준비 단계가 상업적 이용인지는 약관에 정의가 없어 미확인이다 — 그 위험을 전환 전까지 받아들인다 |
| 기록 보존 | 아래 임시 기준 | 법정 확정값이 아니다. 실판매 전 변호사·세무사 확인 필수 |

### Sentry 도입 조건

- 조직을 만들 때 EU를 고른다(나중에 바꿀 수 없다). 첫 전송 전에 DPA(개인정보 처리 위탁 계약)를 맺는다. EU를 골라도 계정·설정 정보 일부는 미국에 저장된다.
- 오류 종류·코드·route만 보낸다. 오류 문장·요청·사용자·쿠키·DB query는 SDK 설정과 전송 전 처리에서 모두 막는다. SDK v11은 설정하지 않으면 대부분을 수집하므로, 개인정보가 섞인 가짜 오류로 전송 내용을 테스트한 뒤에만 켠다.
- Session Replay·tracing·log 수집은 끈다. route가 직접 잡은 오류는 `lib/server-log.ts`에서 보낸다. 같은 오류 반복으로 무료 5,000건을 쓰지 않게 제한한다.
- 기존 서버 로그는 그대로 유지한다. 새 의존성과 코드 변경은 별도 plan과 승인을 거친다.

### 백업 조건

- 업로드 전에 암호화하고, 비공개 저장소에 둔다. 이 GitHub 저장소는 public이므로 백업 파일이나 artifact를 여기에 올리지 않는다.
- 암호화 키는 백업과 다른 곳에 둔다. 저장소 접근 권한은 해당 bucket 쓰기로만 좁힌다.
- 고객 개인정보가 쌓이기 전에는 주 1회, 그 뒤에는 매일. 운영 migration 직전에도 받는다. 모든 백업을 약 100일 보관한다(2026-12-23 사용자 결정).
- DB 백업에는 Storage 사진이 들어가지 않으므로 따로 복사한다(Pro의 자동 백업도 같다).
- 격리 DB 복원을 월 1회 확인하고, 백업이 빠지면 GitHub 밖에서 알 수 있게 한다.
- 저장소는 Backblaze B2 EU Central이다(2026-12-23 사용자 결정). 구현 순서와 승인 지점은 [외부 백업 plan](offsite-backup.md)을 따른다. 실제 백업은 아직 쌓이지 않는다.

### 기록 보존 임시 기준

| 기록 | 기간 |
| --- | --- |
| 주문·결제·환불·송장·통관·배송 서류, 재고 조정과 회계연도 말 재고 | 회계연도 종료 후 8년이 되면 검토(자동 삭제하지 않음) |
| 주문·매출에 영향을 준 혜택·포인트 기록 | 위와 같음. 주문과 무관하면 소멸·탈퇴 후 3년 |
| 동의·철회 기록 | 동의가 유효한 동안 + 종료·철회 후 3년 |
| 관리자 접속 기록 / 권한 변경 기록 | 1년 / 3년 |
| 고객 문의 | 단순 문의 종결 후 1년, 불만·분쟁 종결 후 3년, 계약·환불 근거는 주문과 같음 |
| 개인정보 없는 서버 오류 기록 | 최대 90일(Sentry 무료 30일, Vercel Hobby 로그 1시간) |

- 세무조사·분쟁이 있으면 삭제를 멈춘다. 탈퇴 시 프로필·마케팅 정보는 지우고 법정 거래 기록만 분리 보관한다.
- 자동 삭제는 전문가 확인 전에는 구현하지 않는다.
- 전문가 확인 항목: 판매 주체와 UAE 과세 여부, 한국 법의 보관 의무만으로 UAE 고객 정보를 오래 보관할 수 있는지, 한국 상법 10년 대상 기록, 개인정보 국외 이전 요건.

## 남은 실행

1. 대표: UptimeRobot 가입 → monitor 2개 등록 → 시험 알림이 휴대폰과 이메일에 오는지 확인
2. 대표: Sentry EU 조직 생성·DPA → 이후 도입 plan 작성·승인·구현
3. [외부 백업 plan](offsite-backup.md) 구현(plan 승인 2026-12-23)
4. 판매를 열기 전에 끝낼 일, 판매 뒤 보완할 조건, 분기 점검: [판매 시작 체크리스트](sales-launch-checklist.md)

## 결정 필요

- 운영 migration 적용 뒤 예약 만료 job을 부를 scheduler

## 기준 근거 (공식 자료, 2026-12-22 확인)

- [UptimeRobot 요금](https://uptimerobot.com/pricing/) · [약관](https://uptimerobot.com/terms/)
- [Vercel 약관](https://vercel.com/legal/terms) · [Hobby 플랜](https://vercel.com/docs/plans/hobby)
- [Sentry DPA 안내](https://www.sentry.help/en/articles/13965008-how-do-i-sign-your-data-processing-addendum)
- [Supabase Free 일시 정지](https://supabase.com/docs/guides/platform/free-project-pausing) · [운영 전환 안내](https://supabase.com/docs/guides/deployment/going-into-prod)
- [B2 삭제 방지](https://www.backblaze.com/docs/cloud-storage-object-lock)
