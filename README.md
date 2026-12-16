# Potata

한국 패션 상품을 UAE 사용자에게 소개하는 커머스·소셜 앱입니다. 상품 탐색과 검색, 장바구니·주문, 리뷰·Q&A, AI try-on, OOTD 피드와 팔로우 기능을 제공합니다.

## Stack

- Next.js 16 / React 19 / TypeScript
- Prisma 7 / PostgreSQL (Supabase) / @prisma/adapter-pg
- Auth.js (`next-auth` v5) / Google OAuth / Credentials
- Supabase Storage / Resend / Replicate
- Vitest / Testing Library / GitHub Actions

## Local setup

```bash
# Node.js 22 (CI 기준), npm 필요
npm ci
cp .env.example .env.local
# Windows PowerShell: Copy-Item .env.example .env.local
npx prisma generate
# prisma.config.ts가 .env.local → .env를 로드합니다.
# DATABASE_URL(앱) / DIRECT_URL(CLI)을 개발 DB로 설정합니다.
npm run db:migrate:deploy
# 새 개발 DB에 예시 상품이 필요한 경우에만: npx prisma db seed
npm run dev
```

`.env.local`의 placeholder를 개발용 값으로 교체합니다. 앱 실행에는 개발 DB와 인증 secret이 필요하고, Google OAuth·실메일·업로드·AI는 각 서비스 설정이 추가로 필요합니다. 로컬 메일은 `EMAIL_DELIVERY_MODE=preview`로 검증할 수 있습니다. 비밀값은 commit하지 않습니다.

빈 DB에서 migration 후 seed를 실행하면 현재 seed는 상품만 만들며 옵션 재고는 만들지 않습니다. 상품 조회와 옵션 구매 가능 상태를 구분하고, 개발용 옵션은 별도로 준비합니다. 운영 DB에 seed를 실행하지 않습니다. 이 컴퓨터의 실행 경로·로컬 DB와 검증 범위는 [11월 8일 인계](docs/work-plans/handoff-2026-11-08.md)를 참고합니다.

## Quality gates

```bash
npx prisma generate
npx next typegen
npx tsc --noEmit
npm run lint
npm run test
npm run build
```

품질 검증에는 유효한 개발 DB를 준비하고, DB 통합테스트는 각 파일의 실행 조건과 로컬 대상 보호 조건을 확인합니다. CI에서 `RUN_INTEGRATION=1`을 전체 활성화하지 않으므로 기본 테스트 통과를 모든 DB 통합테스트 통과로 해석하지 않습니다.

## Database migrations

- 신규·빈 DB/CI: `npm run db:migrate:deploy`
- 기존 운영 DB: baseline SQL을 실행하지 않습니다. CI의 migration/schema parity가 통과한 상태에서 backup/restore를 확인하고 `DIRECT_URL` 기준 schema drift를 읽기 전용으로 비교합니다.
- migration 이력이 없는 기존 DB에서 baseline과 구조가 일치할 때만 별도 승인 후 `npx prisma migrate resolve --applied 00000000000000_baseline`로 이력만 등록합니다. 기존 운영 DB는 이미 19개 이력이 등록된 기록이 있으므로 baseline을 재등록하지 않습니다.
- drift가 있으면 resolve·deploy를 중단하고 실제 DB 차이를 보존 migration으로 먼저 조정합니다.
- seed는 migration과 분리하며 운영 DB에 자동 실행하지 않습니다.

## Deployment readiness

> 공개 출시 전 단계입니다. 2026-11-30 main `767b0d8`(PR #74)의 배송비 AED 30 / 상품 합계 AED 500 이상 무료 정책을 운영에 반영했습니다. Vercel Ready / Latest / Production / Current와 `potata.vercel.app` 할당을 직접 확인했고, 배포 후 smoke 7/7·DB health 200을 확인했습니다. [최종 운영 증빙](evidence/shipping-release-2026-11-30/verification.md), [Master roadmap](docs/work-plans/roadmap.md)을 참고합니다. 이후 PR #77(`3cb5aa4`)은 2026-12-01 운영 배포·smoke 7/7·DB health 200 증빙이 있으나, main에 병합되지 않은 원격 branch `docs/archive-commerce-production-evidence-20261202`에만 있습니다. PR #78(`0c0a85e`, 미적용 migration SQL·문서 변경)의 운영 반영은 미검증입니다. 실제 운영 주문·결제·외부 연동 QA와 공개 가입·판매 승인은 별도입니다. 장애 대응 절차는 [운영 runbook 초안](docs/work-plans/operations-runbook.md)을 따릅니다.

### Production inventory readiness — 2026-11-30

운영 읽기 전용 조회 결과 상품9개는 모두 활성이나 옵션40개 전부 재고0이며 구매 가능 옵션은 없습니다. 수동품절·재고조정 이력은0건입니다. 확인된 실재고와 정확한 입력 승인, QA 계정·옵션·수량 및 주문 정리 범위를 확보한 후 운영 구매 QA를 진행해야 합니다. 로컬 시연 재고는 운영 실재고가 아닙니다. [운영 재고 점검·구매 QA 조건](evidence/production-inventory-2026-11-30/verification.md)을 참고합니다. 이번 점검은 운영 데이터를 변경하지 않았습니다.

### Latest security update — 2026-11-29

Next.js·eslint-config-next를 16.4.6으로 갱신하고 기존 범위 내 보안 수정을 적용했습니다. 전체 998 tests·로컬 DB 통합 21 tests·타입 검사·lint(오류 0/기존 경고 3)·production build 63/63·로컬 production smoke 7/7을 확인했습니다. 첫 감사는 critical 포함 21건에서 Prisma 경로 high 4건으로 줄었습니다. 이후 승인된 Prisma 7 전환으로 전체·production 감사 모두 0건을 확인했습니다(11월 29일 기준. 2026-12-16 로컬 재감사에서는 간접 의존성 3건이 새로 보고돼 별도 확인이 필요합니다). 운영 재배포 결과는 위 최신 운영 증빙을 참고합니다. Node 26 테스트 storage setup과 좁은 lint 예외를 포함한 변경·제한은 [보안 검증 기록](evidence/security-update-2026-11-29/verification.md)을 참고합니다.

### Prisma 7 verification — 2026-11-29

Prisma/Client/adapter-pg를 7.10.1로 고정했습니다. config의 Effect 의존성은 수정 버전 3.22.5로 좁게 override했습니다. 전체 998 tests·DB 통합 32 tests·타입/lint·build 63/63·production local smoke 7/7이 통과했고, 기존 DB 30개 테이블 행 수·지문은 그대로입니다. 빈 로컬 DB의 19개 migration·seed도 확인했습니다. [전환 검증 기록](evidence/prisma7-upgrade-2026-11-29/verification.md)을 참고합니다.

CLI는 prisma.config.ts의 DIRECT_URL, 런타임 pg adapter는 DATABASE_URL을 사용합니다. CLI는 앱 pooler URL로 자동 fallback하지 않습니다. pg 세션은 UTC이고 connection timeout은 5초, idle timeout은 5분입니다. 운영 TLS 인증서·pooler/연결 수 설정은 대상 환경에서 별도 검증해야 하며 인증서 검증을 끄지 않았습니다.

### Previous local verification — 2026-11-08

- `main` 기준 `5318ca5`와 공백 경로의 Vitest 설정 수정 상태에서 확인했습니다.
- 새 PostgreSQL 18.6 개발 DB에 migration 19개, 예시 상품 9개·개발 옵션 40개를 준비했습니다. CI는 PostgreSQL 16이며 기존 개발·운영 DB 복원본은 아닙니다.
- typegen·TypeScript PASS, lint 오류 0/기존 경고 3, Vitest 165 files/998 tests PASS·10 files/32 tests skip, build 63/63, 로컬 HTTP smoke 7/7 PASS.
- 이번에는 로그인 E2E·실제 업로드·실메일·유료 AI·실기기 UI를 검증하지 않았습니다. 이전 검증을 재실행한 것으로 보지 않습니다.
- 자세한 범위·발견 사항: [로컬 검증 기록](evidence/local-setup-2026-11-08/verification.md).

### 운영 환경에서 제공·재확인할 설정

- Vercel Production/Preview/Development별 `NEXT_PUBLIC_BASE_URL`과 `NEXTAUTH_URL`의 정확한 HTTPS origin
- 충분히 긴 `NEXTAUTH_SECRET`, Google OAuth client ID/secret, 운영 callback URL
- Supabase pooler `DATABASE_URL`(`pgbouncer=true`)과 migration용 direct `DIRECT_URL`
- `SUPABASE_URL`과 서버 전용 `SUPABASE_SERVICE_ROLE_KEY`(클라이언트 노출 금지)
- Resend API key와 검증된 도메인의 `EMAIL_FROM`(production 필수)
- Replicate `REPLICATE_API_TOKEN`, 운영 관리자 `ADMIN_EMAILS` allowlist

### External-console evidence required before deploy

- Vercel env scope와 deployment target, 운영 origin이 위 URL과 일치하는지 확인
- Supabase project ref/region/DB identity, timestamped backup, 격리 restore rehearsal 증거
- public Storage bucket `ootd-images`, `product-images`, `review-images` 및 `SUPABASE_PROFILE_BUCKET`으로 지정한 프로필 버킷 존재·공개 범위 확인
- `next.config.ts`의 Supabase image hostname이 대상 project ref와 일치하는지 확인
- Resend sender domain이 Verified이고 `EMAIL_FROM` 주소가 그 도메인에 속하는지 확인
- Google OAuth 운영 callback, Replicate access, admin allowlist의 소유자 승인 확인
- GitHub main branch ruleset이 PR CI 성공을 merge 조건으로 요구하는지 확인
- production 배포 후 signup → 실제 email verify → login smoke test 승인

배포 직후 비로그인 자동 점검은 `npm run smoke -- <배포 주소>` 로 돌립니다. 홈 보안 헤더·Shop·DB 상태 확인(`/api/health`)·로그인 공급자·비로그인 차단(장바구니 401, 관리자·마이페이지 → `/login`) 7항목을 읽기 전용 GET 으로만 확인하고, 하나라도 실패하면 exit 1 로 끝납니다. 로그인이 필요한 흐름(가입·인증·로그인)은 위 항목처럼 수동으로 확인합니다. 외부 uptime 모니터는 `GET /api/health`(정상 200, DB 오류 503)를 보면 됩니다.

기존 운영 DB baseline 절차의 SSoT는 [ADR-009](docs/adr/adr-009-prisma-migration-baseline.md)입니다. 과거 문서의 `db push` 지시는 운영 적용 근거로 사용하지 않습니다. 운영 DB에는 baseline SQL을 실행하지 않으며 backup/restore, read-only history/drift 증거를 검토한 뒤 별도 승인된 `migrate resolve --applied`만 수행합니다.

실제 운영 비밀값과 외부 서비스 설정은 Vercel/Supabase/Resend/Google/Replicate 대시보드에서 관리합니다. 이 로컬 점검은 외부 설정이 완료되었다는 증거가 아닙니다.

### Profile image storage

프로필 사진 업로드는 서버 전용 `SUPABASE_SERVICE_ROLE_KEY`와 `SUPABASE_PROFILE_BUCKET`을 사용합니다. Supabase에서 별도 public bucket을 만든 뒤(권장 이름 `profile-images`) 정확한 bucket 이름을 환경 변수에 넣고, 공개 URL이 Next Image 허용 hostname과 일치하는지 확인합니다. 업로드 경로는 로그인 사용자 ID 아래로 제한되며 교체·삭제 시에도 같은 origin, bucket, 사용자 prefix가 확인된 파일만 정리합니다. 설정이 없거나 일치하지 않으면 임의 bucket으로 fallback하지 않고 업로드가 실패합니다. 기존 로드맵에는 전용 bucket의 업로드·교체 검증 완료 기록이 있습니다. 이번 컴퓨터에서는 키 미설정으로 재검증하지 않았으며 새로운 외부 bucket 생성·설정 변경은 별도 승인 범위입니다.

서버는 업로드를 실제 decode하고 단일-frame 이미지와 해상도를 검증한 뒤 JPEG/PNG/WebP로 다시 인코딩합니다. 요청 제한은 `RATE_LIMIT_STORE=db`일 때 공유 PostgreSQL 카운터를 사용하며, `memory` 또는 미설정이면 인스턴스별 메모리 한도입니다. 공유 테이블의 운영 migration은 10월 17일 완료됐지만 당시 env 전환은 하지 않았습니다. 공개 전 실제 운영 env와 공유 한도 동작을 확인해야 합니다.

## Project docs

- [Master roadmap](docs/work-plans/roadmap.md)
- [Latest handoff](docs/work-plans/handoff-2026-11-08.md)
- [Latest local verification](evidence/local-setup-2026-11-08/verification.md)
- [Architecture decisions](docs/adr)
- [Migration baseline decision](docs/adr/adr-009-prisma-migration-baseline.md)
- [Work plans](docs/work-plans)
- [Agent guidance](AGENTS.md)
