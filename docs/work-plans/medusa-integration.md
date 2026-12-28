---
title: "Medusa 연결 — 이 PC에서 상품 읽기와 전환 결정"
created: 2026-12-27
updated: 2026-12-28
status: completed
risk: 2
goal_source: "사용자 지시 2026-12-27: 지금 potata에 메두사를 연결해야될것 같아"
---

# Work Plan: Medusa 연결 — 이 PC에서 상품 읽기와 전환 결정

---

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview

- **Objective**: 이 PC에서 켠 Medusa(메두사, 상품·재고·주문·환불을 맡는 커머스 엔진)의 상품을 potata 코드가 정확히 읽는 것을 확인하고, 그 시험 결과로 potata의 커머스를 Medusa로 옮기는 결정 문서와 다음 단계의 입력을 만든다.
- **이 계획이 끝나도 운영 화면은 아직 Medusa를 쓰지 않는다.** 실제 전환은 아래 「전환 단계 개요」의 단계마다 별도 계획과 승인을 받는다.
- **Scope**:
  - **IN**
    - 저장소 옆 별도 폴더 `../potata-commerce`에 시험용 Medusa 2.25.5와 전용 DB(Postgres)·Redis(임시 저장소)
    - seed 상품 9개·옵션 40개를 옮기는 script(미리 보기, 다시 실행해도 중복 없음)
    - potata 서버 전용 읽기 모듈과 시험(화면에는 연결하지 않음)
    - 미확인 항목 14개의 실제 시험과 기록
    - ADR-010 초안(`Proposed`), 바뀌는 문서·코드 항목 목록, 상품 전환 계획의 입력
  - **OUT**
    - 기존 화면·API·Prisma schema·`package.json`·CI·운영 환경값의 변경, 운영 DB 조회와 변경
    - 유료 가입, 서버 구매, GitHub 비공개 저장소 생성, 결제사 선택
    - 기존 문서 수정(roadmap·판매 계약·체크리스트·ADR-008은 ADR-010 승인 뒤에 고친다)
    - 예약 만료 자동 실행·관리자 주문 취소의 자체 개발(Medusa 결정까지 보류)
    - 로컬 branch `fix/audit-remediation-local`의 재사용

## 위험 등급 근거

- risk 2: 이 계획의 실행은 이 PC와 문서에 머물지만, 여기서 정하는 방향이 주문·결제·고객 정보·운영 데이터에 닿는다.

## 사전 조사

| 조사 | 한 일(누가 · 무엇으로) | 결과 | 계획에 반영한 곳 |
|---|---|---|---|
| 겹침 — 진행 중 계획 | 주 모델 · `docs/work-plans` 29개 | 직접 만든 커머스의 계약 5개와 겹침(`commerce-launch-contract.md`·`payment-foundation.md`·`order-reservation-operations.md`·`payment-review-operations.md`·`sales-launch-checklist.md`) — 처리: 순서(전환이 확정되면 새 ADR과 함께 고친다). 예약 만료·관리자 주문 취소는 결정까지 보류 | Overview(OUT) · T013 |
| 겹침 — 열린 PR·branch | 주 모델 · `gh pr list --state open` 1건 · 병합 안 된 branch 6개 · 지금 branch `feat/session-check` 제외 | PR #64는 겹치는 파일 없음. `fix/audit-remediation-local`이 주문·상품 파일과 겹침 — 처리: Scope OUT. `feat/session-check`는 겹치는 파일 없음 — 처리: 따로(별도 worktree에서 하고, 그 branch가 먼저 병합되면 최신 main을 합쳐 전체 검사를 다시 한다) | Overview(OUT) · Prerequisites |
| 겹침 — 기존 코드 | explore · 검색어 `medusa` `메두사` `headless` `storefront` `prisma.product` | Medusa 관련 0건. 재사용 후보 `lib/products.ts:60`(변환), `lib/products.ts:96`(캐시) — 처리: 재사용 | Approach · T005 |
| 맥락·위치 | explore 2회(이 저장소 · 기존 Medusa 프로젝트) · 주 모델이 앵커 80곳 대조 | 상품 표를 직접 다루는 파일 19개, 공용 모듈 사용 12곳, 상품을 가리키는 관계 8개(Cascade) | 남길 것·옮길 것·버릴 것 · 전환 단계 개요 |
| 외부 | librarian(새 기술·방식 선택 · 운영 한도) · 공식 페이지 8개 재대조 · 패키지 저장소 명령 4번 | 아래 기술 선택 표 | 기술 선택 · 서버·DB·Redis 구성과 비용 |

### 기술 선택

| 정할 것 | 고른 방식(버전) | 근거(URL · 확인 날짜) | 폐기·비권장 여부 | 버린 대안과 이유 | 이 프로젝트에 맞는 이유 |
|---|---|---|---|---|---|
| 커머스 엔진 | Medusa 2.25.5(정확 고정) | https://github.com/medusajs/medusa/releases · 2026-12-27 · `npm view` 대조 일치 | v2 폐기 표시 없음(v1은 보안 수정만) | Shopify headless — 기존 로그인을 그대로 연결하기 어려움 · 지금 구조에 결제사만 연결 — 환불·반품·출고를 계속 직접 만들어야 함 | 주문이 닫혀 있고 재고가 0이라 옮길 거래가 거의 없고, 이미 쓰는 Node·PostgreSQL과 같은 계열이다 |
| Medusa 서버 위치 | 직접 관리하는 서버 한 대(4GB급, 업체·지역 미정) | https://www.digitalocean.com/pricing/droplets · 2026-12-27(가격 기준 예시) · https://docs.medusajs.com/learn/deployment/general · 2026-12-27(메모리 2GB 이상) | 아님 | Railway — 월 약 $30~50(추정)로 관리가 쉽지만 사용자가 고르지 않음 · Medusa Cloud — 월 $99부터 | 사용자 결정(2026-12-27). 가입·결제는 판매 준비 때 다시 승인 |

## Success Criteria

- [x] potata의 읽기 모듈이 Medusa에서 읽은 상품이 9개·옵션 40개이고, 연결 번호·이름·옵션별 AED 가격이 `prisma/seed.ts`와 전부 같다
- [x] 상품 옮기기를 두 번 실행해도 상품 9개·옵션 40개 그대로다
- [x] Medusa가 꺼져 있으면 빈 목록이 아니라 「연결할 수 없음」 오류로 구분된다
- [x] 미확인 항목 14개마다 가능·불가·조건부 가운데 하나의 판정과 근거가 문서에 있다
- [x] ADR-010이 `Proposed` 상태로 있고, 바뀌는 항목 목록과 상품 전환 계획의 입력이 있다
- [x] potata의 기존 파일 변경이 0개이고 타입 검사·lint·전체 시험이 통과한다

**Gap Probe(전부 통과해도 목표를 놓치는 경우)**

| 어긋날 수 있는 경우 | 넣은 확인 |
|---|---|
| 뽑아낸 상품 파일이 틀렸는데, 대조도 같은 파일로 해서 통과한다 | T006은 그 파일을 쓰지 않고 `prisma/seed.ts`를 따로 읽어 견준다 |
| 재고 기본값 5가 섞였는데 시험 재고도 5라서 보이지 않는다 | 시험 재고를 7로 넣고 40개 옵션이 전부 7인지 본다 |
| 이 PC(Windows)의 메모리 값이 실제 서버(Linux)와 다르다 | 측정 환경을 함께 적고, 서버 단계의 들어가기 전 조건에 다시 측정을 넣었다 |

## Context

### Project Context (from docs/)

- **Product Goal**: 한국→UAE 패션 커머스·SNS. 판매를 열기 전에 커머스 엔진을 정하고 연결하는 단계다.
- **ADR Constraints Applied**: ADR-001·002·003·006·007·009는 그대로 지킨다. ADR-008만 사용자 요청으로 바꿀 대상이고, ADR-004·005는 영향 범위를 ADR-010에 적는다.
- **Aligned with Existing Plans**: 외부 백업·계정 복구 계획은 그대로 간다. 직접 만든 커머스 계약 5개는 ADR-010 승인 뒤 함께 고친다.

### Interview Summary

- **관리 화면**: 메두사 관리자. 상품 등록·가격·재고·주문은 Medusa에서, potata 관리자에는 문의·리뷰·게시물과 쿠폰·포인트 발급이 남는다.
- **서버**: 직접 관리하는 서버. 업체는 미정이고 가입·결제는 판매 준비 때 다시 승인한다.
- **쿠폰·포인트**: 첫 판매부터 쓴다. 할인 적용·포인트 차감·환불 때 복구까지 판매 전에 만든다.

### Research Findings

- `prisma/seed.ts`의 상품은 9개이고, 사이즈 × 색상으로 세면 옵션은 40개(5·10·1·4·1·4·1·6·8)다. **seed는 옵션 행을 만들지 않으므로** 옮기는 script가 조합 규칙을 직접 적용한다(같은 규칙: `lib/product-variants.ts:36`).
- `prisma/seed.ts`는 불러오기만 해도 DB에 쓰는 코드가 실행된다. 그래서 import하지 않고 글자로 읽어 상품 배열만 뽑는다.
- 상품 9의 사진은 potata 안의 상대 주소다. Medusa 관리자에서는 보이지 않을 수 있어 상품 전환 단계에서 절대 주소로 바꾼다.
- 포인트 원장에는 「사용」·「복구」 종류가 없고(`prisma/schema.prisma:111`) 쿠폰에는 사용 기록 칸이 없다(`:182`). 쿠폰·포인트 단계에는 potata DB 구조 변경이 필요하다.
- 포인트 1점이 몇 AED인지 정한 기록을 저장소에서 찾지 못했다. 쿠폰·포인트 단계 전에 정한다.

### Metis Review

- 범위가 넓어지는 문제 → 실행은 Phase 1·2로 끝내고 이후는 표로만 둔다.
- 미적용 migration 3개의 연쇄 적용, 재고 기본값 5, 빈 옵션, 이메일 자동 연결, 캐시, 장애와 0건 구분, 판매 뒤 되돌리기 → 해당 절과 단계 표에 넣었다.
- 서버와 쿠폰·포인트는 metis의 추천과 사용자의 답이 달라 **사용자의 답**을 따랐다.

---

# 섹션 2 — 어떻게 (How)

## Approach

1. Medusa는 potata 폴더 **밖**에 둔다. `tsconfig.json`이 폴더 안의 모든 TypeScript를 검사하므로, 안에 두면 potata의 타입 검사와 CI에 섞인다.
2. 브라우저는 Medusa를 직접 부르지 않는다. potata 서버만 부르고, 새 패키지 없이 `fetch`를 쓴다.
3. 읽기 모듈은 주소와 key를 인자로 받는다. 환경값을 읽지 않으므로 운영 설정이 늘지 않는다. 결과는 기존 Result 형태(`lib/image-normalize.ts:29`)를 따른다.
4. 지금은 읽기만 만든다. `lib/products.ts`의 변환·캐시와 합치는 일은 상품 전환 단계에서 한다.

## 역할 나누기와 데이터별 단일 기준

아래는 **전환이 끝난 뒤**의 기준이다. 운영 전환 전까지 운영 상품의 기준은 지금처럼 potata이며, 같은 값을 두 곳에서 고치지 않는다.

| 데이터 | 기준 | 다른 쪽에 남는 것 |
|---|---|---|
| 상품 이름·설명·가격·옵션·사진 주소·노출 | Medusa | potata `Product`는 읽기 전용 사본(추천안 B) |
| 재고·재고 예약 | Medusa | potata `ProductVariant.stock`은 쓰기 금지, 화면 표시용 사본 |
| 장바구니·주문·결제 상태·환불 | Medusa | 옛 potata 주문은 조회용 |
| 회원·로그인 | potata | Medusa 고객은 potata `User.id`에서 만든 파생 기록 |
| 쿠폰 발급·포인트 원장 | potata | Medusa 주문에는 계산이 끝난 할인액만 적용 |
| 리뷰·평점·문의·찜·최근 피팅·조회수·사이즈 가이드·게시물 태그 | potata | 없음 |
| 상품·리뷰·게시물 사진 파일 | potata의 Supabase Storage | Medusa에는 주소만 |

**상품을 읽는 방법(첫 시험 뒤 확정)**

| 안 | 방식 | 좋은 점 | 부담 |
|---|---|---|---|
| A | 매번 Medusa에서 읽고 캐시 | 사본이 없다 | 검색·HOT 순위·찜·게시물 태그를 다시 만들고, Medusa 장애가 화면에 바로 드러난다 |
| **B(추천)** | Medusa에서만 고치고 potata `Product`로 한 방향 복사 | 검색·리뷰·찜이 그대로 동작하고 장애 때도 구경은 된다 | 복사와 누락 대조가 필요하다. 담기·주문 때는 항상 Medusa에서 가격·재고를 다시 확인한다 |

## 남길 것·옮길 것·버릴 것

버리는 것은 모두 「정리」 단계에서 별도 승인 뒤에만 지운다. 이 계획에서는 아무것도 지우지 않는다.

| 구분 | 대상(경로) | 처리와 확인 조건 |
|---|---|---|
| 남김 | `Product` 행과 id, 상품 주소 | **행을 지우지 않는다.** 지우면 리뷰·문의·찜·게시물 태그가 함께 지워진다 |
| 남김 | `auth.ts`, `lib/reviews.ts`, `app/api/ootd/route.ts`, `app/api/wishlist/route.ts`, `app/api/recents/route.ts`, `app/api/try-on/route.ts`, `app/admin/questions/page.tsx`, `lib/benefits/*` | 기준이 potata다. 상품 정보가 필요한 곳만 새 읽기 경로에 맞춘다 |
| 옮김(규칙) | `lib/shipping.ts`, `lib/order-contract.ts` | 배송비 AED 30·500 이상 무료, 옵션당 5개, 결제 대기 2건·합계 10개, 하루 10건, UAE 주소, 중복 주문 방지가 새 주문 경로에서도 같은 결과를 낸다 |
| 옮김(연결) | `lib/products.ts`, `app/api/cart/route.ts`, `store/cart-store.ts`, `lib/merge-guest-cart.ts` | 상품 읽기와 장바구니를 Medusa 기준으로 바꾼다. 브라우저에 남은 옛 장바구니를 변환한다 |
| 함께 고침 | `lib/operations-assistant.ts`, `lib/admin-dashboard.ts`, `lib/benefits/admin-service.ts`, `lib/reviews.ts:36`, `prisma/seed.ts`, `.claude/skills/product-detail/SKILL.md` | 고치지 않으면 옛 재고로 알리거나, 구매 확인을 못 하거나, 옛 상품 값으로 덮는다 |
| 버림 | `lib/order-service.ts`, `app/api/orders/**`, `app/checkout/page.tsx`의 자체 주문 호출 | Medusa 주문·취소·예약 해제가 같은 검증 목록을 통과한 뒤 |
| 버림 | `lib/payment-service.ts`, `lib/payment-review-service.ts`, `app/admin/payments/page.tsx`, `app/api/admin/payment-reviews/**` | 「환불 실패 때 주문 취소를 막는 장치」와 「청구됐는데 주문이 없는 결제를 찾는 대조」를 새로 만든 뒤. 기존 Medusa 프로젝트의 경험상 기본 기능에 없다 |
| 버림 | `lib/inventory-adjustment-service.ts`, `app/admin/inventory/page.tsx`, `app/api/admin/inventory-adjustments/route.ts` | Medusa에서 입고·정정·폐기의 사유와 이력을 남기는 방법을 확인한 뒤 |
| 버림 | `app/admin/products/**`, `components/admin/AdminProductForm.tsx`, `components/admin/AdminProductEditForm.tsx`, `app/api/admin/products/route.ts`, `app/api/admin/catalog/**` | Medusa 관리자에서 등록·수정·노출 변경이 되고 한/영 설명·사이즈 가이드의 입력 위치가 정해진 뒤 |

## 회원 연결과 로그아웃·탈퇴

- **연결 기준은 potata `User.id`다. 이메일로 자동 연결하지 않는다.** 이메일이 같다는 이유로 연결하면 다른 사람의 주문이 붙을 수 있다.
- 회원이 처음 담거나 주문할 때 potata 서버가 짧게 쓰는 서명된 확인값을 Medusa에 보내고, Medusa의 전용 확인 모듈(custom auth provider)이 고객 하나를 만들거나 찾는다. 가능한지는 T009에서 시험한다.
- 연결에 실패해도 로그인·소셜 기능은 그대로 쓴다. 담기·주문만 막고 안내한다.

| 상황 | 처리 |
|---|---|
| 로그아웃·비밀번호 변경·모든 기기 로그아웃 | Medusa 접속값을 브라우저에 두지 않으므로 potata 로그인이 끝나면 새 요청이 막힌다. 서버에 보관하는 값이 생기면 함께 폐기한다 |
| 탈퇴 | potata 탈퇴 → Medusa 고객 정보 익명화. 한쪽만 성공하면 다시 시도할 기록을 남긴다. 주문 기록의 보존은 회원 탈퇴 계획과 전문가 확인을 따른다 |
| 탈퇴 뒤 같은 이메일로 재가입 | 새 회원으로 본다. 옛 주문을 붙이지 않는다 |
| 동시에 첫 연결 | 고객은 하나만 생긴다 |

## 서버·DB·Redis 구성과 비용

**구성**: 서버 한 대에 Medusa 한 프로세스(`shared` 방식), 전용 Postgres, 전용 Redis. potata의 Supabase DB와 섞지 않는다. Redis가 없으면 진행 중이던 작업과 잠금이 재시작 때 사라지므로 처음부터 둔다. Medusa와 그 DB는 같은 지역에 두고, 지역은 지연을 측정해 정한다(지금 Vercel 함수는 미국 동부, 운영 DB는 뭄바이).

| 항목 | 월 비용 | 확인 정도 |
|---|---|---|
| 이 PC의 시험(이 계획) | $0 | 확인 |
| 서버 4GB 한 대 | $24 | 확인 — DigitalOcean 가격 예시, 업체 미정 |
| 서버 백업(서버 값의 20~30%) | 약 $5~7 | 추정 |
| Postgres·Redis | $0(같은 서버) | 구성에 따른 값 |
| **Medusa 때문에 늘어나는 합계** | **약 $29~31** | 추정 |
| Vercel·Supabase 유료 전환 | 미수집 — 가입 직전 요금 확인 | Medusa와 관계없이 이미 정한 일 |
| 결제사 수수료 | 결제사 결정 뒤 | 미정 |

**직접 관리할 때 대표가 챙길 일**

| 일 | 언제 | 놓치면 |
|---|---|---|
| 운영체제·Docker 보안 업데이트 | 매월, 긴급 공지 때 | 알려진 문제가 남는다 |
| Medusa 새 버전 확인과 적용(백업 → 시험 → DB 변경 → 적용) | 매월 확인, 보안 수정은 바로 | 업데이트가 쌓여 한 번에 올리기 어려워진다 |
| DB 백업이 서버 **밖**에 쌓이는지와 복원 확인 | 매일 자동, 매월 복원 확인 | 서버가 고장 나면 주문 기록을 잃는다 |
| 서버·디스크·메모리 감시와 알림 | 항상 | 멈춘 것을 고객이 먼저 안다 |
| 접속 key·관리자 계정·방화벽·인증서 관리 | 분기마다, 사람이 바뀔 때 | 권한이 필요 없는 사람에게 남는다 |
| 장애 때 재시작·복원 | 알림을 받았을 때 | 주문이 멈춘 채로 있다 |

## 상품·재고 이전과 되돌리기

| 항목 | 규칙 |
|---|---|
| 연결 번호 | Medusa 상품의 `external_id` = potata `Product.id` |
| 옵션 고정 번호(SKU) | `PTT-` + `md5(상품id:사이즈:색상)`. 옵션 이름이 나중에 바뀌어도 SKU는 다시 만들지 않는다. 기존 옵션 migration과 같은 계산이다 |
| 빈 사이즈·색상 | Medusa에는 `Default`로 넣고, 원래 값 `""`를 옵션의 부가 정보(metadata)에 남긴다. 되돌려 읽을 때 이름이 아니라 부가 정보를 본다 |
| 가격 | AED 정수 그대로(719 → 719) |
| 할인 전 가격·할인율 | 시험에서는 부가 정보에 보관한다. 화면 표시 방식은 상품 전환 단계에서 정한다 |
| 재고 | 실행할 때 반드시 수량을 적는다. 적지 않으면 멈춘다. 기본값 5는 쓰지 않는다 |
| 수동 품절 | 재고를 0으로 바꾸지 않는다(실재고 정보가 사라진다). 표현 방법은 T007에서 시험한다 |
| 다시 실행 | 있는 상품은 건너뛴다. 값이 다르면 덮지 않고 차이를 보여 주고 멈춘다 |
| 운영 이전 | 전환 직전에 운영 potata 값을 읽기 전용으로 다시 뽑는다. 시험 데이터를 운영에 복사하지 않는다 |

| 시점 | 되돌리는 방법 |
|---|---|
| 이 계획 | 새 파일을 되돌리는 PR 하나와 이 PC의 시험 폴더 정지. 운영 데이터 영향 없음 |
| 상품 읽기 전환 뒤 | 서버 전용 설정 하나로 기존 읽기로 돌아간다 |
| 전부 전환했지만 주문은 닫힘 | potata의 옛 재고는 낡은 값이다. Medusa 값을 potata로 옮긴 뒤 되돌린다 |
| **첫 실제 주문 뒤** | **단순 되돌리기가 불가능하다.** 주문을 닫고, 받은 주문을 Medusa에서 처리하면서 고친다 |

## 쿠폰·포인트

**기본안**: potata가 쿠폰 발급과 포인트 원장을 계속 맡는다. 결제할 때 potata 서버가 할인액을 계산하고, 그 주문에 한 번만 쓰는 **고정 금액 할인**을 Medusa에 만든다. 비율 할인의 최대 금액 상한을 Medusa 문서에서 확인하지 못했고(potata 쿠폰은 이 상한을 쓴다), 포인트는 Medusa 기본 기능이 아니기 때문이다. T008의 결과와 쿠폰·포인트 단계의 시험 뒤 확정한다.

| 순간 | potata | Medusa |
|---|---|---|
| 결제 시작 | 최소 주문·최대 할인·브랜드·만료일을 확인하고 쿠폰·포인트를 「사용 대기」로 잡는다 | 그 장바구니에만 쓰는 고정 금액 할인을 붙인다 |
| 결제 성공 | 「사용 완료」로 한 번만 바꾼다 | 주문에 할인액이 기록된다 |
| 실패·만료·취소 | 대기를 풀어 한 번만 돌려준다 | 할인을 무효로 한다 |
| 전액 환불 | 쿠폰·포인트를 복구하고, 그 주문으로 적립한 포인트를 회수한다 | 환불을 기록한다 |
| 한쪽만 성공 | 주문 번호로 다시 맞추는 대조 작업이 처리한다 | 주문이 기준이다 |

대안은 Medusa promotion(기본 할인 기능)과 Loyalty Plugin(포인트 확장)이다. Loyalty Plugin의 이용 조건과 비용은 미확인이다.

## 전환 단계 개요

이 계획의 Phase 1·2 다음에 오는 단계다. **단계마다 별도 계획과 승인을 받는다.** 「운영 전환」 전까지는 이 PC와 시험 환경에서만 확인하고, 운영은 지금 방식 그대로 둔다.

| 단계 | 목표 | 들어가기 전 조건 | 끝난 기준 | 되돌리는 방법 | 복잡도 |
|---|---|---|---|---|---|
| 1. 상품 전환 | Medusa 상품이 potata 화면에 보인다 | ADR-010 승인 · 읽기 방식 A/B 확정 · DB 구조를 바꾼다면 미적용 migration 3개의 처리 결정 | 개수·가격·옵션이 일치하고, 고치면 화면에 반영되고, Medusa가 꺼져도 구경은 되고, Medusa 없이 build가 통과한다 | 설정 하나로 기존 읽기 | high |
| 2. 회원 연결 | potata 로그인으로 Medusa 고객이 연결된다 | T009 판정 · `auth.ts`를 고친다면 별도 승인 | 동시 첫 연결에도 고객 하나, 다른 회원의 주문이 보이지 않음, 로그아웃·탈퇴 처리 확인 | 연결 끄기(로그인·소셜은 영향 없음) | high |
| 3. 재고·장바구니·주문 | 세 가지를 **한 번에** Medusa로 바꾼다 | 1·2 완료 · 결제 전 30분 재고 예약 유지 여부 결정 · potata의 `ACTIVE` 예약 0건 | 마지막 재고 동시 주문에서 초과 판매 0, 배송비 499/500/501 경계 일치, potata 재고 쓰기 0, 구매 확인 리뷰 동작 | Medusa 재고를 potata로 옮긴 뒤 되돌리기 | high |
| 4. 쿠폰·포인트 | 첫 판매부터 할인과 포인트를 쓴다 | 3 완료 · 할인 방식 확정 · 1점의 AED 값·쿠폰과 포인트 동시 사용·무료 배송 계산 기준 결정 · migration 3개 처리 결정(DB 구조 변경 필요) | 적용·차감·실패·취소·환불 복구가 각각 한 번만 일어난다 | 할인 사용만 끄기(원장 보존) | high |
| 5. 결제 | 시험 결제·실패·취소·환불 | 판매 주체(한국·UAE)와 결제사 결정 · 3·4 완료 | 중복·늦은 결제 알림 처리, 환불 실패 때 취소 차단, 주문 없는 결제 대조 | 결제 끄기(주문은 계속 닫힘) | high |
| 6. 운영 서버 | 서버·백업·감시를 갖춘다 | 유료 가입 승인 · 업체·지역 결정(4GB 한 대, 지연 측정 뒤) · 비공개 저장소 승인 · Linux에서 메모리·연결 수 재측정 | 외부 백업에서 복원 성공, potata DB와 복원 시점이 다를 때의 대조 절차, 장애 알림 도착 | 서버 정지·해지(운영 화면은 아직 쓰지 않음) | high |
| 7. 운영 전환과 판매 시작 | 운영 potata가 Medusa를 쓴다 | 1~6 완료 · 실재고 확인 · 판매 시작 체크리스트 전부 · 대표 승인 | 운영 상품 대조 일치, 승인된 시험 주문·환불 성공 | 첫 실제 주문 전까지만 되돌리기 가능 | high |
| 8. 정리 | 옛 주문·결제·재고 코드와 표를 지운다 | 실제 주문이 안정됨 · 백업 · 별도 삭제 승인 | 남은 사용처 0, 전체 시험 통과 | 백업 복원(표를 지운 뒤에는 코드만으로 되돌릴 수 없음) | medium |

**남은 결정(지금 막지 않음)**

| 정할 것 | 추천 기본값 | 어느 단계의 들어가기 전 조건인가 |
|---|---|---|
| 상품 읽기 방식 | B(한 방향 사본) | 1. 상품 전환 |
| 운영에 아직 넣지 않은 주문·결제 DB 변경 3개 | 적용하지 않고 보류 | 운영 DB 구조를 바꾸는 첫 단계(1 또는 4) |
| 결제 전에 재고를 30분 잡아 두기 | 유지, T008 결과 뒤 확정 | 3. 재고·장바구니·주문 |
| 1점의 AED 값, 쿠폰·포인트 동시 사용 | 추천값 없음 — 대표 결정 | 4. 쿠폰·포인트 |
| 무료 배송 AED 500의 계산 기준 | 할인 전 상품 합계 | 4. 쿠폰·포인트 |
| 판매 주체와 결제사 | 추천값 없음 — 체크리스트 L02 결정 | 5. 결제 |
| 서버 업체와 지역 | 4GB 한 대, 지역은 지연 측정 뒤 | 6. 운영 서버 |
| Medusa 코드를 둘 GitHub 비공개 저장소 | 만든다 | 6. 운영 서버 |
| 옛 주문·결제 표를 지우는 시점 | 실제 주문이 안정된 뒤 | 8. 정리 |

## 새 결정 기록 초안(ADR-010)

제목: **ADR-010 — 커머스 엔진을 Medusa로 바꾼다**. 상태는 `Proposed`로 시작하며, T012가 시험 결과를 넣어 파일로 만든다.

- **Context**: 주문·예약·결제 기록을 직접 만들었지만 결제사 연결·환불·반품·출고·청구서가 남아 있다. 주문은 닫혀 있고 운영 재고는 0이다(2026-11-30 조회). 지금이 옮길 거래가 가장 적은 때다.

| 대안 | 좋은 점 | 고르지 않은 이유 / 고른 이유 |
|---|---|---|
| **Medusa(제안)** | 주문·재고·환불의 틀과 관리 화면이 있고, 직접 고칠 수 있다 | 서버와 업데이트를 직접 관리해야 하지만 계속 직접 만드는 범위가 줄어든다 |
| 현 구조 + 결제사 연결 | 새 서버가 없다 | 환불·반품·출고·청구서를 계속 직접 만들고 유지해야 한다 |
| Shopify headless | 운영을 맡길 수 있다 | 기존 로그인을 유지하며 연결하기 어렵다 |

- **Decision**: 상품·재고·장바구니·주문·결제·환불은 Medusa, 회원·소셜·리뷰·쿠폰 발급·포인트 원장은 potata가 기준이다. 표는 위 「역할 나누기와 데이터별 단일 기준」을 따른다. 연결 키는 상품 `Product.id`, 회원 `User.id`다. DB는 나누고 브라우저는 Medusa를 직접 부르지 않는다.

| 기존 ADR | 미치는 영향 |
|---|---|
| ADR-004 주문 저장 | 새 주문은 Medusa에 저장한다. 로그인 필수·서버 가격 재확인·주문 당시 값 보존의 원칙은 유지한다 |
| ADR-005 상품 모델 | `Product.id`와 상품 주소를 유지한다. `Product`는 읽기 전용 사본이 된다(B안) |
| ADR-006 로그인 | 바뀌지 않는다. Medusa 고객은 파생 기록이다 |
| ADR-007 사진 저장 | 바뀌지 않는다. Medusa에는 사진 주소만 둔다 |
| ADR-008 상품 기준 | ADR-010을 승인할 때 `Superseded`로 바꾼다. 그전에는 유효하다 |

- **Consequences**: 직접 만들 범위가 줄고 관리 화면이 한 곳이 된다. 대신 서버·DB·백업이 하나씩 늘고, 두 DB 사이의 대조와 Medusa 업데이트가 계속 필요하다.
- **되돌릴 수 없는 지점**: 첫 실제 주문. 그 뒤에는 주문을 닫고 고쳐서 앞으로 간다.

## Prerequisites

- [x] 사용자가 이 계획을 승인한다
- [x] potata 쪽 작업(T005·T006·T011~T013)은 최신 origin/main에서 만든 별도 worktree의 branch `feat/medusa-catalog-reader`에서 한다. `feat/session-check`의 폴더와 commit은 건드리지 않는다. `feat/session-check`가 먼저 병합되면 최신 main을 합쳐 전체 검사를 다시 한다
- [x] 별도 폴더 작업(T001~T004·T007~T010)은 potata 저장소와 겹치지 않아 `feat/session-check`의 병합과 관계없이 시작할 수 있다. T010은 T006을 기다린다
- [x] 이 PC의 Node가 22.22.0 이상이고 Docker가 켜져 있다 — `node -v`, `docker info`

**이 계획이 쓰는 port(모두 127.0.0.1에만 연다)**: Postgres `15461` · Redis `16391` · Medusa `9010`. 이미 쓰는 port 목록과 겹치지 않게 골랐다. 켜기 직전에 비어 있는지 다시 확인하고, 차 있으면 다른 것을 끄지 말고 멈춰 보고한다.
49152 이상은 Windows가 나가는 연결에 임시로 쓰는 범위라, 비어 있다가도 겹칠 수 있어 쓰지 않는다(실제로 55461이 쓰이는 것을 관찰했다).

## 운영 영향

| 항목 | 지금(출처) | 이 변경 뒤 | 한도(출처) | 여유 |
|---|---|---|---|---|
| DB 연결 수 | potata 프로세스당 최대 2(`lib/prisma.ts:18`) | 이 계획: 변화 없음. 전환 뒤: potata는 그대로이고 Medusa는 별도 DB에 프로세스당 기본 최대 10(Medusa 소스와 knex 기본값, 2026-12-27) | potata session pooler 15, DB 사용자별(https://supabase.com/docs/guides/database/connection-management · 2026-12-27). Medusa 전용 DB: 미수집 — 운영 서버 단계에서 DB 설정 조회 | potata: DB를 나누므로 줄지 않음. Medusa: 시험 실측 최대 10개(조회하지 않을 때와 동시 상품 조회 20개 모두, Windows PC에서 짧게 측정, T010 Q14). 운영 여유: 미수집 — 운영 서버 단계에서 Linux로 다시 재고 전용 DB 한도와 비교 |
| 요청당 조회·외부 호출 | Medusa 호출 0회(저장소 검색 0건) | 이 계획: 운영 0회. 전환 뒤(B안 예상): 구경 0회, 담기·주문 때 가격·재고 확인 1회 이상 | 자체 서버라 정해진 호출 한도 없음. 처리량: 미수집 — 운영 서버 단계에서 측정 | 이 계획: 변화 없음 |
| 그 밖의 한도 | Vercel Hobby, Medusa 서버 없음 | 이 계획: 변화 없음. 전환 뒤: 상시 서버 4GB 한 대 | Medusa 메모리 2GB 이상 권장(https://docs.medusajs.com/learn/deployment/general · 2026-12-27). Vercel Hobby는 비상업 용도만(https://vercel.com/legal/terms · 2026-12-27) | 메모리: 시험 실측 조회하지 않을 때 최대 603MB, 동시 상품 조회 20개에서 최대 695MB(Windows PC에서 짧게 측정, 상한은 알 수 없음, T010 Q13). 운영 여유: 미수집 — 운영 서버를 정하기 전에 Linux에서 다시 측정. 판매 전 Vercel 유료 전환 필요 |

- **로그인과 기존 사용자**: 이 계획에서는 다시 로그인하거나 끊기는 사람이 없다. 로그인 코드를 고치지 않는다. 전환 뒤에도 potata 로그인을 유지한다.
- **시험 환경과 운영의 차이**: 시험은 Windows PC·상품 9개·가짜 재고·모의 결제다. 실제 서버의 메모리, 지역 간 지연, 동시 접속, 실제 결제 알림은 드러나지 않는다. 운영 서버 단계에서 다시 잰다.
- **되돌리는 방법**: 기준 — 기존 화면·시험·build 가운데 하나라도 달라지면 되돌린다. 절차 — 새 파일을 되돌리는 PR을 만들고 시험용 서버·DB를 끈다. 돌아오지 않는 것 — 이 계획에는 없다. 전환 뒤에는 첫 실제 주문부터 단순 되돌리기가 불가능하다.
- **배포 뒤 확인**: 이 계획은 화면이 쓰지 않는 모듈과 문서만 더한다. 2026-12-27에 1차 배포를 승격해 운영 자동 연결이 다시 켜진 것으로 본다. 그래서 main 병합을 곧 운영 반영으로 다루고, 병합 승인을 운영 반영 전 마지막 승인으로 삼는다. 병합 직전에 연결 상태를 다시 확인하며, 병합 뒤 배포가 끝나면 기존 읽기 전용 smoke 7/7과 `/api/health` 200을 확인한다. 하나라도 실패하면 이전 배포로 되돌린다.

## Phase 분할 근거

- **Phase 1 (Foundational)**: 결정 문서가 기댈 실제 시험 결과를 만든다. 여기서 멈춰도 potata에는 쓰이지 않는 모듈과 기록만 늘고 운영은 그대로다.
- **Phase 2**: 시험 결과로 결정 문서와 다음 입력을 만든다. 문서만 늘어나며, `Proposed`이므로 ADR-008은 계속 유효하다.

## Test Strategy

- [ ] potata: 기존 Vitest로 단위 시험을 먼저 쓰고 구현한다. 실제 연결 시험은 환경값을 켠 때만 돌고 CI에서는 건너뛴다(기존 `describe.skipIf` 방식)
- [x] `../potata-commerce`: Node 내장 test로 주소 확인·옵션 변환·옮기기 규칙을 시험한다
- [x] 미확인 항목은 시험 script가 `results/*.json`에 판정과 근거를 남긴다. 「불가」도 올바른 결과다. 결과를 맞추려고 기준을 바꾸지 않는다

---

# 섹션 3 — 할 일 (Tasks)

모든 task 공통: Medusa의 명령·설정·workflow 이름은 코딩 직전에 2.25.5 공식 문서와 설치된 소스로 다시 확인한다. 운영·개발 DB 주소를 넣지 않는다. 비밀값을 git·로그·결과 파일에 남기지 않는다. DB를 비우거나 volume을 지우는 명령을 쓰지 않는다.

## Phase 1: 이 PC에서 Medusa 상품을 읽고 미확인 항목을 시험한다

- [x] T001 [P] 별도 폴더에 Medusa 2.25.5를 정확히 고정하고, 이 PC의 주소가 아니면 멈추는 확인을 넣는다 — `../potata-commerce/package.json` `../potata-commerce/medusa-config.ts` `../potata-commerce/src/lib/local-only.ts` `../potata-commerce/.gitignore` `category:ultrabrain`
  - **Goal**: Medusa 관련 패키지가 모두 2.25.5로 고정되고, 설정을 읽는 모든 명령이 주소 확인을 먼저 거친다.
  - **References**: 공식 설치 문서의 backend 구조만 쓴다(쇼핑몰 화면 예제는 설치하지 않는다). 뒤 task가 쓸 npm script 이름을 여기서 모두 만든다: `check:ports` `db:up` `db:down` `db:migrate` `start:local` `setup:local` `seed:extract` `import:dry` `import:apply` `trial:catalog` `trial:order` `trial:customer` `measure` `test`.
  - **Must DO**: `local-only.ts`는 DB·Redis 주소의 host가 `127.0.0.1`, port가 `15461`·`16391`이고 주소 뒤에 추가 옵션(`?…`)이 없을 때만 통과시킨다. `medusa-config.ts` 첫머리에서 부른다. Redis 모듈을 연결하고, 외부로 사용 기록을 보내는 기능은 끈다. `.env*`·`results/`·`node_modules/`는 git에서 뺀다. `git init`은 하되 원격은 만들지 않는다.
  - **Must NOT do**: potata의 `.env*`를 읽거나 복사하지 않는다. `^`·`~` 버전을 쓰지 않는다.
  - **QA**: `npm ls @medusajs/medusa` → `2.25.5` 하나. `grep -nE '"[~^]' package.json` → 출력 없음. `npm test` → 정상 주소 통과, 다른 host·다른 port·`localhost`·`?host=` 추가·빈 값은 모두 거절(5가지), exit 0.

- [x] T002 [P] 시험 전용 Postgres·Redis를 127.0.0.1에만 여는 구성과 port 확인을 만든다 — `../potata-commerce/docker-compose.yml` `../potata-commerce/scripts/check-ports.mjs` `category:quick`
  - **Goal**: 이 계획 전용 이름의 container 2개가 정해진 port로만 뜬다.
  - **Must DO**: Postgres는 potata가 격리 확인에 써 온 17 계열을 쓰되 Medusa 2.25.5의 지원 범위를 먼저 확인한다. port는 `127.0.0.1:15461:5432`, `127.0.0.1:16391:6379`. 시험용 비밀번호는 `.env`에서 읽는다.
  - **Must NOT do**: 다른 container·volume을 멈추거나 지우지 않는다. `0.0.0.0`으로 열지 않는다.
  - **QA**: `npm run check:ports` → 세 port 비어 있음, exit 0. 한 port를 쓰는 중이면 그 번호를 알리고 exit 1. `npm run db:up` 뒤 `docker compose ps` → 2개 healthy이고 주소가 모두 `127.0.0.1`.

- [x] T003 DB를 준비하고 UAE·AED 지역, 판매 채널, 창고, 읽기 key를 만든다 — `../potata-commerce/src/scripts/setup-local.ts` (depends on T001, T002) `category:ultrabrain`
  - **Goal**: 읽기에 필요한 기본값이 한 벌만 있고 서버가 이 PC에서만 응답한다.
  - **Must DO**: 지역은 통화 `aed`·국가 `ae`. 읽기 key(publishable key)는 판매 채널에 연결하고, 지역 번호와 함께 `.env.local`에만 쓴다(T006이 거기서 가져온다). 이름으로 찾아 있으면 다시 만들지 않는다.
  - **QA**: `npm run db:migrate` → exit 0. `npm run setup:local` 두 번 → 두 번째 `created=0`. `npm run start:local` 뒤 `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:9010/health` → `200`. `netstat -ano`에서 9010은 `127.0.0.1`에만 열림. key 없이 `/store/products` 요청 → 4xx.

- [x] T004 potata seed 상품을 뽑아 Medusa로 옮기는 script를 만들고 두 번 실행한다 — `../potata-commerce/scripts/extract-seed.mjs` `../potata-commerce/src/scripts/import-products.ts` `../potata-commerce/src/lib/product-mapping.ts` (depends on T003) `category:ultrabrain`
  - **Goal**: 상품 9개·옵션 40개가 위 「상품·재고 이전과 되돌리기」 규칙대로 들어가고 다시 실행해도 그대로다.
  - **References**: `prisma/seed.ts:4-194`(상품 배열) · `lib/product-variants.ts:30-37`(조합 규칙) · `prisma/migrations/20260826110000_product_variant_inventory/migration.sql:22`(고정 번호 계산).
  - **Must DO**: seed는 import하지 않고 배열 글자만 읽는다. 미리 보기는 DB에 쓰지 않고, 이미 있는 상품은 이름·가격·옵션과 옵션별 재고(인자로 준 수량)까지 견줘 차이를 보여 준다. 재고 수량 인자는 필수이고 시험 값은 `7`이다. 중간에 실패하면 어디까지 됐는지 알리고, 다시 실행하면 빠진 것만 채운다.
  - **Must NOT do**: potata 파일을 고치지 않는다. 값이 다른 기존 상품을 덮지 않는다.
  - **QA**: `npm run seed:extract` → `products=9 variants=40`. `npm run import:dry -- --stock 7` → `create=9 skip=0 variants=40`이고 실행 뒤 Medusa 상품 수 0. `npm run import:apply -- --stock 7` → `create=9`. 같은 명령을 다시 실행 → `create=0 skip=9`. 40개 옵션 재고가 모두 7. 재고 인자를 빼면 exit 1. 이름 하나를 바꾼 뒤 실행 → 차이를 표시하고 exit 1, 값은 그대로(확인 뒤 이름 복구). `npm test` → 빈 사이즈·빈 색상·둘 다 빈 값이 `""`로 되돌아온다.

- [x] T005 [P] potata 서버 전용 읽기 모듈과 단위 시험을 만든다 — `lib/medusa-catalog.ts` `lib/medusa-catalog.test.ts` `category:ultrabrain`
  - **Goal**: 정상·0건·연결 불가·시간 초과·잘못된 응답·가격 누락이 서로 다른 결과로 나온다.
  - **References**: `lib/image-normalize.ts:23-31`(결과 형태) · `lib/email.ts:1`(`server-only`) · `lib/products.ts:60`(나중에 맞출 화면 상품 형태).
  - **Must DO**: 주소·읽기 key·지역·제한 시간을 인자로 받는다. 나눠 받은 목록을 전체 개수만큼 모으고, 모은 수가 전체 개수와 다르면 `invalid-response`다. 결과는 `{ ok: true, value: { products, skipped } }` 또는 `{ ok: false, error: { kind } }`이고 `kind`는 `unavailable`·`timeout`·`http`·`invalid-response`다. 가격이나 `external_id`가 없는 상품은 0원으로 채우지 않고 이유와 함께 `skipped`에 넣는다.
  - **Must NOT do**: 화면·API·`.env.example`에 연결하지 않는다. key를 오류나 로그에 넣지 않는다. 새 패키지를 넣지 않는다.
  - **QA**: `npx vitest run lib/medusa-catalog.test.ts` → 정상 2쪽 합치기, 0건(`ok: true`·빈 목록), 연결 거절, 시간 초과, 500, 깨진 JSON, 개수 불일치, 가격 누락, `external_id` 누락 시험이 모두 통과, exit 0. `npx tsc --noEmit` → exit 0. `grep -rn "medusa-catalog" app components store` → 출력 없음.

- [x] T006 켜 둔 Medusa와 potata seed를 따로 읽어 견주는 시험을 만든다 — `lib/medusa-catalog.integration.test.ts` (depends on T004, T005) `category:ultrabrain`
  - **Goal**: 상품 9개·옵션 40개의 연결 번호·이름·옵션 조합·AED 가격이 전부 같다.
  - **Must DO**: 시험 파일 첫 줄에 `// @vitest-environment node`를 둔다(기본 환경이 jsdom이다). `RUN_MEDUSA_INTEGRATION=1`일 때만 돈다(기존 방식 `lib/order-lifecycle.integration.test.ts:42`). 이때 `MEDUSA_TEST_URL`·`MEDUSA_TEST_PUBLISHABLE_KEY`·`MEDUSA_TEST_REGION_ID` 가운데 빠진 값이 있으면 건너뛰지 않고 실패한다. 값은 `../potata-commerce/.env.local`에서 가져와 그 명령에만 넘기고 potata의 `.env*`에는 쓰지 않는다. 주소가 `127.0.0.1`이 아니면 실패한다. 견줄 값은 `prisma/seed.ts`를 글자로 읽어 직접 만들고, 뽑아 둔 파일(`../potata-commerce`의 결과)을 쓰지 않는다.
  - **QA**: 환경값 4개를 넘겨 `npx vitest run lib/medusa-catalog.integration.test.ts` → 전부 통과, `skipped` 0. 환경값 없이 실행 → 건너뜀, exit 0. `RUN_MEDUSA_INTEGRATION=1`만 넘기고 실행 → 빠진 이름을 알리고 실패. Medusa를 끄고 실행 → 대조가 `unavailable`로 실패한다(빈 목록으로 통과하면 안 된다). 확인 뒤 다시 켠다.

- [x] T007 상품·재고의 미확인 항목 Q01~Q05를 시험한다 — `../potata-commerce/src/scripts/trial-catalog.ts` (depends on T004) `category:ultrabrain`
  - **Goal**: 항목마다 `가능`·`불가`·`조건부`와 관찰한 값이 `results/catalog.json`에 있다.
  - **Must DO**: Q01 `external_id`로 상품 하나를 찾을 수 있나 · Q02 빈 옵션이 저장 뒤 원래 값으로 돌아오나 · Q03 읽기 key로 옵션 재고 수량을 받을 수 있고 어떤 설정이 필요한가 · Q04 이름·가격·재고를 각각 바꿀 때 어떤 변경 알림(event)이 오나 · Q05 재고 수량을 보존한 채 옵션만 품절로 표시할 수 있나.
  - **QA**: `npm run trial:catalog` → `judged=5`, exit 0. 시험 상품은 `TRIAL-` 연결 번호를 쓰고 끝나면 그 상품만 지운다. 끝난 뒤 `npm run import:dry -- --stock 7` → `create=0 skip=9 variants=40`, 차이 0(상품·옵션·재고 7이 그대로).

- [x] T008 주문·배송비·할인의 미확인 항목 Q06~Q10을 시험한다 — `../potata-commerce/src/scripts/trial-order.ts` (depends on T004, T007) `category:ultrabrain`
  - **Goal**: 항목마다 판정과 관찰한 값이 `results/order.json`에 있다.
  - **Must DO**: 모의 결제를 쓰고, `TRIAL-` 연결 번호의 시험 상품으로만 주문한다. 끝나면 그 상품만 정리한다. Q06 재고 예약이 담기·결제 시작·주문 완료 중 언제 생기나 · Q07 상품 합계 499/500/501에서 배송비가 30/0/0인가 · Q08 한 주문에 한 번만 쓰는 고정 금액 할인이 되고, 같은 할인을 두 번 쓰면 거절되나 · Q09 비율 할인에 최대 금액 상한을 둘 수 있나 · Q10 취소하면 재고 예약과 할인 사용 횟수가 돌아오나.
  - **Must NOT do**: 실제 결제사 key를 쓰지 않는다. 메일 등 외부 발송을 연결하지 않는다.
  - **QA**: `npm run trial:order` → `judged=5`, exit 0. Q08은 같은 할인으로 동시에 주문 2건을 보내 성공이 몇 건인지 적는다. Q10은 취소 전·후 숫자를 함께 적는다. 끝난 뒤 `npm run import:dry -- --stock 7` → `create=0 skip=9 variants=40`, 차이 0(상품·옵션·재고 7이 그대로).

- [x] T009 potata 회원 번호로 Medusa 고객을 연결하는 작은 시험 Q11~Q12를 한다 — `../potata-commerce/src/modules/auth-potata/service.ts` `../potata-commerce/src/modules/auth-potata/index.ts` `../potata-commerce/src/scripts/trial-customer.ts` `../potata-commerce/medusa-config.ts` (depends on T003) `category:ultrabrain`
  - **Goal**: Q11 전용 확인 모듈로 `User.id`와 고객을 연결할 수 있나, Q12 potata 서버가 그 고객으로 장바구니를 만들 수 있나의 판정이 `results/customer.json`에 있다.
  - **References**: https://docs.medusajs.com/resources/references/auth/provider · https://docs.medusajs.com/resources/commerce-modules/auth/authentication-route
  - **Must DO**: 이 PC에서 만든 난수 key로 서명하고 유효 시간이 짧은 확인값을 쓴다. 대상(`potata-commerce`)·만료·서명을 모두 확인한다. 가짜 회원만 쓴다. 안 되면 `불가`와 대안(서버가 관리 API로 고객을 지정)의 가능 여부를 적는다.
  - **Must NOT do**: potata의 `auth.ts`·`NEXTAUTH_SECRET`·실제 회원 정보를 쓰지 않는다. 이메일로 연결하지 않는다.
  - **QA**: `npm run trial:customer` → `judged=2`, exit 0. 같은 회원의 첫 연결 10개 동시 요청 → 고객 1명. 서명 변경·만료·다른 대상 → 모두 거절. 회원 A의 연결로 B의 장바구니 조회 → 거절. 연결을 지운 뒤 같은 이메일의 새 회원 번호 → 옛 고객에 붙지 않는다.

- [x] T010 메모리와 DB 연결 수 Q13~Q14를 재고, 켠 것을 모두 끈다 — `../potata-commerce/scripts/measure.mjs` (depends on T006, T007, T008, T009) `category:quick`
  - **Goal**: Q13 메모리와 Q14 DB 연결 수가 `results/measure.json`에 측정 환경과 함께 있고, 직접 켠 서버·DB가 꺼져 있다.
  - **Must DO**: 운영용 build를 한 프로세스(`shared`)로 켠 뒤 대기 상태와 동시 상품 조회 20개 상태를 각각 3번 재고 가장 큰 값을 적는다. DB 연결 수는 `pg_stat_activity`에서 이 시험 DB만 센다.
  - **Must NOT do**: 직접 켜지 않은 process·container를 끄지 않는다. volume을 지우지 않는다.
  - **QA**: `npm run measure` → `judged=2`, exit 0. `npm run db:down`과 Medusa 종료 뒤 `npm run check:ports` → 세 port 비어 있음. `docker compose ps -q` → 출력 없음.

- [x] T011 시험 결과 14개를 공개해도 되는 문서로 정리한다 — `docs/research/medusa-local-trial.md` (depends on T006, T007, T008, T009, T010) `category:writing`
  - **Goal**: Q01~Q14 표에 질문·판정·관찰한 값·영향을 받는 전환 단계가 있다.
  - **Must DO**: 버전·확인 날짜·측정 환경·다시 실행하는 명령을 적는다. 추정은 추정으로 표시한다.
  - **Must NOT do**: key·개인 경로·원문 로그를 넣지 않는다. 시험하지 않은 것을 확인한 것처럼 적지 않는다.
  - **QA**: `grep -oE '^\| Q(0[1-9]|1[0-4]) ' docs/research/medusa-local-trial.md | sort -u | wc -l` → `14`. 각 판정이 `results/*.json`과 같다.

**Checkpoint**: `npx tsc --noEmit`·`npm run lint`·`npm run test`가 모두 exit 0이고, T006의 실제 연결 시험이 통과한 기록이 있으며, 시험용 port 3개가 비어 있다. potata 화면은 이전과 같다.

## Phase 2: 결정 문서와 다음 단계의 입력을 만든다

- [x] T012 시험 결과를 반영해 ADR-010을 `Proposed`로 만든다 — `docs/adr/adr-010-commerce-engine-medusa.md` (depends on T011) `category:ultrabrain`
  - **Goal**: 위 「새 결정 기록 초안(ADR-010)」의 모든 항목과 데이터별 단일 기준 표가 시험 결과와 맞는 한 문서가 된다.
  - **References**: `docs/adr/adr-008-product-ssot.md`(문서 형식) · `docs/adr/adr-004-order-json-snapshot.md` · `docs/research/medusa-local-trial.md`.
  - **Must DO**: 읽기 방식 A/B와 할인 방식의 제안을 Q 번호로 뒷받침한다. `불가`가 역할 분담을 바꾸면 그 사실을 맨 위에 적고 사용자에게 알린다. 되돌릴 수 없는 지점을 적는다.
  - **Must NOT do**: `Accepted`로 적지 않는다. ADR-008을 고치지 않는다.
  - **QA**: `grep -n "Proposed" docs/adr/adr-010-commerce-engine-medusa.md` → 1줄 이상. ADR-004·005·006·007·008이 모두 나온다. `git diff --exit-code origin/main -- docs/adr/adr-008-product-ssot.md` → exit 0.

- [x] T013 바뀌는 문서·코드 항목 목록과 상품 전환 계획의 입력을 만든다 — `docs/work-plans/medusa-transition-inputs.md` (depends on T011, T012) `category:writing`
  - **Goal**: ADR-010이 승인되면 무엇을 고치는지와 상품 전환 계획을 바로 쓸 수 있는 입력이 한 문서에 있다.
  - **Must DO**: ① roadmap·계약 5개·체크리스트에서 바뀌는 항목마다 지금 문구, 바뀔 내용, 바뀌는 단계를 적는다. 체크리스트는 최소한 migration 3개·`COMMERCE_SCHEMA_READY`·예약 만료·주문 조회와 취소·결제사·실재고·출고·구매 리뷰·외부 백업·감시·탈퇴·쿠폰과 포인트(L32)를 다룬다. ② 상품 전환 입력으로 읽기 방식, 상품을 직접 다루는 19개 파일의 처리, 캐시 갱신, 한/영 설명·사이즈 가이드·할인 전 가격·상품 9 사진의 처리, Medusa 없는 build, 남은 결정을 적는다.
  - **Must NOT do**: 기존 문서를 고치지 않는다. 다음 단계를 승인된 것처럼 적지 않는다.
  - **QA**: `grep -rnlE "(prisma|tx|db)\.(product|productVariant)\." app lib prisma --include=*.ts --include=*.tsx`에서 시험 파일을 뺀 목록이 문서의 파일 목록과 같다. 계약 5개와 체크리스트의 파일 이름이 모두 나온다.

**Checkpoint**: ADR-010은 `Proposed`이고 ADR-008은 그대로다. `git diff --name-status origin/main...HEAD`에 추가(`A`)만 있다. 다음 단계는 사용자가 ADR-010을 승인하고 별도 계획을 승인해야 시작한다.

---

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 별도 폴더의 시작점 |
| T002 | None | T001과 다른 파일 |
| T003 | T001, T002 | 설정과 DB가 모두 필요 |
| T004 | T003 | 지역·판매 채널·창고가 있어야 상품을 넣는다 |
| T005 | None | 가짜 응답으로 시험하므로 서버가 필요 없다 |
| T006 | T004, T005 | 옮긴 상품과 읽기 모듈을 견준다 |
| T007 | T004 | 옮긴 상품과 설정 위에서 시험한다 |
| T008 | T004, T007 | 같은 시험 DB의 재고를 바꾸므로 차례로 한다 |
| T009 | T003 | 서버와 기본값이 필요하다 |
| T010 | T006, T007, T008, T009 | 모든 시험 뒤에 재고 끈다 |
| T011 | T006, T007, T008, T009, T010 | 결과를 모은다 |
| T012 | T011 | 시험 결과가 근거다 |
| T013 | T011, T012 | 결정 문서의 제안을 입력으로 쓴다 |

---

## Parallel Execution Graph

```
Phase 1:
├── T001 [P] (deps: 없음)
├── T002 [P] (deps: 없음)
├── T005 [P] (deps: 없음 — 별도 worktree에서, feat/session-check 병합을 기다리지 않음)
├── T003 (deps: T001, T002)
├── T004 (deps: T003)
├── T006 (deps: T004, T005)
├── T007 (deps: T004)
├── T008 (deps: T004, T007)
├── T009 (deps: T003)
├── T010 (deps: T006, T007, T008, T009)
└── T011 (deps: T006, T007, T008, T009, T010)

Phase 2:
├── T012 (deps: T011)
└── T013 (deps: T011, T012)

Critical Path: T001 → T003 → T004 → T007 → T008 → T010 → T011 → T012 → T013
```

---

## Category + Skills

| Task | Category | Category Reason | Skills |
|------|----------|----------------|--------|
| T001 | ultrabrain | 잘못된 DB에 닿지 않게 하는 확인 | - |
| T002 | quick | 구성 파일과 작은 확인 script | - |
| T003 | ultrabrain | 여러 Medusa 모듈의 기본값 연결 | - |
| T004 | ultrabrain | 데이터 이전과 재실행 규칙 | - |
| T005 | ultrabrain | 오류 구분과 외부 응답 검증 | - |
| T006 | ultrabrain | 독립된 원본 대조 | - |
| T007 | ultrabrain | 엔진 동작 판정 | - |
| T008 | ultrabrain | 주문·할인 동작 판정 | - |
| T009 | ultrabrain | 회원 확인과 권한 | - |
| T010 | quick | 측정과 종료 | - |
| T011 | writing | 결과 문서 | - |
| T012 | ultrabrain | 구조 결정 문서 | - |
| T013 | writing | 변경 목록과 입력 | - |

---

## Final Verification

- [x] F1. `npx tsc --noEmit` · `npm run lint` · `npm run test`를 potata에서 실행한다 → 모두 exit 0, lint 오류 0
- [x] F2. 별도 폴더에서 `npm test`를 실행하고, 환경값을 켠 T006 시험과 두 번째 `npm run import:apply -- --stock 7`의 최종 기록을 확인한다 → 상품 9·옵션 40 일치, 두 번째 `create=0 skip=9`
- [x] F3. Medusa를 끈 상태의 T006 기록을 확인한다 → 빈 목록이 아니라 `unavailable`
- [x] F4. `git diff --name-status origin/main...HEAD | grep -v '^A'` → 출력 없음(기존 파일 변경 0). 추가된 파일은 이 계획서, `lib/medusa-catalog*` 3개, 시험 결과·ADR-010·전환 입력 문서뿐이다
- [x] F5. 공개 문서 낱말 검사: `grep -nEi '공(격)|탈(취)|우(회)|취(약)|도(배)|독(점)|hi(jack)|by(pass)|stat(e)/' docs/work-plans/medusa-integration.md docs/work-plans/medusa-transition-inputs.md docs/research/medusa-local-trial.md docs/adr/adr-010-commerce-engine-medusa.md` → 출력 없음. 다른 프로젝트의 이름·비용, 비밀값, 운영 식별자가 없는 것을 눈으로도 확인한다
- [x] F6. 의도 검증(validator)이 계획·시험 결과·코드·문서를 견준다 → `INTENT_PASS`. Q01~Q14 판정이 결과 파일과 같고, 미확인을 사실로 적은 곳이 없다
- [x] F7. ADR-010이 `Proposed`이고 ADR-008이 그대로이며, 전환 입력 문서에 바뀌는 항목과 상품 전환 입력이 모두 있다
- [x] F8. 별도 폴더에서 `npm run check:ports`를 실행한다 → 직접 켠 서버·DB가 꺼져 세 port가 비어 있음
- [x] F9. (PR 뒤) PR의 CI가 모두 통과하고, 실제 연결 시험은 건너뛴 것으로 나온다

---

## Decisions

- 2026-12-27 사용자: potata에 Medusa를 연결한다. 관리 화면은 메두사 관리자, 서버는 직접 관리, 쿠폰·포인트는 첫 판매부터.
- 2026-12-27: 실행 범위는 Phase 1·2다. 이후 단계는 별도 계획과 승인을 받는다.
- 2026-12-27: 버전은 2.25.5로 정확히 고정한다. 2.25.4의 요청 처리 수정이 포함돼 있다.
- 2026-12-27 사용자: 「PR까지 진행해」 — potata 쪽 작업은 `feat/session-check`의 병합을 기다리지 않고 별도 worktree에서 PR까지 진행한다. 이유: 새로 만드는 파일 6개가 그 branch의 변경 파일과 겹치지 않는다. 그 branch가 `vitest.config.mts`를 바꾸므로 먼저 병합되면 최신 main을 합쳐 전체 검사를 다시 한다. 병합은 따로 승인을 받는다.
- **가정**(다르면 승인 때 알려 주세요):
  - 시험용 Medusa는 저장소 옆 별도 폴더 `../potata-commerce`에 둔다. GitHub 비공개 저장소는 별도 승인 뒤 만든다.
  - 읽기 모듈은 새 패키지 없이 `fetch`로 만들고 화면에 연결하지 않는다.
  - 쿠폰 발급과 포인트 원장은 potata에 두고, Medusa에는 계산된 고정 금액 할인만 보낸다.
  - 리뷰·문의·찜·최근 피팅·조회수·평점·사이즈 가이드는 potata에 남고 `Product` 행·id·주소를 유지한다.
  - 연결 키는 상품 `external_id` = `Product.id`, 회원 = `User.id`다. DB는 나누고 브라우저는 Medusa를 직접 부르지 않는다.
  - 사진은 지금의 저장 주소를 유지한다. 판매 정책(배송비·수량·주문 한도·UAE 주소)도 유지한다.
  - 주문은 전환 내내 닫아 둔다.

## Implementation Log

_(Phase 시작 후 누적)_
