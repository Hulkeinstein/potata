# Potata Master Roadmap

> 마지막 업데이트: 2026-12-30
> 기준: main `8a9e3e1`(PR #92), 12월 25일 운영 배포와 읽기 전용 smoke 7/7 확인. 원문 증빙 파일이 있는 최신 운영 배포는 12월 1일 `3cb5aa4`(PR #77) 배포분(smoke 7/7·DB health 200)이며, main에 병합되지 않은 원격 보관 branch `docs/archive-commerce-production-evidence-20261202`에만 있다. main에 들어 있는 최신 증빙은 11월 30일 `767b0d8`(PR #74)이다. 신규 거래 DB migration과 판매 활성화는 운영 미적용이다. 아래 과거 기록은 당시 범위다.

## 12월 30일 Vercel 없이 사이트 돌려 보기 — PC 확인 완료

- 시험용 묶음(`deploy/site/`)에서 로그인·이동 주소·긴 AI 피팅·큰 사진·DB 끊김을 확인하고 메모리를 쟀다. 숫자와 4GB 서버 계산은 [계획](archive/site-container-local.md)의 Implementation Log에 있다.
- 상품 화면은 요청마다 그린다([ADR-005 보충](../adr/adr-005-product-model.md)).
- 서버 수와 도메인은 최종 서비스 때 정한다. 큰 사진 5장 이상을 동시에 올리는 경우와 상품이 많을 때의 Medusa는 재지 않았다.
- 12월 30일 운영에 반영했고(PR #105) 읽기 전용 smoke 7/7과 상품·목록·관리자 화면을 확인했다. 관리자 Google 재인증 왕복은 대표가 다음에 관리자 화면을 쓸 때 본다.

### 이어지는 일

| 순서 | 일 | 출처와 근거 | 상태 |
| --- | --- | --- | --- |
| 최종 서비스 때 | 사이트의 서버용 묶음을 이 PC에서 만들고 연습 | 사용자 결정(2026-12-30 「포타타 이전은 지금 하지 않을 거고 나중에 할 거야. 최종 서비스 때.」) · [계획](site-server-bundle.md) | 보류 — 검토를 통과한 초안만 있음 |
| 1 | 깨진 사진 12장과 「결과 없음」으로 가는 추천 연결 18개 고치기 | AI 후보 · 2026-12-30 운영 화면 확인(카테고리·브랜드·첫 화면) | 고침, 병합 답을 기다림 |
| 2 | 로그인이 거절됐을 때의 안내 화면(한국어·영어) | [12월 26일 인계](handoff/2026-12-26-db-connections.md)의 별도 후보 · 2026-12-30 운영에서 재확인 | 대표의 답을 기다림 — 로그인 설정을 고친다 |
| 3 | 의존성 판본 올림(4개) | AI 후보 · 2026-12-30 `npm audit` | 대표의 답을 기다림 |
| 최종 서비스 때 | 서버 수·도메인·비용을 정하고 서버를 마련해 옮기기 | 사용자 결정(2026-12-29 옮기기로 함, 2026-12-30 최종 서비스 때로 미룸) | 보류 — 그때까지 여쭙지 않음 |

## 12월 26일 DB 연결 관리·로그인 상태 확인 — 단계별 배포

- 로그인 확인 조건과 오류 기록 정리(PR #95)는 운영에 있다. 로그인 상태를 요청마다 확인하는 변경(PR #96)은 DB 연결 관리를 먼저 적용한 뒤 다시 올린다. 그때까지 운영은 PR #95 버전을 쓴다. DB 구조와 환경값은 바뀌지 않았다.
- 순서: ① 프로세스마다 DB 연결을 하나의 묶음(최대 2개)으로 관리하고 유휴 연결을 닫는다 → 운영 확인 → ② 로그인 상태 확인을 DB 확인 실패 때의 안내와 함께 다시 올린다.
- 공개 가입을 열기 전에 연결 방식을 transaction mode로 바꾼다([판매 시작 체크리스트](sales-launch-checklist.md)).
- 시작 절차와 운영 확인 방법은 [인계 문서](handoff/2026-12-26-db-connections.md).

## 12월 30일 고장 수리 — 기본 프로필 그림

- 고장: 사진이 없는 회원의 기본 그림이 OOTD 글·댓글·알림·공개 프로필에서 깨진다. 외부 그림 주소의 SVG를 사이트의 사진 변환이 400으로 거부한다. 12월 30일 이 PC의 운영용 build에서 네 화면을 재현했다.
- 근거 위치: `components/ootd/OOTDFeedCard.tsx`, `components/ootd/OOTDComments.tsx`, `components/notifications/NotificationListItem.tsx`, `app/profile/[handle]/page.tsx`. 마이페이지(`app/mypage/page.tsx`)도 같은 외부 그림에 기대므로 함께 바꾼다.
- 시작 근거: 기존 고장 수리의 자율 처리(2026-12-30 사용자 결정, 공통 규칙 ADR 0008). 순서는 지휘 창이 정했다. 0등급, 바로 변경.
- 하는 일: 사이트 안에서 그리는 기본 그림 하나로 바꾼다. 사진이 있는 회원의 글·댓글·알림·마이페이지는 그대로다. 공개 프로필은 전부터 모두에게 기본 그림을 쓰며, 회원 사진을 보일지는 따로 정한다.

- 화면 아래의 저작권 연도가 2024로 멈춰 있던 고장을 고쳤다(`components/ui/Footer.tsx`). 이제 그해를 보여 준다. 0등급, 바로 변경.

## 12월 23~25일 회원 활동·주문 정책 정비 — 운영 반영

사용자가 정한 정책 값을 PR #86~#92로 나눠 적용했고 모두 운영에 배포됐다. DB 구조·의존성·인증 설정은 바꾸지 않았다.

| 영역 | 적용한 정책 |
| --- | --- |
| 가입 | 이메일 인증번호 8자리. 가입을 시작한 브라우저에서 인증한다. |
| 프로필 | 글쓰기·주문 등 회원 활동은 프로필을 마친 뒤 쓸 수 있고, 마치지 않았으면 안내한다. |
| AI 피팅 | 계정당 하루 10회, 전체 하루 100회. 판매 중인 상품 사진만 쓴다. |
| What to Wear | 하루 10개·보관 100개. 사진은 긴 변 1600px로 줄이고 위치 정보를 지운다. |
| 댓글·문의·리뷰 | 하루 댓글 100개·문의 20개. 목록은 나눠서 불러온다. |
| 주문 | 옵션당 5개, 결제 대기 2건·합계 10개, 새 주문 하루 10건. 상세는 [주문 예약 운영](order-reservation-operations.md). |

- 확인: 최신 main에서 1562 tests 통과·93 skip, TypeScript·lint 오류 0·build 통과. CI에서 가입 확인·하루 한도·목록·주문·결제의 실제 DB 테스트가 실행돼 통과했다. 12월 25일 운영 읽기 전용 smoke 7/7.
- 미확인: 실제 휴대폰 사진 게시, 실제 AI 피팅 1회, 로그인한 장바구니·결제 화면, 운영 `RATE_LIMIT_STORE` 값.
- 가입과 주문은 이번에 열지 않았다. 여는 조건은 [판매 시작 체크리스트](sales-launch-checklist.md)를 따른다.

## 12월 16일 운영 관찰성 점검·문서 정합

- 오류 기록·상태 확인·메일/재고/문의/결제 신호·운영 어시스턴트·감사 기록 보관·운영 문서를 읽기 전용으로 점검했다. 서버 오류 기록은 `console.error/warn` 자유 문자열뿐이다(logger·request ID·`instrumentation.ts`·`app/global-error.tsx`·Sentry 계열 의존성 없음). `GET /api/health`는 DB `SELECT 1`만 본다.
- 운영 어시스턴트는 상품·재고·Q&A·쿠폰 신호 9종을 요청 시점에만 계산한다. 주문·결제·메일 실패 신호와 알림(push)·정기 실행은 없다. 감사 기록은 혜택·재고 조정·결제 검토에만 있고 정리·보존 코드는 없다.
- 사용자 결정: backlog #11을 **P1 / 공개 전**으로 올렸다. 운영 담당은 **대표 1인 단독**, 서버 오류 로그는 **오류 종류와 DB 오류 코드만** 남기고 오류 문장·입력값은 남기지 않는다.
- [장애 대응 runbook 초안](operations-runbook.md)을 작성했다. [관찰성 개선 plan](observability-improvements.md)이 승인됐다(2026-12-16). 서버 오류 기록 보강(PR-A, 오류 종류·코드만 기록)은 12월 17일 main에 병합돼 운영 배포됐고, 운영 화면 소규모 개선(PR-B)은 12월 22일 main에 병합돼 운영 배포됐고 로컬 화면 확인도 마쳤다.
- 12월 22일 운영 기준 결정: UptimeRobot 무료 감시, 첫 대응 1시간/4시간/2영업일, Sentry 무료(EU), 암호화 외부 백업, 실판매 전 Vercel Pro·Supabase Pro 전환, 기록 보존 임시 기준. 상세와 조건은 [runbook](operations-runbook.md#운영-기준-결정-2026-12-22-사용자-결정). 결정 대기는 예약 만료 job scheduler만 남았다.
- 12월 23일 [외부 백업 plan](offsite-backup.md)이 승인됐고 Phase 1(합성 데이터 흐름)을 비공개 저장소에서 마쳤다. 실제 백업은 아직 없으며 Phase 2는 대표 가입 뒤 시작한다.
- 12월 1일 `3cb5aa4` 운영 배포 증빙이 main에 병합되지 않은 원격 branch `docs/archive-commerce-production-evidence-20261202`에만 있다. main으로 들일지 결정이 필요하다.
- 이번 점검은 운영 DB·Vercel·외부 서비스를 조회하거나 변경하지 않았다.

## 12월 1일 신규3개 migration transaction 보호 — 로컬 검증

- 신규3파일에 BEGIN/COMMIT, SET LOCAL lock_timeout5초·statement_timeout30초를 추가했다. 기존 SQL 본문과 적용19개 파일은 보존했다.
- 최신 운영 백업의 별도 PG17.12 복제본에서 실제 Prisma7.10.1 정상 적용, 파일별 고의 실패3건·잠금 timeout3건의 rollback 및 기존 데이터 보존을 검증했다. 성공22개/신규4테이블RLS·schema parity, 실패 후 재시도 차단도 확인했다.
- 전체 비DB1210개·별도 합성DB 통합42개, 타입·lint(오류0/기존경고3)·Webpack build58/58 통과. 기본 Turbopack은 포트 바인딩 EPERM 환경 제한이다. 이후 PR #78 원격 CI #103(migration/status/parity·타입/lint·Turbopack build58/58·1255 tests/26 skipped)이 통과해 main `0c0a85e`로 병합했다.
- 파일 단위 보호이며 이전 파일까지 배치 rollback하지 않는다. 실패 시 unfinished history가 남아 별도 복구 확인이 필요하다. [검증·제한](../../evidence/migration-transactions-2026-12-01/verification.md).
- 판매 차단·운영 DB 미적용 유지. 변경 PR/CI는 PR #78로 끝났고, 남은 것은 별도 운영 적용 계획·승인이다.

## 12월 1일 최신 운영 public 백업·격리 복원 — 완료

- 21:54:34 GST 운영 READ ONLY snapshot을 다운로드·암호화하고 별도 PG17.12/55441 DB에 복원했다. 30테이블78행과 원본 migration19건·행 해시·구조8종이 일치하며 독립 연결 재검증도 통과했다.
- auth/storage 파일·플랫폼/role/ACL 전체 복구 및 off-site·보존 정책은 남는다. [백업·복원 증빙과 비공개 보관 범위](../../evidence/production-backup-restore-2026-12-01/verification.md).
- 판매 차단 유지. 운영 migration·기존 데이터·환경값을 변경하지 않았다. 후속 로컬 transaction 보호·복원본 리허설은 위 항목에서 완료했고 PR/원격 CI는 PR #78로 끝났다. 운영 승인이 남는다.

## 12월 1일 운영 migration 사전 점검 — 적용 보류

- main3cb5aa4/PR77은 병합·운영 배포·도메인/smoke 확인 완료다. 증빙은 main에 병합되지 않은 원격 보관 branch `docs/archive-commerce-production-evidence-20261202`의 `evidence/commerce-production-2026-12-01/verification.md`에 있다. 아래 PR 준비 기록은 이전 단계다.
- 운영 PG17.6·19개 이력 정상, 신규3개 미적용. public 구조502정의와 부가 policy/trigger/function 지문은 기존19개 기준과 일치했다. checksum2개는CRLF 차이로 설명됐다.
- **P0 차단:** 현재 Free 플랜의 사용자 scheduled backup/PITR 없음. 최신 운영 public 백업 격리 복원은 완료했지만 전체 플랫폼 DR 검증은 미완료. 보호 전 SQL의 부분 적용 위험은 후속 transaction 보호로 로컬 검증했고 PR/CI는 PR #78로 끝났다. 운영 복구 계획과 승인이 남는다.
- 합성 PG17.12 백업/복원·새3개 적용·기존29테이블 행보존·보호후보 rollback은 통과했다. 운영 데이터 복원 증거를 대신하지 않는다.
- 판매/schema 플래그는 기본 닫힘 유지. 운영 migration·환경값·상품/재고/주문은 변경하지 않았다. [점검 보고서와 다음 순서](commerce-migration-preflight-2026-12-01.md).

## 12월 1일 판매 기반 묶음 PR 준비

- 배송주소·예약·결제 기반·관리자 대조 변경과 검증 증빙을 묶는다. [릴리스 계약/운영 전환 순서](commerce-foundation-release-2026-12-01.md).
- COMMERCE_SCHEMA_READY 기본false로 기존 주문내역의 이전 스키마 호환성을 유지한다. 신규 schema API는 준비 전503, 판매 허용은 별도 기본false다.
- 기존 CI 테스트 단계에서 PostgreSQL16 신규 통합36개를 포함해 순차 검증한다. 원격 CI 성공 후 main 병합하며 운영 migration/판매 활성화와 배포 결과 검증은 별도다.

## 12월 1일 관리자 결제 검토·대조 이력 — 로컬 구현

- `/admin/payments`에 불일치·지연 성공 검토 큐, 상태 필터·검색·페이지 이동, 상세 이벤트·대조 이력을 추가했다.
- 전용 비밀번호/Google step-up 후 담당자·메모·참조와 당시 상태 snapshot을 append-only 이력으로 저장한다. 기존 benefits proof와 결제 검토 scope는 격리한다.
- 대조 기록은 결제 확정/환불/출고 승인이 아니며 주문·금융 상태·재고를 변경하지 않는다. 중복 저장 방지, stale409, 새로운 불일치 이벤트 재개방을 적용했다.
- [운영 계약](payment-review-operations.md), [검증 증빙](../../evidence/payment-review-2026-12-01/verification.md). 새 migration 포함 로컬 구현이며 운영 미반영이다.
- **다음:** PSP/사업자·정산·세금 정책 확정 후 실제 adapter와 sandbox E2E; 그동안 출고/CS·반품/환불 기록과 담당 절차를 설계할 수 있다. 자동 환불·지연 성공 수동해결·운영 알림은 아직 없다.

## 12월 1일 공통 결제 구조 — 로컬 구현

- 사용자 결정: **결제사 미정, 공통 구조부터 진행**. PSP 계정/SDK·결제 세션·공개 webhook·실결제는 연결하지 않았다.
- PaymentAttempt/PaymentEvent 원장, 주문당 단일 시도, 서버 AED→minor unit snapshot, 이벤트 중복/역순·금액/통화/결제ID·주문 일치 검증을 구현했다. 신규 테이블 RLS·삭제 방지 FK를 포함한다.
- 내부의 검증된 성공은 PAID/COMMITTED로 원자 확정하고 추가 재고 차감을 하지 않는다. 최종 실패/취소는 예약을 한 번만 반환한다. 늦은 성공·불일치는 자동 복구 없이 검토 대상으로 남긴다.
- 본인 결제 상태 조회와 한/영 주문내역 표시를 추가했다. 실제 결제 생성 API는503으로 닫혀 있고 브라우저의 성공 주장은 처리하지 않는다. 구매 인증 리뷰는 PAID 주문만 인정한다.
- [공통 결제 계약/제한](payment-foundation.md), [검증 증빙](../../evidence/payment-foundation-2026-12-01/verification.md). 운영 migration·배포·설정 변경은 하지 않았다.
- **다음 P0:** 결제사/사업자/정산·세금 정책 확정 후 adapter·raw webhook 검증·sandbox E2E. 관리자 결제 검토 큐·대조 감사는 위 후속 로컬 구현을 따른다. 다음 병행 가능한 작업은 출고/취소·환불 운영 설계다. 실제 환불/확정은 PSP 연결 후 검증한다.

## 12월 1일 배송주소·중복 주문·재고 예약 — 로컬 구현

- checkout에서 UAE 수령인·전화·에미리트·상세주소를 검증하고 주문 당시 snapshot으로 저장한다. 주문내역에 주소·예약 기한을 표시한다.
- 필수 사용자별 멱등성 key·요청 hash·동시 충돌 재시도로 중복 예약을 막는다. 같은key/다른payload409, 브라우저는 주소 원문 없이 계정별 재시도 key를 보존한다.
- 신규 주문은 ACTIVE 예약 원장과 함께 판매 가능 재고를 차감한다. 본인 미결제 취소·보호된 만료 작업은 원자적으로 한 번만 반환한다. 기존 주문NONE·결제된 주문은 자동 반환하지 않는다.
- **운영 대기:** migration·예약TTL·작업secret·정기 실행 scheduler와 알림. 운영 변경은 하지 않았고 주문 gate는 기본 닫힘이다. 결제/실패 이벤트·환불/출고 구현 완료가 아니다.
- [기술·운영 계약](order-reservation-operations.md), [검증 증빙](../../evidence/order-reservations-2026-12-01/verification.md).
- **다음:** PSP/사업자·정산·세금 정책 확정 후 결제 어댑터·이벤트 원장·서버 확정/지연성공 경쟁 구현. 그동안 외부 가입/메일/Storage·실기기 검증과 실재고 자료 확보를 진행한다.

## 12월 1일 출시 준비 — 주문 보호와 판매 흐름 설계

- [전체 출시 조사: 33개 작업](../research/launch-readiness-2026-12-01.md)에서 비거래 베타와 실제 판매 MVP의 gate를 분리했다. 재고 입력만으로 판매 준비가 끝나는 것은 아니다.
- **로컬 구현:** `COMMERCE_ORDERS_ENABLED`가 정확히 `true`일 때만 주문 POST를 허용한다. 기본 차단은 인증 다음, body 파싱·DB 접근·재고 차감 이전이다. 비로그인401·기존 주문내역 조회는 유지한다. 한/영 차단 안내와 장바구니 보존을 추가했다. 운영 배포/설정 변경은 아직 하지 않았다.
- [주문·결제·재고 예약 구현 계약](commerce-launch-contract.md)에 주소 snapshot, 영속 멱등성, 예약 만료/지연 결제 경쟁, PSP 이벤트, 출고·취소·환불·invoice의 구현 순서와 검증 기준을 작성했다. 결제사 선정/결제 구현/migration 완료를 의미하지 않는다.
- **후속 결과:** 배송주소·멱등성·예약/반환은 위 로컬 구현 섹션을 따른다. 다음 PSP 연동 전 사업자/PSP/정산·세금 정책 확정 필요.
- **사업자 입력 P0:** 판매 법인·관할/라이선스·법률 문안, 실제 판매 SKU/재고, 지원 배송지역·반품주소, 결제수단·출고/CS 담당·비용한도. Vercel 상업 이용 허용 플랜과 Supabase 가용성/백업도 확인한다.
- 현재 PENDING 즉시 차감에는 만료/반환·결제 확정이 없다. 운영 gate를 열거나 실재고를 넣고 실제 주문 QA를 시작하기 전에 해당 흐름과 승인된 QA 정리 절차를 준비한다. 기존11/30 재고 입력 양식은 계속 사용한다.
- 빌드 확인 중 발견한 기존 가입 UI의 서버 crypto import를 browser-safe 상수 모듈로 분리했다. 보안 난수 생성은 유지한다.
- [로컬 검증 증빙](../../evidence/commerce-launch-gate-2026-12-01/verification.md). 문서 PR/도메인 확인을 반복하는 대신 거래 기능과 공개 전 연동 검증을 우선한다.

## 11월 30일 운영 상품·재고 점검 — 구매 QA 선행 조건 확인

- 운영 Supabase main PRODUCTION을 SELECT/READ ONLY로 직접 조회했다. 상품9개 모두 활성, 옵션40개 모두 재고0, 수동품절0개, 재고조정 이력0건으로 **현재 구매 가능한 상품·옵션은 없다**.
- 기존 상품 옵션을 재고0으로 초기화하는 migration 정책과 운영 옵션의 동일한 생성·수정 시각이 일치한다. 실재고 미입력 상태가 유지된 것으로 판단하며 실제 창고 재고 부재나 판매 소진으로 단정하지 않는다.
- [실재고 입력 자료 양식(40옵션)](production-stock-input-2026-11-30.md)을 준비했다.
- **재고 입력 선행 조건:** 판매 담당자가 상품·색상·사이즈별 실재고를 확인하고, 정확한 대상·수량·사유의 운영 입력을 승인해야 한다. 12/1 조사에서 결제·예약/반환 미구현을 추가 확인했으므로 실제 거래 QA 전에 해당 흐름도 준비한다. 로컬 시연 재고를 운영에 복사하지 않는다.
- 운영 구매 QA에는 승인된 계정·옵션·소모 수량, PENDING 주문 생성·재고 차감과 사후 정리 범위가 필요하다. 유료배송/무료배송 확인용으로 AED500 미만·이상 상품을 각각 선정한다. 실결제는 별도다.
- 이번에는 운영 상품·옵션·재고·주문·계정을 변경하지 않았고 주문 QA도 실행하지 않았다. [조회·옵션별 결과와 QA 조건](../../evidence/production-inventory-2026-11-30/verification.md).

## 11월 30일 배송비 정책 — 운영 반영 완료

- 사용자 확정으로 **배송비 AED 30 / 상품 합계 AED 500 이상 무료**를 적용했다. 장바구니·checkout·주문 서버 계산과 한·영 안내를 공통 정책으로 통합했다. 과거 AED 3,000/50,000 정책 대기는 해소됐다.
- 499/500/501 경계·서버 가격 재계산과 실제 DB 저장 검증 포함 전체 1036 tests, 별도 DB 통합6개·타입/lint·build63/63 통과. [로컬 증빙](../../evidence/shipping-policy-2026-11-30/verification.md). PR #74 CI 통과 후 main `767b0d8`로 병합했다.
- Vercel 배포 `dpl_Gnn4nhKDSfcFZvSQfmEvGhzEMLGS`의 소스 SHA·Ready / Latest / Production / Current와 `potata.vercel.app` 할당을 직접 확인했다. 운영 smoke **7/7 PASS**, 22:38:12 Asia/Dubai no-cache DB health **200 / ok**. [최종 운영 증빙](../../evidence/shipping-release-2026-11-30/verification.md).
- 다음은 실제 상품 콘텐츠 원본 확보와 외부 연동·실기기 QA다. 운영 상품9는 품절이라 실제 담기 후 배송비 표시는 미검증이며 계산 경계는 로컬 UI·서버·DB 테스트로 확인했다. 아래 이전 정책 값은 당시 이력이다.

## 11월 29일 비회원 장바구니 이관 — 운영 반영 완료

- 로그인 시 guest 항목을 계정 cart에 한 번 병합하며, 계정 소유권·실패 후 재시도·로그아웃 격리와 서버 재고 제한을 적용했다.
- 실제 비회원 담기/새로고침/로그인/checkout 유지/로그아웃 격리와 전체 1022 tests·타입/lint·build 63/63·local smoke 7/7 통과. [증빙](../../evidence/guest-cart-transfer-2026-11-29/verification.md).
- PR #73 main `a1f0d80` 운영 반영과 도메인 대조·smoke 7/7 완료. [운영 증빙](../../evidence/guest-cart-release-2026-11-29/verification.md). 배송비 결정도 위 11월 30일 작업으로 완료됐고 실제 상품 원본·외부 연동 QA는 남아 있다.

## 11월 29일 상품 콘텐츠·구매 QA

- 로컬 9상품 모두 한/영 설명·실측 누락. 대표 이미지 9개 HTTP 200, legacy fallback 정상. 실제 문안·실측·이미지 권한·판매 재고 원본 확보 후 입력한다.
- 반복 담기/장바구니 재고 상한과 로그인 후 checkout 복귀 유실을 수정했다. 전체 1007 tests·관리자 DB 통합 11 tests·타입/lint·build 63/63·local smoke 7/7 통과. 로컬 실제 로그인·주문 생성·재고 차감·관리자 누락 조회를 확인하고 QA 데이터를 정리했다.
- 비회원 cart 로그인 이관 정책, 배송비 AED 3,000 정책 확정은 후속 작업이다. [QA 증빙](../../evidence/catalog-qa-2026-11-29/verification.md). 운영 반영은 아직 하지 않았다.

## 11월 29일 운영 DB 복구·재배포 완료

- PR #70 main `f95c1db`의 원격 CI가 통과했다. Node22/Linux/PostgreSQL16에서 tests 1004 PASS·26 guarded skips와 build 54페이지 생성을 확인했다. 로컬 998 tests·별도 DB 32 tests·build 63페이지와 환경별 수치를 구분한다.
- 운영 런타임의 tenant/user not found 오류와 Supabase 복원 중 오프라인 상태를 확인했다. 코드·환경변수·비밀번호 변경 없이 복원 후 health가 503 → 200으로 회복돼 복원 상태와 관련된 장애로 판단한다.
- 사용자 인증 후 Production 재배포 `dpl_A6ZHigva3dvc5ncyTtryL8RXGE3K`가 Ready / Current이며 최신 main과 `potata.vercel.app` 할당을 확인했다.
- 2026-11-29 21:25 Asia/Dubai 기준 배포 후 운영 smoke **7/7 PASS**, DB health **200 / ok**. 실제 로그인·주문·메일·Storage·AI 전체 검증이나 공개 출시 승인을 뜻하지 않는다.
- [운영 복구·재배포 증빙](../../evidence/production-smoke-2026-11-29/recovery.md). 다음은 실제 상품 콘텐츠 확충, 남은 실사용·외부 연동 QA, 공개 출시 조건 확정이다.

## 11월 29일 Prisma 7 잔여 보안 수정 완료

- 사용자 승인으로 Prisma/Client/pg adapter 7.10.1 전환과 config 경로 Effect 3.22.5 override를 적용했다. 전체·production npm 감사 모두 **0건**이며 아래 첫 업데이트의 high 4건 대기는 해소됐다.
- CLI URL/seed를 prisma.config.ts로 이동하고 ESM·CI 명령을 맞췄다. 새 adapter의 비UTC timestamp 회귀를 UTC 연결 세션으로 해결했다. 모델·migration SQL·운영 DB는 변경하지 않았다.
- 전체 998 tests·실DB 통합 전체 32 tests·타입/lint(0 errors, 기존 경고 3)·build 63/63·production local smoke 7/7 PASS. 기존 public 30개 테이블 행 수/지문 동일, 빈 로컬 DB의 19개 migration/seed도 검증했다.
- 운영 재배포·DB health는 위 최신 기록에서 확인했다. TLS 설정 세부 대조·서버리스 부하/연결 수, 실제 외부 연동·실기기/로그인 QA는 남아 있다. [Prisma 7 검증 기록](../../evidence/prisma7-upgrade-2026-11-29/verification.md) 참조.

## 11월 29일 첫 로컬 보안 업데이트 (Prisma 전환 전)

- 사용자 승인으로 Next/eslint-config-next 16.4.6, Vitest 4.1.12와 기존 범위 내 전이 보안 수정을 적용했다. npm 감사는 이번 변경 전 21건(critical 1 포함) → high 4건으로 감소했다.
- Node 26 storage 테스트 충돌을 setup에서 분리하고 기존 동기화 effect의 새 lint 진단은 해당 위치에만 설명·예외를 추가했다. 전체 998 tests·DB 통합 21 tests·TypeScript·lint(0 errors/기존 경고 3)·build 63/63·production local smoke 7/7 PASS.
- 남은 4 high는 Prisma CLI/config의 deepmerge-ts·effect 경로다. 별도 Prisma 7 호환성 작업이 남아 있으며 운영 배포·실기기/외부 연동 검증은 이번에 수행하지 않았다. 상세와 원본: [보안 검증](../../evidence/security-update-2026-11-29/verification.md).

## 현재 결론

Potata는 **고객 English/한국어 전환·언어별 상품 설명·브랜드 가격 정정과 For You 탐색 개선까지 운영에 반영된 상태**다. 10월 17일 설명 컬럼·공유 rate-limit 테이블을 기존 데이터 보존 검증 후 운영에 적용했고, 10월 20일 상품 자동 갱신과 모바일 Try-On 보완을 배포했다. 이후 관리자 운영 개선은 현재 main 코드에 포함됐으며, 11월 8일 인계에는 11월 3일 운영 상품 정리·Ready 확인 기록이 있다. 공개 가입 제한과 승인된 본인 계정 예외는 유지한다. 다음은 로드맵 #11 운영 관찰성(P1 / 공개 전), 실제 상품 콘텐츠 확충, 남은 실사용 QA, 공개 출시 조건 확인 순서다. 실제 판매·결제·법률 문서 승인·발신 도메인 인증은 대기 중이다.

| 영역 | 상태 | 현재 의미 |
| --- | --- | --- |
| 고객 쇼핑 경험 | 완료 | 상품 탐색, 검색, 장바구니, OOTD·리뷰·Q&A 사용 가능. 주문 생성은 `COMMERCE_ORDERS_ENABLED`·`COMMERCE_SCHEMA_READY` 기본 닫힘이며 운영 옵션은 11월 30일 조회 기준 모두 재고 0 |
| 소셜·개인 영역 | 완료 | 팔로우, 댓글·좋아요·팔로우 알림, My Posts, 알림 배지 사용 가능 |
| 상품·재고 운영 | 완료 | 관리자 상품 등록·수정·판매 중지, 옵션 재고·수동 품절·재고 조정 이력 사용 가능 |
| 혜택 운영 | Pilot 완료 | 쿠폰 캠페인·발급·포인트 기록은 가능하나 checkout에는 아직 적용하지 않음 |
| 실제 결제·매출 분석 | 보류 | 결제사·환불·정산 정책 및 실거래 시작 전까지 연결하지 않음 |
| 고객 UI 언어 | 운영 반영 완료 | Footer English/한국어, 고객 문구·언어 선택·입력 유지; 관리자·원문 콘텐츠·법률 전문 제외 |
| 상품 언어별 설명 | 운영 반영 완료 | nullable descriptionKo/descriptionEn 추가, 선택 언어 → 다른 언어 → 기존 원문 표시. 기존 description 보존 |
| For You 발견 피드 | 운영 반영 완료 | 일반 격자/전체 화면 세로 몰입 전환, 실제 브랜드 카드, 기본 커서, 위치를 보존하는 상품 갱신 |
| 고객 상품 자동 갱신 | 운영 반영 완료 | 실제 상품 소비 10개 route, visible·online에서 60초 안전 갱신; 편집·생성 중에는 보류 |
| 최근 관리자 개선 | 운영 반영 완료 | 해당 코드를 포함한 f95c1db 운영 배포 확인. 개별 관리자 기능의 실로그인 QA는 별도 |
| 운영 배포 | 12월 1일 배포 확인(증빙은 main 미병합 보관 branch) | 3cb5aa4 / `dpl_BLyRjyjD33g7bz6EsQYvceRosH9g` Production Current Ready, smoke 7/7·DB health 200(`docs/archive-commerce-production-evidence-20261202`). main에 든 최신 증빙은 767b0d8 / `dpl_Gnn4nhKDSfcFZvSQfmEvGhzEMLGS`(11월 30일). 0c0a85e 반영은 미검증(실행 코드 변경 없음) |

### 11월 8일 최신화 요약

- 최근 코드에는 관리자 작업 홈, 대표 사진 업로드·교체, 설명·이미지 누락 관리, 상품 일괄 노출 변경, 계정별 브라우저 저장 보기, 재고 DB 필터·25개 페이지 조회가 포함돼 있다. 아래 최근 관리자 개선 표에 각 검증 기록을 연결했다.
- [최신 인계](handoff-2026-11-08.md)는 11월 3일 승인된 운영 상품 2개·옵션 19개 정리 후 9상품/40옵션 및 Vercel Ready 확인을 기록한다. 삭제를 재실행하지 않으며 과거 11상품/59옵션 보존 기록과 시점을 구분한다.
- 이번 컴퓨터에서는 운영과 별개인 새 개발 DB에 19개 migration·seed 9상품·시연 옵션 40개를 준비했다. TypeScript·998 tests·build 63/63·로컬 smoke 7/7을 확인했다. [이번 검증 범위](../../evidence/local-setup-2026-11-08/verification.md)를 따르며 외부 연동·로그인 E2E·실기기 검증 완료로 확대하지 않는다.
- For You는 현재 상품의 등록일 중심 발견 피드다. 소셜 기능 완료를 개인화 추천 알고리즘 완료로 해석하지 않는다.

### 지금부터의 우선순위

| 순서 | 중요도 | 작업 | 완료 기준·안전 경계 |
| --- | --- | --- | --- |
| 1 | P2 / Medium | 실제 상품 콘텐츠 확충 | 기존 관리자 등록 사용. 소유·사용 허가 이미지, 한/영 설명, 실제 가격·옵션 재고 준비. 첫 운영 목표 30~50개 권장, 강제 완료 조건 아님 |
| 2 | P1 / High | 남은 실사용 QA | 실제 휴대폰 Safari/Android, 인증된 찜, OOTD 작성 초안·페이지 왕복을 별도 검증. 현재 Chromium 증거로 대체하지 않음 |
| 3 | P1 / High | 공개 출시 gate 확인 | 법률 문서·운영 연락처·실재고·공유 rate-limit 운영 설정·관찰성·인증 흐름 확인. 공개 가입 제한은 승인 전 유지 |
| 4 | P1 / High / 외부 대기 | 고객 발송·운영 외부 설정 | 발신 도메인 인증과 전달성 검증 등 구매·외부 결정이 필요한 항목은 후순위로 두되 공개 발송 전 완료 |
| 5 | P3 / Deferred | 판매 기능 연결 | 결제·쿠폰/포인트 사용·매출 분석은 상품·물량·정책 확정 후 별도 승인 |

추가 검토: 설치 감사가 보고한 의존성 취약점의 실제 영향 분석과 배송비 정책 확인을 백로그에 추가했다. 기존 상품 콘텐츠·QA 우선순위는 유지하며, 공개 전 의존성 분석 결과를 확인하고 실제 판매 전 배송비 정책을 확정한다.

**완료와 대기의 구분**: 번역·설명·가격 정정의 운영 migration·배포는 이미 완료됐다. 자동 반영 기능도 배포됐으므로 For You용 별도 상품 등록은 필요 없다. 이번 로드맵 최신화는 문서 작업이며 새 운영 변경·커밋·푸시·배포를 실행하지 않는다.

---

## 완료된 제품 기능

### P0 — 인증과 기본 실행 환경

- 이메일 가입, 인증 코드 검증, Credentials 로그인과 Google OAuth를 제공한다.
- 로컬 PostgreSQL·Prisma baseline과 개발용 환경 변수로 홈·세션·가입→인증→로그인 흐름을 검증했다.
- 개발 환경에서는 이메일 preview 경로를 쓸 수 있고, production에서는 발신자·Resend 설정이 없으면 안전하게 실패한다.
- `DATABASE_URL`, `DIRECT_URL`, `NEXTAUTH_SECRET` 같은 필수 설정이 없을 때의 오류 원인을 확인했고 로컬 개발 환경은 준비됐다.

### P1 — 상품 카탈로그와 고객 쇼핑 경험

- 상품은 DB 기반 카탈로그로 조회하며 Shop, Search, Brands, Ranking, For You, 상품 상세에서 공통 데이터를 사용한다.
- 상품 상세에는 옵션 선택, 찜, 장바구니, 링크 복사, 리뷰, Q&A, Size Guide 계약이 있다.
- Size Guide UI·검증·관리자 입력 경로는 준비됐지만, 권위 있는 상품별 실측 데이터가 아직 없어 치수 안내 버튼은 데이터가 있는 상품에만 보이도록 했다.
- 장바구니와 찜, 최근 본 상품은 로그인 사용자 기준으로 저장된다.
- checkout은 서버 가격을 다시 계산해 `PENDING` 주문을 생성한다. 실제 결제 완료로 가장하거나 매출을 계산하지 않는다.
- 공통 Footer에서 English/한국어를 선택하며 기본값은 English다. cookie와 최초 HTML lang을 맞추고 전환 시 URL·검색 조건·세션·장바구니·미저장 입력을 보존한다.
- 탐색·검색·추천·랭킹·브랜드, 마이페이지·설정·혜택·작성물·알림·공개 프로필, 장바구니·주문, 리뷰·Q&A·OOTD·AI Studio 및 로딩/오류 안내를 번역했다. 상품명·브랜드명·사용자 콘텐츠는 원문 유지, 관리자 UI는 번역 대상이 아니다.
- 관리자 상품 등록과 수정에서 한국어·영어 설명을 분리 입력한다. 빈 번역은 다른 언어로 대체하고 출처를 알리며, 기존 description은 언어를 추정하지 않고 원문으로 표시한다. 공식 법률 번역·이메일 템플릿·다국어 SEO는 이번 범위에서 제외한다.

#### For You 일반 보기·몰입 보기와 브랜드 발견

- 일반 격자와 전체 화면 세로 native scroll/snap 몰입 보기를 전환한다. 상품별 사진·현재 상품·카테고리·언어를 유지하며 일반 보기·상세 왕복을 지원한다.
- 몰입 안에서도 언어 선택·Footer·상세·찜·링크 복사에 접근한다. 나가기·Escape·페이지 이동 때 배경 스크롤과 포커스를 복원한다.
- 실제 활성 상품 2개 이상이 있는 브랜드만 6상품 간격의 카드 후보가 된다. 몰입에만 삽입하며 일반 격자는 상품 목록을 유지한다. 기존 브랜드명 검색을 재사용하고 가짜 로고·광고·개인화 주장을 넣지 않는다.
- 관심 없음은 탭 세션에서 카드만 숨기고 다른 브랜드로 같은 슬롯을 채우지 않는다. 상품을 복제해 무한 반복하지 않으며 마지막에는 종료와 선택적 이어보기를 제공한다.
- 커스텀 커서와 전역 숨김을 제거하고 기본 시스템 커서를 사용한다. PC 몰입 보기에서도 기본 커서를 유지한다.
- 근거: [몰입 보기·실DB 검증](../../evidence/reels-immersive/verification.md), [브랜드 카드 검증](../../evidence/brand-discovery-cards/verification.md), 기본 커서 커밋 `9531ef4`.

#### 전체 고객 상품 자동 갱신 — 2026-10-20 배포 완료

- 대상은 `/`, `/shop`, `/brands`, `/ranking`, `/for-you`, `/liked`, `/search`, `/try-on`, `/what-to-wear`, `/product/[id]`다. 정적 `/category`에는 중복 기능을 만들지 않는다.
- 공통 갱신기는 visible·online에서 60초 주기로 기존 DB health를 먼저 확인하고 `router.refresh`한다. 첫 진입 중복 요청·겹친 갱신을 막고 복귀에도 같은 throttle을 적용한다. 즉시 push형 실시간이나 무조건 60초 반영을 보장하지 않는다.
- 열린 form·OOTD 작성·Try-On 생성·장바구니·직접 변경한 상품 옵션/수량 초안은 갱신을 보류한다. admin·인증·온보딩·설정·checkout 등은 대상에서 제외한다.
- 기존 등록·수정·재고 조정 성공 시 공통 상품 캐시를 즉시 만료한다. 새 DB·등록 API·Realtime 구독을 만들지 않는다.
- For You 새 진입은 최신 등록순이다. 열린 세션은 기존 순서·상품/사진·브랜드 위치를 유지하고 신규 상품을 뒤에 추가한다. 현재 상품이 사라지면 다음 → 이전 → 빈 상태로 이동하며 End에서는 이어보기 클릭 전 자동 이동하지 않는다.
- 다른 화면의 기존 정렬·검색어·필터·보기 개수는 유지한다. 장바구니 snapshot은 자동으로 덮어쓰지 않고 최종 주문 시 서버가 재계산한다. 제거된 옵션은 다른 옵션으로 자동 교체하지 않고 구매를 차단한다.
- health 성공 직후 실제 화면 조회 사이의 장애까지 완전히 막는다는 보장은 없다. 실제 Safari·인증된 찜 전체 조합·OOTD live 작성 왕복·실유료 AI 품질은 아래 후속 QA로 남긴다.
- 근거: [확장 계획](../../plans/for-you-catalog-growth.md), [최종 검증](../../evidence/for-you-catalog-refresh/verification.md), [모바일·Try-On QA](../../evidence/for-you-catalog-refresh/qa.md).

### P2 — 콘텐츠·소셜·개인 영역

- OOTD 게시물 업로드, 상품 태그, 좋아요, 본인 삭제, 피드 필터를 제공한다.
- OOTD 댓글과 댓글·좋아요 알림을 제공하며, 본인에게는 알림을 만들지 않는다.
- 팔로우·언팔로우와 공개 프로필을 제공하고, 팔로우 알림은 중복 없이 생성·정리된다.
- Navbar에는 읽지 않은 알림 수를 표시하고, 알림 전체 읽음 후 즉시 갱신한다.
- `/mypage/posts`에서 본인이 작성한 OOTD·리뷰·Q&A를 탭으로 모아보고 수정·삭제할 수 있다.
- `/mypage`는 계정·주문·혜택 진입 중심으로 유지하고, 작성물 관리는 My Posts로 분리했다.
- 신규 온보딩과 Settings에서 프로필 사진을 업로드·교체·삭제할 수 있다. 전용 Supabase public bucket 연결, 실제 업로드·교체, DB 단일 URL 유지, 이전 파일 정리와 세션 즉시 반영까지 검증했다.
- 약관·개인정보·마케팅 전문은 온보딩 화면을 벗어나지 않는 modal과 공유 문서 페이지를 함께 제공하며, 법률 검토 전 `DRAFT / NOT FOR PRODUCTION` 및 Arabic·법인 정보 확정 대기 상태를 동일하게 표시한다.

### P3 — 쿠폰·포인트 Pilot

- 관리자는 할인율, 최소 주문 금액, 최대 할인 금액, 전체/브랜드 범위, 만료일, 감사 사유가 있는 쿠폰 캠페인을 만들 수 있다.
- 캠페인은 한 사용자 또는 서버 기준 전체 대상에게 발급할 수 있으며, 중복 발급·재시도·동시 요청을 안전하게 처리한다.
- 관리자는 캠페인 비활성화·쿠폰 회수·포인트 지급·회수를 기록으로 남긴다.
- 사용자는 My Page에서 본인 쿠폰과 포인트 원장을 조회한다.
- Google 전용 관리자는 새 Google 인증을 통한 step-up을 사용하고, Credentials 관리자는 비밀번호 재인증을 사용한다.
- 아직 coupon redemption, point spending, 주문 합계 변경, 결제 연결은 없다. 최소 주문 금액도 저장·표시만 하며 checkout에는 적용하지 않는다.

### P4 — 관리자 상품·재고 운영

#### 상품 카탈로그 관리

- `/admin/products`에서 등록 상품을 검색하고 수정하거나 판매 중지·재노출할 수 있다.
- 일반 관리자 UI에는 상품 영구 삭제를 제공하지 않으며 과거 주문·콘텐츠 참조 보존을 위해 비활성화를 사용한다. 11월 3일 별도 승인된 운영 데이터 정리는 이 UI 기능과 구분한다.
- 비활성 상품은 고객 목록·검색·직접 주소에서 숨긴다.
- 새 상품 등록 시 색상·사이즈 조합마다 재고 수량을 입력할 수 있고, 비어 있으면 기본 재고를 적용한다.

#### 옵션 재고와 품절 규칙

| 상태 | 규칙 | 고객 화면 |
| --- | --- | --- |
| 판매 중 | 상품 활성 + 옵션 재고 1 이상 + 수동 품절 아님 | 선택·장바구니·주문 가능 |
| 자동 품절 | 옵션 재고 0 | 해당 옵션 구매 차단 |
| 수동 품절 | 재고가 남아 있어도 관리자가 직접 품절 처리 | 해당 옵션 구매 차단 |
| 전체 품절 | 모든 옵션이 자동 또는 수동 품절 | 상품은 보이되 구매 불가 |
| 판매 중지 | 관리자가 상품을 비활성화 | 고객 카탈로그와 직접 주소에서 숨김 |

- 장바구니와 주문 생성은 서버에서 옵션 재고·수동 품절·상품 활성 상태를 다시 검증한다.
- 동시 주문과 재고 변경에서도 재고가 음수가 되지 않도록 원자적 조건부 차감을 사용한다.
- 로컬 기존 상품 옵션은 개발용 초기 재고가 적용되어 판매 가능 상태로 검증됐다.

#### 재고 조정 이력

- 재고를 절대값으로 덮어쓰지 않고, 입고·정정·폐기라는 signed delta로만 조정한다.
- 모든 관리자 조정은 실행자, 사유, 변경 전후 수량, 요청 fingerprint를 append-only 이력에 남긴다.
- 같은 요청의 재시도는 한 번만 적용되고, 같은 키를 다른 요청에 쓰면 거절된다.
- `/admin/inventory`에서 상품·브랜드 검색, 전체·저재고·품절·수동 품절 필터, 페이지네이션, 옵션별 이력 보기와 더 보기를 제공한다.
- 이력은 카드가 펼쳐질 때만 불러오며, 폐기 선택 시 음수 수량을 기본으로 제안하고 오류는 입력 가까이에 표시한다.

#### 운영자 대시보드

- `/admin`은 상품, 재고, 쿠폰·포인트를 하나로 연결하는 관리자 전용 홈이다.
- 실제 DB 근거가 있는 전체·판매 중·판매 중지 상품, 판매 가능·전체 품절 상품, 저재고·재고 0·수동 품절 옵션, 활성 캠페인, 미답변 Q&A 수만 표시한다.
- 총매출·순매출·판매량·누적 판매량·평균 주문 금액·상품/브랜드/카테고리 순위·환불·전환율은 결제 확정·환불·원가·웹 분석 데이터가 생긴 뒤 연결하는 자리만 마련했다. 가짜 숫자나 `PENDING` 주문 합계는 표시하지 않는다.

#### 상품 이미지 현황

- 재고 카드에는 대표 상품 사진 영역, 상품명, 브랜드, 옵션, 재고 상태가 함께 보인다.
- 과거 검증에서 일부 상품의 외부 이미지 주소가 로드되지 않아 `이미지 없음` 대체 표시를 확인했다. 현재 외부 URL 전체의 접근성은 이번에 재검증하지 않았다.
- 관리자 대표 사진 업로드·교체는 구현됐고 기존 기록에서 실제 업로드·저장·새로고침 유지까지 검증했다. 실제 상품에 사용할 사진 확보·교체는 운영 콘텐츠 작업이다. URL이 있다는 사실만으로 외부 사진 로드 성공을 판단하지 않는다. 근거: [사진 검증](../../evidence/admin-catalog-images/verification.md), [실제 업로드](../../evidence/admin-catalog-images/live-upload.md).

---

## 최근 관리자 개선 — 현재 코드에 포함

| 개선 | 구현 범위·한계 | 기존 검증 기록 |
| --- | --- | --- |
| 작업 중심 관리자 홈 | 고객 UI와 분리한 관리자 메뉴·바로가기·운영 이슈·오류 재시도 | [검증](../../evidence/admin-shell-task-home/verification.md) |
| 상품 목록·대표 사진 | 검색·필터·페이지 조회와 실제 업로드·교체 | [검증](../../evidence/admin-catalog-images/verification.md) |
| 누락 콘텐츠 관리 | 한국어·영어 설명·대표 사진 누락 필터·배지·운영 이슈 연결. 외부 URL 로드 여부는 검사하지 않음 | [검증](../../evidence/admin-missing-product-content/verification.md) |
| 상품 일괄 상태 변경 | 확인 창 후 판매 중지·재노출, 원자적 변경·취소·선택 초기화 | [검증](../../evidence/admin-bulk-product-status/verification.md) |
| 저장한 보기 | 적용된 검색·필터를 관리자 계정별 localStorage에 저장·불러오기·삭제. 기기 동기화·팀 공유 없음 | [검증](../../evidence/admin-saved-catalog-views/verification.md) |
| 재고 DB 페이지 조회 | 동일 where의 목록·count, 25개 페이지, 안정된 동률 정렬. 대규모 성능 benchmark는 미실행 | [검증](../../evidence/admin-inventory-db-pagination/verification.md) |

위 문서는 각 작업 당시의 자동·실DB·브라우저 검증과 당시 commit/push/deploy 미실행 경계를 기록한다. 해당 기능은 현재 Git 이력에 포함돼 있으며, 과거의 미커밋 표현을 현재 코드 누락으로 해석하지 않는다. 이번에는 운영 배포 SHA 대조나 인증 UI 검증을 재실행하지 않았다.

## 품질·보안 기준선

- Prisma migration은 baseline 이후 additive 방식으로 관리한다. 운영 DB에는 별도 승인 없이 migrate/resolve/db push를 실행하지 않는다.
- 관리자 페이지와 write API는 세션과 `ADMIN_EMAILS` 권한을 서버에서 다시 검증한다.
- 프로필 이미지 업로드는 실제 decode·단일-frame·해상도 검증과 canonical 재인코딩을 수행한다. 요청 제한(가입·재발송·로그인·조회수·AI 착용·프로필 사진)은 `RATE_LIMIT_STORE=db` 일 때 인스턴스 공유 DB 카운터로 동작한다([계획](shared-rate-limit.md)). RateLimitBucket 운영 migration은 10월 17일 완료했지만 당시 env 전환은 하지 않았다. 미설정 기본값은 인스턴스당 메모리 한도이므로 공개 전 실제 운영 설정 확인·필요한 별도 승인 전환을 release gate로 둔다.
- 쿠폰·포인트·재고 변경은 actor-bound idempotency, 감사 사유, transaction, 안전한 오류 반환을 사용한다.
- 로컬 기준 TypeScript, lint, Vitest, production build와 주요 desktop/mobile 브라우저 흐름을 반복 검증했다.
- 현재 프로젝트 전체에 기존 lint warning 3개가 남아 있으나 오류는 없다.

---

## 현재 대기·다음 결정

### 우선순위 기준

- **P0 — 차단 해소**: 핵심 가입·로그인·데이터 안전을 막는 문제. 다음 기능보다 먼저 해결한다.
- **P1 — 출시 필수**: 실제 사용자를 받거나 배포하기 전에 반드시 검증해야 한다.
- **P2 — 콘텐츠·운영 준비**: 공개 품질과 운영 효율을 높이지만 P0/P1을 막지는 않는다.
- **P3 — 판매 준비 후**: 실물 상품·정책·외부 provider가 확정된 뒤에만 시작한다.

### 실행 백로그

> 판매를 열기 전 필수 항목과 판매 뒤 보완 조건은 [판매 시작 체크리스트](sales-launch-checklist.md)가 단일 목록이다. 전 항목이 끝나기 전에는 주문 스위치를 켜지 않는다.

| 순서 | 우선순위 | 작업 | 중요한 이유 | 선행 조건·완료 기준 | 현재 상태 |
| --- | --- | --- | --- | --- | --- |
| 1 | **P0 / Critical** | 가입·온보딩 변경 안전하게 저장 | 이름·handle·동의·프로필 사진 변경이 커밋되지 않으면 유실·혼합 위험이 있다. | 임시 로그·스크린샷·로컬 비밀값 제외, diff·secret 검사, 현재 품질 기준 재확인 후 단일 커밋 | 완료 — 이 로드맵과 함께 저장 |
| 2 | **P0 / Critical** | Google 신규 계정 OAuth callback 검증 | 신규 Google 사용자가 callback에서 실패하면 가입 자체가 불가능하다. | Docker·기존 개발 DB 복구 후 `localhost`에서 다른 Google 계정 login → callback → `/onboarding/profile` 진입과 API 정상 응답 확인 | 완료 |
| 3 | **P0 / Critical** | 신규 가입 E2E | 개별 화면이 동작해도 실제 계정 생성·동의 저장·handle 선점이 한 흐름에서 검증되지 않으면 출시할 수 없다. | Google 신규 계정 흐름과 Email preview signup → verify → profile → session, 중복 handle·재시도·기존 사용자 검증 | 로컬 완료 — sandbox 실메일도 확인, 공개 가입은 법률 gate 유지 |
| 4 | **P1 / High** | 프로필 이미지 Storage 연결 | 사용자 사진이 Google 기본 이미지에 고정되지 않고 모든 화면에서 동일하게 보여야 한다. | 전용 public bucket, 새·기존 secret key 지원, upload → replace, DB 단일 URL, 이전 파일 정리, session refresh와 My Page 반영 확인 | 완료 |
| 5 | **P1 / High** | Resend 실메일 검증 | preview 성공만으로는 실제 가입 인증 메일의 전달성을 보장할 수 없다. | sandbox 소유자 수신함 → code 인증 → 재로그인 → 프로필 저장 사용자 확인. 고객 발송은 도메인 인증 후 별도 검증 | 로컬 sandbox 완료 — 사용자 확인 |
| 6 | **P1 / High** | 가입 법률 문서 확정 | 현재 Terms·Privacy·Marketing 본문은 명시적인 비운영 초안이라 실제 사용자 동의를 받을 수 없다. | UAE 법인·라이선스·주소, processor·retention, Arabic/English 문안 및 UAE 자격 법률 검토 승인 | 외부 결정 대기 |
| 7 | **P1 / High** | 운영 DB 안전 검증 | schema 이력을 잘못 등록하면 운영 데이터 손상이나 drift 은폐가 발생할 수 있다. | 대상 DB 식별, timestamped backup, 격리 restore rehearsal, migration 이력에 맞는 drift 검증과 별도 write 승인 | 승인된 변경 완료 — 10월 4일 17개, 10월 17일 설명·RateLimitBucket 추가 후 19개. 상품 11/옵션 59/사용자 3 원래 데이터 보존; 새 migration마다 별도 절차 필요 |
| 8 | **P1 / High** | 배포 환경 연결 | 로컬 성공만으로 OAuth·Storage·메일·AI가 운영 환경에서 동작한다고 볼 수 없다. | Vercel env, Supabase host/bucket, Google 운영 callback, Resend, Replicate 대상과 권한 확인 | 기존 Vercel·본인 Google 로그인 부분 확인, 전체 공개 출시 설정은 대기 |
| 9 | **P1 / High** | 배포 smoke test | 공개 환경의 callback·cookie·DB·권한 경계를 최종 확인해야 한다. | 승인된 배포의 공개 조회·권한 차단과 별도 인증 흐름 확인 | 11월 29일 재배포(f95c1db)·11월 30일 배포(767b0d8)·12월 1일 배포(3cb5aa4, main 미병합 보관 branch 증빙) 후 운영 비로그인 smoke 7/7 PASS·DB health 200. 10월 20일 공개 모바일 Try-On/For You 확인. 공개 가입·전체 인증·유료 AI 운영 검증은 아님; 가입 제한 유지 |
| 10 | **P2 / Medium — 다음 실행 추천** | 상품 실데이터 입력 | 실제 상품 다양성과 신뢰할 수 있는 정보가 탐색 품질을 높인다. | 기존 관리자에서 소유 이미지·한/영 설명·실제 가격·옵션 재고 입력. 30~50개 권장, 임의 복제 금지. 권위 있는 cm 치수 없으면 Size Guide 숨김 유지 | 실제 콘텐츠 대기; 자동 반영 개발은 완료 |
| 11 | **P1 / High — 공개 전** | 운영 관찰성·정책 보완 | 운영 어시스턴트는 감지·안내만 하므로 실서비스 장애 대응 기준이 별도로 필요하다. | 오류·메일·재고·문의 모니터링, 감사 로그 보존, 담당자와 대응 기준 문서화 | 12월 16일 점검 — 상태 확인 `GET /api/health`(200/503) 있음, [장애 대응 runbook 초안](operations-runbook.md) 작성(담당: 대표 1인), 서버 오류 기록 보강은 12월 17일 병합·운영 배포(GitHub 배포 기록 success), 운영 화면 소규모 개선(PR-B, [plan](observability-improvements.md) Phase 3)은 12월 22일 병합·운영 배포와 로컬 화면 확인 완료, 운영 도메인 smoke 7/7·health 200 확인. 알림·감시·오류 모니터링·백업·요금제·보존 기준은 12월 22일 결정([runbook](operations-runbook.md)). 남은 것은 가입·설정·구현과 실판매 전 전문가 확인 |
| 12 | **P1 / 단계별 진행** | 결제·혜택 사용·매출 분석 | 실거래 정책 없이 연결하면 주문·재고·환불·정산 불일치 위험이 크다. | 상품·물량, provider, 통화·세금, webhook, 환불·정산 정책 확정 후 별도 계획 승인 | [ADR-010](../adr/adr-010-commerce-engine-medusa.md)의 전환 단계 1부터 |
| 13 | **P1 / High — 남은 QA** | 실제 기기·인증 상태·작성 초안 | Chromium·자동 테스트만으로 실제 휴대폰과 모든 로그인 상태를 보장할 수 없다. | 실제 Safari/Android, 인증된 찜 조합, OOTD live 작성·왕복 확인. 실유료 AI 품질은 호출 승인·비용 경계 확정 후 별도 | 모바일 Chromium 상품 갱신·Try-On 초안/busy 보류는 완료, 나머지 미검증 |
| 14 | **P1 / High — 공개 전** | 공유 rate-limit 운영 설정 | 테이블만 있어도 env가 미설정이면 인스턴스별 메모리 한도로 동작한다. | 운영 RATE_LIMIT_STORE 확인, 필요한 경우 승인 후 db 전환·공유 한도 smoke | 운영 테이블 완료, 10월 17일 env 전환 미수행; 현재 값 별도 확인 필요 |

### 11월 8일 후속 실행 결과

- 로컬 seed의 콘텐츠 현황 조사 완료: 9상품 모두 한/영 전용 설명·실측 없음, legacy 설명·대표 URL은 존재. 실제 판매 자료·이미지 권한·실재고는 사용자 자료 대기다.
- 기존에 skip했던 관리자·공유 rate-limit DB 통합 5 files/21 tests를 localhost에서 순차 실행해 모두 PASS. fixture 정리·기존 상품/옵션 지문 검증도 통과했다. 실기기·인증 UI 검증은 남아 있다.
- 감사 영향 1차 분류 완료: 전체 25, production 9 package nodes. Next critical은 로컬 sharp 0.35.5 완화 조건과 use cache 미사용을 구분했으며 운영 artifact는 미확인이다. Next/eslint-config-next 16.4.5 로컬 갱신안을 준비했다. 의존성 변경은 아직 하지 않았다.
- 구체적인 자료 입력 계약·남은 QA·보안 변경 범위는 [후속 실행 계획](launch-readiness-followup-2026-11-08.md), 상세 분석은 [검증 기록](../../evidence/roadmap-followup-2026-11-08/verification.md)을 따른다.

### 11월 8일 추가 확인 백로그 (11월 29일 상태 보완)

| 우선순위 | 항목 | 확인된 사실·완료 기준 |
| --- | --- | --- |
| P1 / 공개 전 영향 분석 | 의존성 취약점 검토 | npm ci 감사에서 25건(low 4/moderate 11/high 9/critical 1) 보고. 개별 advisory·운영 도달성은 미분석이며 건수만으로 악용 가능성을 확정하지 않는다. 런타임/개발 의존성을 구분해 영향·조치·재검증 범위를 결정한다. 11월 29일 보안·Prisma 7 갱신으로 전체/production 감사 0건 확인, 완료 |
| P3 / 판매 연결 전 | 배송비·통화 정책 확인 | 주문 API·checkout·cart의 배송비는 AED 3,000, 무료 기준은 AED 50,000 초과이며 formatPrice는 AED 그대로 표시한다. 의도한 정책·단위를 확정하고 서버/화면/문구를 함께 검증한다. 임의 수정 미수행 |
| P1 / 출시 상태 확인 | 배포 SHA와 운영 설정 대조 | 12월 1일 3cb5aa4 운영 배포 SHA·도메인 대조 완료(main 미병합 보관 branch 증빙). 이전 11월 29일 f95c1db·11월 30일 767b0d8. Secret 설정 전체 대조와 실로그인/외부 연동 QA는 별도 |

### 공개 출시를 위한 남은 조건

1. Resend sandbox 실메일 검증은 완료했다. 공개 발송 전에 발신 도메인을 인증하고 발신 주소를 변경한다.
2. UAE 법인·라이선스·주소와 Arabic/English 약관 문안을 확정하고 자격 있는 법률 검토를 받는다.
3. 운영 DB는 10월 4일 17개 migration 이후 10월 17일 승인된 설명·RateLimitBucket migration까지 19개 적용됐다. 최신 백업·격리 복원·구조 비교와 상품 11/옵션 59/사용자 3 보존 증거는 [운영 반영 기록](../../evidence/bilingual-production-release/2026-10-17.md)에 있다. 이는 public schema 검증이며 Supabase auth/storage 객체까지 포함한 전체 재해 복구 증명은 아니다. 일반 절차는 [ADR-009](../adr/adr-009-prisma-migration-baseline.md)를 따른다. 로컬 개발 DB와 운영 DB는 구분하며 운영 옵션의 실제 판매 재고는 공개 전 확인한다.
4. 번역·설명·가격과 최신 For You·상품 갱신 배포는 완료됐다. 다음은 남은 인증·권한·외부 연동과 공유 rate-limit 설정을 공개 출시 기준으로 확인하는 일이다. 기존 본인 로그인 성공·비로그인 smoke를 공개 가입·Storage·Resend·AI 전체 운영 검증으로 간주하지 않는다.
5. 실제 상품·판매 정책이 확정되기 전까지 결제·혜택 사용·매출 분석은 보류한다.

**OAuth 확인 기록**: 2026-09-12에 Google provider·CSRF·client ID·정확한 localhost callback·PKCE challenge·scope, DB query와 온보딩 API를 확인했다. 이전 실패의 직접 원인은 Google API key가 아니라 Docker stale socket으로 인한 개발 DB 중단이었으며, 기존 데이터 볼륨을 유지한 복구 후 다른 Google 계정 로그인이 성공했다.

**보류 기준**: 실제 상품·판매·결제사·환불·정산 정책이 확정되기 전에는 결제 연동, 쿠폰 사용, 포인트 사용, 매출·판매 순위 분석을 연결하지 않는다.

### 브랜드 가격 정정·커밋 전 검증 — 2026-10-17

아래는 당시 로컬 커밋 전 기록이다. 당시 운영 미반영·DB 불가 제한은 이후 운영 반영 증거로 보완됐으며 현재 대기 상태를 뜻하지 않는다.

- Brands 전용 0.003/0.004 환산을 제거했다. 공통 formatPrice로 DB의 AED 판매가를 그대로 표시하며 originalPrice가 판매가보다 클 때만 실제 원가를 취소선으로 표시한다.
- 가격 회귀 7개에서 수정 전 실패를 확인했고 수정 후 기존 링크 3개와 함께 10개 통과했다. 전체 회귀는 124 files / 685 tests 통과, 5 files / 11 guarded skips다. TypeScript 통과, lint 오류 0 / 기존 경고 3, build exit 0 / 62개 페이지 통과.
- 실제 로컬 `/brands`에서 EN/KO 모두 판매가 AED 719·원가 AED 779, 원가 없는 상품 AED 685 단독 표시를 확인했다. 당시 Docker 개발 DB 엔진 연결은 복구되지 않아 페이지는 기존 상품 캐시를 사용했다. 빌드의 DB 재조회 경고를 숨기지 않으며 새 DB 조회·로그인 검증 완료로 간주하지 않는다.
- 당시 저장 대상은 고객 번역·상품 설명 분리·가격 정정과 관련 테스트/문서/migration이었다. 기존 ADR 수정·비밀값·DB 백업·임시 로그·스크린샷은 제외했다. 이후 별도 사용자 승인으로 운영 DB 적용·푸시·배포를 완료했다.
- 가격 상세 증거: [회귀 검증](../../evidence/brand-price-fix/verification.md). 후속 [운영 반영 증거](../../evidence/bilingual-production-release/2026-10-17.md)에서 실제 DB·EN/KO 가격·설명 fallback을 검증했다.

### 고객 번역·상품 설명 검증 기록 — 2026-10-13

- 전체 123 files / 678 tests 통과, 5 files / 11 guarded skips. TypeScript 통과, lint 오류 0 / 기존 경고 3, production build 62/62 통과. 이는 당시 실행 결과이며 10월 17일 재실행 결과와 구분한다.
- 관리자 상품 1의 한국어·영어 설명을 실제 저장한 뒤 고객 상세에서 언어별 본문을 확인하고 원래 null 값으로 복원했다. 기존 description은 보존했다.
- 로컬 상품 9개 / 옵션 40개 / 총 재고 200 / 각 옵션 5 / 수동 품절 0 확인. 일반 상품 조회 기록과 수정 시각은 앱의 기존 동작으로 갱신될 수 있으므로 DB 전체 무변경을 주장하지 않는다.
- 실제 데스크톱·390×844 모바일에서 언어 전환, 검색어 유지, 미저장 선호 사이즈·질문 입력 유지, 빈 목록 및 Footer 표시를 확인했다. 주문·게시·외부 업로드·AI 생성은 실행하지 않았다.
- 날짜는 locale별 표기와 명시적 UTC 기준을 사용한다. 법률 본문은 한국어 초안·버전을 유지한다. root cookie 읽기로 request-time 렌더링되며 데이터 캐시 정책은 유지한다.
- 당시 For You의 Sarah·12개 조회 데모 표현은 실제 개인화가 아니며 번역 당시 제품화하지 않았다. 이후 일반/몰입 발견 피드로 개편했지만 추천 알고리즘·실제 개인화가 완성됐다는 의미는 아니다.
- 증거: [고객 번역 검증](../../evidence/customer-translation/verification.md), [로컬 설명 검증](../../evidence/bilingual-product-description/local-db-2026-10-13.md), [실행 계획](../../plans/footer-language-switch.md).

### 이전 로컬 확인 — 2026-10-03

- 원격 main의 보안·인증·관리자 dynamic rendering 개선을 반영했다.
- Next 16.3.6 / Sharp 0.35.5 설치, Prisma Client 생성 완료.
- Docker stale Ingest socket 폴더를 보존 이름으로 옮긴 후 기존 개발 DB를 복구했다.
- 로컬 potata_dev에 RLS migration 적용, 17개 migration 최신 상태와 기존 상품 9개 조회 확인.
- 테스트 597 passed / 11 skipped, TypeScript 통과, lint 오류 0 / 기존 경고 3, production build 62개 페이지 통과.
- Resend sandbox의 수신자 제한을 실제 실패 응답으로 확인했다. 계정 소유자 주소로 재가입 후 이메일 인증 상태를 DB에서 확인했고 사용자가 재로그인·프로필 완료를 확인했다. 수신함 직접 관찰과 provider 전달 로그 확인은 수행하지 않았다.
- 삭제 후 남은 이전 JWT 세션으로 온보딩 404가 발생했으며 로그아웃·재로그인으로 해결했다.

### 다음 P1 — 가입 법률 문서 확정 입력 목록

현재 법률 본문은 `lib/legal-documents.ts`의 Terms / Privacy / Marketing 공통 초안이다. 팝업과 전문 페이지가 같은 본문을 사용한다. 아래 사실과 검토가 확정되기 전에는 초안 표시와 production 가입 차단을 유지한다.

| 확인 대상 | 필요한 입력 또는 검토 | 현재 상태 |
| --- | --- | --- |
| 사업자 신원 | 계약 주체의 법적 명칭, 설립 관할, 라이선스 종류·번호, 등록 주소 | 사용자 입력 대기 |
| 연락처 | 고객지원·개인정보 문의·민원 접수 주소와 담당자 | 사용자 입력 대기 |
| 이용 대상 | 공개 국가, 가입 연령, 미성년자 허용 여부와 보호자 절차 | 사용자·법률 검토 대기 |
| 개인정보 흐름 | 실제 사용 업체, 저장 지역, 전송 데이터, 국외 이전 검토; Replicate 등 AI 처리도 포함 | 설정 대조 필요 |
| 보관·삭제 | 계정·동의·콘텐츠·보안·혜택 감사 기록별 보관 기간, 삭제와 백업 처리 | 정책 결정 대기 |
| 사용자 권리 | 열람·정정·삭제·선택 동의 철회 접수와 처리 절차 | 운영 절차 필요 |
| 이용약관 | 계정·콘텐츠 권리·관리·정지·분쟁 조항과 현재 판매 전 상태 | 법률 검토 대기 |
| 마케팅 | 현재 선택 기록만 저장; 실제 발송 전 철회·수신거부 방식과 문안 확정 | 실제 발송 보류 |
| 언어·출시 승인 | 관할 법률 확인, 영문·아랍어 문안, 자격 있는 법률 검토와 문서 버전 승인 | 승인 대기 |

다음 첫 결정은 실제 운영 주체의 법인/사업자 보유 여부와 설립 관할이다. 미설립 상태라면 출시 전 법률 문서 확정은 대기하고 개발 검증을 계속한다. 이 목록은 현 초안의 미확정 사실 목록이며 법률 준수 승인이나 최신 법률 조사 결과가 아니다.

### 1. 운영 어시스턴트 — 완료

운영자가 여러 관리자 화면을 직접 순회하지 않아도, 바로 조치가 필요한 상태를 한곳에서 찾을 수 있게 했다. 첫 버전은 **안전 모드**로, 데이터를 자동 변경하지 않고 문제·우선순위·해결 화면만 안내한다.

**감지 항목**

- 대표 이미지 URL이 비어 있는 상품(외부 이미지 URL의 실제 로드 여부는 검사하지 않음)
- 옵션이 없거나 모든 옵션을 현재 구매할 수 없는 판매 중 상품
- 저재고(옵션 재고 1~3개), 재고가 남은 옵션의 수동 품절, 판매 중지 상태와 그 영향을 받는 상품. 개별 옵션의 재고 0은 따로 알리지 않고, 모든 옵션을 살 수 없는 경우만 위 항목으로 알린다
- 미답변 Q&A
- 활성화됐지만 아직 발급되지 않은 쿠폰 캠페인처럼 운영자의 확인이 필요한 상태

실제 Size Guide 데이터 누락과 외부 이미지 로드 실패는 신뢰할 수 있는 판정 근거가 없으므로 이 안전 모드에서 감지하지 않는다.

**화면 원칙**

- 심각도와 영향 범위를 기준으로 `즉시 확인`, `주의`, `정보`로 나눈다.
- 각 항목은 원인, 현재 상태, 조치 이유, 해당 관리자 화면으로 가는 링크를 제공한다.
- 실제 사진·치수·정책·재고를 임의로 생성하거나 자동 수정하지 않는다.
- 결제·주문 확정·쿠폰 사용·포인트 사용·외부 서비스 설정은 이 기능에서 변경하지 않는다.

**완료 기준**

- `/admin`에서 운영 이슈 수와 상위 우선순위를 바로 확인할 수 있다.
- 각 이슈는 기존 상품·재고·Q&A·혜택 관리 화면으로만 연결한다.
- 데이터가 없거나 확인할 수 없는 경우에도 가짜 경고를 표시하지 않는다.

**구현 결과**

- `/admin`에 우선순위 상위 5건과 정확한 전체 이슈 수, 정상 빈 상태, `/admin/operations` 전체 보기 링크를 추가했다.
- `/admin/operations`은 모든 이슈를 한 번씩 보여 주며, 로딩·안전한 오류·재시도·정상 빈 상태를 제공한다.
- 상품/옵션·Q&A·쿠폰 캠페인만 읽어 오며, 새 API write·migration·자동 수정·결제·외부 호출은 추가하지 않았다.

### 2. 운영 Q&A inbox — 완료

관리자가 고객 문의를 한곳에서 처리할 수 있는 inbox를 구현했다. 새 schema나 별도 답변 API를 만들지 않고, 기존 상품 Q&A와 admin 답변 mutation을 재사용한다.

**포함 범위**

- `/admin/questions`에서 미답변 우선 목록, 상태 필터·검색·페이지네이션, 답변 작성·수정
- 대시보드 미답변 Q&A 카드에서 실제 inbox로 이동
- admin 전용 DTO, 범위 제한 query, 상품 썸네일 fallback, 비활성 상품 문맥 보존
- 답변 처리의 예상 밖 오류는 고객 정보나 내부 오류를 반환하지 않는다.

**계속 제외**: 상담 담당자 배정, SLA, 이메일 알림, 외부 CRM, AI 자동 답변.

### 3. 결제 연동 — 보류 유지

> 2026-12-27: 상품·재고·주문·결제를 Medusa로 옮기기로 했다([ADR-010](../adr/adr-010-commerce-engine-medusa.md)). 결제는 전환 단계 5에서 다루며, 판매 주체와 결제사는 아직 정하지 않았다.

실제 판매·물량·결제사 선택 전에는 구현하지 않는다. 시작 전에는 다음 결정을 고정해야 한다.

- 결제 provider와 대상 국가·통화
- payment attempt/event ledger와 webhook 검증·중복 처리
- 결제 성공·실패·만료·전액 환불 상태 전이
- 쿠폰 사용·포인트 사용·재고 예약·주문 확정의 순서
- 수수료·세금·정산·환불 정책

### 4. 실제 서비스 준비 — External waitlist

아래 항목은 계정·비밀값·운영 환경 접근·명시적 승인 전까지 수행하지 않는다.

1. Resend sandbox 검증 이후의 고객 발송용 도메인 인증·발신 주소 설정과 전달성 검증
2. 운영 PostgreSQL의 향후 변경마다 최신 backup/restore·read-only drift 확인·migration 별도 승인(현재 19개 이력의 baseline을 재등록하지 않음)
3. 기존 Vercel 배포의 새 변경 환경 변수·deployment 대상 재확인
4. Supabase Storage bucket, Google OAuth 운영 callback, Replicate 접근 확인
5. 배포 승인 후 signup → verify → login → 상품 탐색 → 관리자 권한 smoke test

---

## 완료 이력

| 완료 흐름 | 핵심 결과 |
| --- | --- |
| My Posts·소셜 알림 | 내 작성물 관리, 댓글·좋아요·팔로우 알림, Navbar unread badge |
| Ghost UI 정리 | 깨진 링크·가짜 제어를 제거하거나 기존 실제 경로로 연결 |
| 쿠폰·포인트 Pilot | 관리자 캠페인·발급·원장·step-up·최소 주문 금액 기록 |
| 관리자 카탈로그 | 상품 검색·수정·판매 중지/재노출, 고객 비활성 상품 차단 |
| 옵션 재고·수동 품절 | 옵션별 수량, 자동/수동 품절, 장바구니·주문 재검증 |
| 재고 조정 이력 | 입고·정정·폐기 원장, idempotency, 저재고 탐색 |
| 운영자 대시보드 | 실제 운영 수치, 상품·재고·혜택 진입, 분석 지표 연결 대기 |
| 재고 UX 보완 | 지연 이력 조회, 더 보기, 입력 피드백, 필터 초기화, 상품 식별 영역 |
| 관리자 Q&A inbox | 미답변 우선 탐색, 검색·페이지네이션, 기존 안전한 답변 작성·수정 흐름 |
| 운영 어시스턴트 | 자동 변경 없이 운영 이슈·우선순위·기존 해결 화면 안내 |
| 고객 EN/KO·상품 설명·가격 | 10월 17일 운영 migration·데이터 보존·배포와 가격/언어 smoke 완료 |
| For You 일반/릴스형 몰입 | 9370433 — native 세로 snap, 일반 보기 복귀·사진/상품 위치·Footer 유지 |
| 실제 브랜드 발견 카드 | 7a6cfec — 몰입의 실제 상품 기반 브랜드 카드·검색·관심 없음 |
| 기본 시스템 커서 | 9531ef4 — 커스텀 커서 제거, PC 몰입 보기 기본 커서 복원 |
| 전체 고객 상품 자동 갱신 | 131cf59 — 10개 소비 route 안전 갱신·입력 보호·For You 위치 유지·모바일 Try-On 보완, 10월 20일 배포 완료 |

### 최신 로컬 검증 — 2026-11-08

- 새 개발 PostgreSQL 18.6·migration 19개·seed 9상품과 시연 옵션 40개(각 재고 5). CI PostgreSQL 16 및 기존 운영 데이터와 구분한다.
- 공백 경로의 server-only stub alias를 fileURLToPath로 수정한 상태: Vitest 165 files/998 tests PASS, 10 files/32 tests skip; typegen·TypeScript PASS; lint 오류 0/기존 경고 3; build 63/63; localhost smoke 7/7 PASS.
- 이번에는 DB 통합테스트 전체·인증 E2E·실메일·업로드·유료 AI·실기기 UI를 실행하지 않았다. 설정 수정은 미커밋 상태이며 상세는 [로컬 검증](../../evidence/local-setup-2026-11-08/verification.md)을 따른다.
- 운영 정리·Ready에 대한 가장 최근 인계는 [11월 8일 기록](handoff-2026-11-08.md)의 11월 3일 확인이다. 이번 문서 정리에서 운영 조회·DB 변경·push·배포는 수행하지 않는다.

### 과거 검증·배포 기록 — 2026-10-20

- 전체 141 files / 825 tests PASS, 6 files / 14 guarded skips. TypeScript PASS, 프로젝트 소스 lint 오류 0/기존 경고 3, production build 62/62 routes·DB 오류 0. 이는 해당 릴리스 실행 기록이며 이 문서 수정 중 다시 실행한 결과가 아니다.
- 실제 모바일 Chromium 390×844에서 정상 60초 갱신 뒤 For You 상품·사진·브랜드 위치와 End를 유지했다. 신규 상품은 뒤에 추가되고 이어보기 클릭으로만 진입했다.
- Try-On 합성 이미지·카테고리·선택 상품이 실제 갱신 후 유지됐다. 생성 중 보류/완료 후 재개는 요청을 가로챈 sandbox로 검증했으며 실유료 AI나 recent DB 쓰기는 실행하지 않았다. 모바일 CTA 겹침은 최소 수정 후 정상 클릭·desktop/mobile overflow 없음으로 확인했다.
- 로컬 disposable 상품은 정확한 대상 확인 후 정리했다. 원래 로컬 9개 상품 metadata hash는 전후 동일했다. 운영 DB·외부 저장소는 이번 기능 릴리스에서 변경하지 않았다.
- main 커밋 `131cf5940acd389a59dfcb9dd0dd23f294996a29` push 후 로컬/원격 0/0. Vercel `HLu3wokAuQfzuWVsUhXZ1ARTFQk4`가 같은 SHA의 Ready·Production·`potata.vercel.app`임을 확인했다. 공개 HTTP smoke 7/7 PASS, 공개 For You 오류 0, 모바일 Try-On 상의 정상 클릭·가로 overflow 없음.
- 물리 Safari/Android, 인증된 찜 전체 조합, OOTD live 작성 왕복, 실유료 AI 결과 품질은 미검증으로 남는다. 일부 브라우저 증거를 전체 32개 수동 시나리오 통과로 확대하지 않는다.
- 배포 상태는 당시 확인 기록이지 실시간 감시 결과가 아니다. 상세: [검증 기록](../../evidence/for-you-catalog-refresh/verification.md), [독립 QA](../../evidence/for-you-catalog-refresh/qa.md).

### 통합 가입·온보딩 — 로컬 구현 완료, 운영 법률 검토 대기

- Email and Google now converge on `/onboarding/profile`; name and unique handle are required after authentication.
- Preferred size, AI Coordinator and marketing email consent are optional and independently controlled.
- Terms, Privacy and Marketing consent evidence is versioned; current legal text is an explicit non-production draft.
- Production signup is fail-closed until UAE entity/licence/address, processor/retention facts, Arabic/English wording and UAE-qualified counsel approval are supplied.
- Phone/Toss verification and unnecessary birthday/gender/phone collection remain excluded.
