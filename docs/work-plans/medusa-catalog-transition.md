---
title: "Medusa 상품 전환 — Medusa에서 고친 상품이 potata 화면에 보이게"
created: 2026-12-28
updated: 2026-12-28
status: draft
risk: 1
goal_source: "Medusa 정식으로 쓰기로 승인, 다음 단계 계획 세워줘 (사용자, 2026-12-27)"
---

# Work Plan: Medusa 상품 전환(ADR-010 전환 순서의 1단계)

> **이 계획이 끝나도 운영 화면은 바뀌지 않는다. 이 PC에서 확인한다.** 운영에서 켜는 일은 7단계의 별도 계획과 승인으로 한다.

---

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview

- **Objective**: Medusa 관리자에서 등록하고 고친 상품(이름·가격·옵션·설명·사진·분류·노출·재고·수동 품절)이 이 PC의 potata 목록·상세·검색에 자동으로 똑같이 보이고, 그동안 potata 관리자에서는 같은 값을 고칠 수 없게 한다.
- **Scope**:
  - **IN**
    - Medusa 관리자 화면 시험과 읽기 규칙 확정, 읽기 모듈(`lib/medusa-catalog.ts`) 확장
    - Medusa → potata `Product`·`ProductVariant` 한 방향 사본 갱신, 갱신 주소, 잠금, 캐시 비우기, 멈춤 장치
    - Medusa 쪽 변경 알림·15분 정기 갱신·연결 번호 자동 채우기·상품 정보 입력 칸·사진 올리기
    - potata 관리자의 상품·재고 쓰기 막기, 두 쪽의 차이 표시, 사이즈 가이드 입력 분리, seed 막기
    - 관련 문서
  - **OUT**
    - 운영 Medusa 서버와 유료 가입, 원격 저장소 만들기(6단계) · 운영 상품 옮기기와 운영에서 켜기(7단계)
    - 회원 연결(2) · 장바구니·주문·재고 차감 전환(3) · 쿠폰·포인트(4) · 결제(5) · 옛 코드 삭제(8)
    - potata DB 구조 변경, potata의 새 의존성, 운영 환경값 추가, 운영 DB 조회와 변경
    - 옵션마다 다른 가격(사용자 결정: 한 상품 한 가격)

## 위험 등급 근거

- risk 1: 서버 사이의 비밀값과 관리자 쓰기 막기를 다루지만, 운영에서는 설정이 없어 꺼져 있고 PR을 되돌리면 원래대로 돌아간다.

## 사전 조사

| 조사 | 한 일(누가 · 무엇으로) | 결과 | 계획에 반영한 곳 |
|---|---|---|---|
| 겹침 — 진행 중 계획 | 주 모델 · `docs/work-plans` 32개 | 같은 기능의 진행 중 계획 0건. 끝난 시험 계획 `medusa-integration.md`는 입력으로 재사용 | Research Findings · T002 |
| 겹침 — 열린 PR·branch | 주 모델 · `gh pr list --state open` 3건 · 병합 안 된 branch 7개 · 지금 branch `feat/session-state` 제외 | 상품 코드를 만지는 열린 PR 0건. #99·#100은 순서: 이 계획보다 먼저 병합. 로컬 branch `fix/audit-remediation-local`이 `lib/products.ts`와 관리자 상품 route를 만짐 → 순서: 이 계획이 끝난 뒤 다시 판단. #64는 광고 영상 자료로 파일이 겹치지 않음 | Prerequisites |
| 겹침 — 기존 코드 | explore + 주 모델 · 검색어 `webhook` `cron` `timingSafeEqual` `productVariant.upsert` | 사본 갱신·상품 알림 수신 0건. 재사용: `lib/medusa-catalog.ts`, `lib/request-body.ts:51`, `lib/server-log.ts:105`, `lib/commerce-schema.ts:4`, `app/api/orders/reservations/expire/route.ts:9` | T004 · T008 · T009 (`lib/request-body.ts`는 갱신 주소가 본문을 읽지 않아 T013에서만 쓴다) |
| 맥락·위치 | explore · 주 모델이 근거 38곳 대조(불일치 0) | 상품 쓰기 경로와 캐시 위치 확인. 통합 시험은 `describe.skipIf`와 환경값으로 켠다. 영향 건수: 직접 19건(`git grep -lE "\b(prisma\|tx\|db\|client)\.(product\|productVariant)\." -- "*.ts" "*.tsx" "*.js" "*.jsx" ":!*.test.*" ":!*.spec.*"`) · 감싼 모듈 37건(`git grep -lE "/(products\|admin-product-catalog\|admin-product-image\|inventory-adjustment-service\|order-service\|reviews\|medusa-catalog\|admin-inventory\|admin-dashboard\|operations-assistant)['\"]" -- "*.ts" "*.tsx" "*.js" "*.jsx" ":!*.test.*" ":!*.spec.*"`) · 테스트 63건(`git grep -lE "\.(product\|productVariant)\b\|/(products\|admin-product-catalog\|admin-product-image\|inventory-adjustment-service\|order-service\|reviews\|medusa-catalog\|admin-inventory\|admin-dashboard\|operations-assistant)['\"]" -- "*.test.*" "*.spec.*"`) | T005 · T010 · T011 · T012 · Decisions(고치지 않는 파일) |
| 외부 | librarian(새 기술·방식 선택, 운영 한도) · 깊이: 정밀(A 바꾸기 어렵다 — 두 앱을 함께 고쳐야 한다) · 공식 페이지 15개 열람 · 패키지 저장소 명령 5번 | 아래 「기술 선택」. 조사는 보통 깊이로 했고 정밀 항목은 다 채우지 못함(미확인: 알림의 순서 보장과 중복 전달, 가격만 바꾼 때의 알림 도착) → 승인 전에 정밀 조사로 보충 | 기술 선택 · 운영 영향 · Prerequisites · T016 |

감싼 모듈의 수에는 주소 문자열이 우연히 맞은 파일이 섞여 있을 수 있다.

### 기술 선택

| 고른 것 | 버전 | 근거 URL · 확인 날짜 | 대안과 버린 이유 |
|---|---|---|---|
| Medusa subscriber로 변경 알림 + 재시도 설정 | 2.25.5(2026-12-25 릴리스, 폐기 표시 없음) | https://docs.medusajs.com/resources/infrastructure-modules/event/redis · 2026-12-27 — "it doesn't retry the subscriber." (기본은 재시도 없음, 소스 기본값 `attempts: 1`) | workflow step 재시도: 변경 지점마다 연결해야 한다. 정기 읽기만: 반영이 늦다(보조로 함께 쓴다) |
| Medusa scheduled job으로 정기 갱신 | 2.25.5 | https://docs.medusajs.com/learn/fundamentals/scheduled-jobs · 2026-12-27 — "Medusa doesn't guarantee that a job's executions never overlap" → 받는 쪽 잠금 필요 | Vercel Cron: 무료 요금제는 하루 1번(https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing · 2026-12-27) |
| 알림 확인은 기존 Bearer 비밀값 방식 | 저장소의 기존 방식 | https://raw.githubusercontent.com/standard-webhooks/standard-webhooks/main/spec/standard-webhooks.md · 2026-12-27(대안 규격 확인) | Standard Webhooks(`standardwebhooks` 1.4.2, 2026-12-04): 알림에 내용이 없어 본문 서명의 이득이 작고 새 의존성이 필요하다. 알림에 내용을 싣게 되면 다시 검토한다 |

## Success Criteria

- [ ] Medusa에서 상품을 고치거나, 새로 만들거나, 숨기면 potata의 목록·상세·검색에 모두 반영된다(알림이 도착하고 갱신이 끝나면 60초 안, 알림이 사라지면 16분 안)
- [ ] 두 쪽의 이름·가격·옵션·설명(한/영)·사진·분류·브랜드·할인 전 가격·할인율·태그·노출·재고·수동 품절이 전부 같다
- [ ] 같은 갱신을 두 번 하면 두 번째 쓰기는 0건이고, 동시에 두 개가 와도 마지막 값은 Medusa의 최신 값이며, 중간에 실패하면 하나도 바뀌지 않는다
- [ ] 상품이나 재고가 한꺼번에 사라진 것처럼 보이면 갱신이 멈추고, 관리자가 내용을 확인한 뒤에만 통과된다
- [ ] Medusa 관리자에서 사진을 올린 새 상품이 potata에 사진과 함께 보인다
- [ ] Medusa를 끈 상태에서도 목록·상세·검색이 열리고 production build가 통과한다
- [ ] 설정이 켜져 있으면 potata의 상품·재고 쓰기를 서버가 거절하고, 사이즈 가이드 입력은 계속 된다
- [ ] 설정이 없으면 갱신 주소는 503이고 DB와 캐시를 건드리지 않으며, 기존 화면과 시험이 지금과 같다

**Gap Probe(전부 통과해도 목표를 놓치는 경우)**

| 어긋날 수 있는 경우 | 넣은 확인 |
|---|---|
| 목록만 보고 통과시켰는데 상세 화면은 1시간 동안 옛 값이다 | 상세 주소마다 따로 캐시를 비우고, production build를 켠 상태에서 목록·상세·검색을 각각 본다(T010·T022) |
| 옮기기 프로그램이 만든 상품만 확인해서, 관리자 화면에서 직접 만든 상품은 부가 정보가 없어 빠진다 | 관리자 화면에서 만든 상품을 기준으로 규칙을 정하고(T002), 마지막에도 관리자 화면에서 새로 만든다(T022) |
| 늦게 끝난 옛 읽기가 새 값을 덮는다 | Medusa를 읽기 **전에** 잠금을 잡고, 읽기를 일부러 늦춘 동시 실행을 시험한다(T008·T011) |
| 새 쓰기 경로가 나중에 생겨 막기에서 빠진다 | 상품·옵션을 쓰는 코드의 위치를 정적 검사로 고정한다(T012) |

## Context

### Project Context (from docs/)

- **Product Goal**: 한국→UAE 패션 커머스·SNS의 판매 시작. 상품 관리를 Medusa 한 곳으로 모으는 첫 단계다.
- **ADR Constraints Applied**: ADR-010(기준은 Medusa, 한 방향 사본, 연결 번호 = `Product.id` = `external_id`, 브라우저는 Medusa를 직접 부르지 않음, DB 분리, 7단계 전까지 운영은 그대로) · ADR-005(상품 id·주소 유지, 분류 6종) · ADR-006(로그인 유지) · ADR-007(사진은 potata 저장소) · ADR-009(운영 DB 변경 절차). ADR-008은 ADR-010으로 대체됐다.
- **Aligned with Existing Plans**: 끝난 `medusa-integration.md`의 시험 환경·읽기 모듈·입력 문서를 이어서 쓴다. `offsite-backup.md`와는 겹치지 않는다.

### Interview Summary

- **가격**: 한 상품 한 가격. 옵션마다 가격이 다르면 그 상품은 갱신하지 않고 알린다.
- **사진**: Medusa 관리자에서 바로 올리는 기능을 이번에 넣는다. 이 PC의 시험용 저장소로 확인하고, 실제 저장소 연결은 6단계다.
- **앞서 정한 것**: 상품·재고·주문 관리는 Medusa 관리자, 서버는 직접 관리, 쿠폰·포인트는 첫 판매부터.

### Research Findings

- Medusa의 상품 응답에는 부가 정보·재고·재고 관리 여부가 기본으로 들어 있지 않다. 요청 항목에 더하지 않으면 오류 없이 빠지므로, 빠진 값과 「0」을 구분해 읽어야 한다.
- 재시도 횟수는 subscriber마다가 아니라 알림 모듈 전체의 설정(`jobOptions`)으로 정한다. 이미 성공한 subscriber는 다시 부르지 않는다(2.25.5 소스).
- 시험용 사진 저장소는 주소를 `http`로 만든다. potata가 허용하는 사진 주소는 정해진 `https` 주소뿐이라 이 PC에서만 여는 조건이 필요하다.
- 홈·브랜드·랭킹·쇼핑 화면은 이미 30분, 상세 화면은 1시간마다 다시 만들어진다. 목록 캐시의 시간 제한을 30분으로 맞추면 화면을 다시 만드는 횟수가 늘지 않는다.
- 사이즈 가이드는 지금 상품 등록 때만 넣을 수 있고 수정 화면에는 입력 칸이 없다. 등록을 막으면 넣을 곳이 없어지므로 따로 만든다.

### Metis Review

| 지적 | 계획에 반영한 것 |
|---|---|
| 상세 화면은 이름표를 비워도 바뀌지 않는다 | 바뀐·새·숨긴 상품마다 상세 주소를 비운다(T010) |
| 읽은 뒤 잠그면 옛 값이 새 값을 덮는다 | 읽기 전에 잠그고, 못 잡으면 실패로 답한다(T008·T009) |
| 저장 뒤 캐시 비우기가 실패할 수 있다 | 목록 캐시에 30분 제한, 관리자의 「지금 맞추기」는 캐시도 비운다(T010·T014) |
| 수동 품절을 읽기 key로 구분할 수 없다 | 옵션 부가 정보로 표시하고 T002에서 확정한다 |
| 관리자 화면에서 만든 옵션에는 potata 부가 정보가 없다 | 실제 옵션 값을 기준으로 읽는다(T004) |
| 연결 번호를 넣을 칸이 없다 | 비어 있을 때만 자동으로 채운다(T017) |
| 「설정 하나로 되돌리기」의 뜻이 모호하다 | 아래 「켜기·끄기와 되돌리기」에 적었다 |

---

# 섹션 2 — 어떻게 (How)

## Approach

1. Medusa가 「바뀌었다」고만 알린다. 내용은 싣지 않는다. potata가 전체 상품을 다시 읽어 차이만 쓴다. 그래서 알림의 순서가 바뀌거나 같은 알림이 두 번 와도 결과는 같다. 순서와 중복에 대한 Medusa의 보장에 기대지 않는다.
2. 한 번의 갱신은 **잠금 → Medusa 읽기 → 사본 읽기 → 차이 계산 → 멈춤 확인 → 쓰기 → 저장 확정 → 캐시 비우기** 순서다. 잠금부터 쓰기까지 하나의 DB transaction 안에 있다.
3. 차이 계산은 DB와 네트워크를 쓰지 않는 순수 함수로 나눈다. 갱신·관리자 화면의 비교·시험이 같은 함수를 쓴다.
4. 15분마다 도는 정기 갱신이 사라진 알림을 메운다. 갱신 주소는 같다.
5. 켜는 설정이 없으면 새 코드는 아무 일도 하지 않는다. 그래서 단계마다 main에 병합해도 운영은 그대로다(예외 하나는 「운영 영향」의 목록 캐시 시간 제한).

### 켜기·끄기와 되돌리기

| 설정(서버 전용) | 뜻 |
|---|---|
| `CATALOG_SOURCE` | 정확히 `medusa`일 때만 켜진다. 그 밖의 값과 빈 값은 모두 꺼짐이다 |
| `MEDUSA_URL` · `MEDUSA_PUBLISHABLE_KEY` · `MEDUSA_REGION_ID` | 읽을 곳. 하나라도 없으면 갱신은 503이고, 관리자 쓰기는 계속 막혀 있다 |
| `CATALOG_SYNC_SECRET` | 갱신 주소의 비밀값, 32자 이상 |

**설정 하나로 되돌리기** = `CATALOG_SOURCE`를 비운다. 갱신이 멈추고 potata 관리자의 쓰기가 다시 열린다. **값은 마지막 사본 그대로이며 옛 값으로 돌아가지 않는다.** Medusa에서 만든 상품도 남는다.

### 갱신 규칙

| 상황 | 처리 |
|---|---|
| 읽는 옵션 값 | 실제 옵션 값(`Size`·`Color`)을 쓴다. `Default`만 `""`로 되돌린다. 옵션이 없는 상품의 기본 모양은 T002에서 확인해 같은 규칙에 넣는다. 다른 이름의 옵션이 있으면 그 상품을 건너뛴다 |
| 건너뛰는 상품(`skipped`) | 연결 번호 없음·겹침·형식 틀림 · 옵션 없음·겹침 · 가격 없음·옵션마다 다름 · 재고 수량 없음 또는 재고 관리 꺼짐 · 브랜드·분류·사진 없음 또는 형식 틀림. **옛 값과 노출 상태를 그대로 두고**, 사본에 없던 상품이면 만들지 않는다. 이유는 관리자 화면에 보인다 |
| 응답에 없는 상품 | 행을 지우지 않고 노출만 끈다. 다시 나타나면 켠다 |
| 사라진 옵션 | 행을 지우지 않고 재고 0, `sizes`·`colors`에서 뺀다. 옵션 이름을 바꾸면 potata에서는 새 옵션이다 |
| 새 옵션 | 재고와 수동 품절을 항상 적는다. DB 기본값 5에 맡기지 않는다 |
| 덮지 않는 값 | 사이즈 가이드 · 평점 · 리뷰 수 · 조회수 · `createdAt` · `isNew`·`isBest`·`isHot` |
| 재고 이력 | `InventoryAdjustment`에 남기지 않는다. 이력의 기준은 Medusa다 |
| 부가 정보 이름 | 상품: `brand` `category` `original_price` `discount_rate`(이미 씀) · `description_ko` `description_en` `tags`(새로). 옵션: `potata_sold_out` |
| 사진 주소 | `https`이고 `next.config.ts`가 허용하는 곳만. 예외 두 가지: 상품 9처럼 `/products/`로 시작하는 potata 안의 그림 파일, 그리고 `MEDUSA_URL`이 `127.0.0.1`일 때 그 주소의 `/static/` |

### 멈춤 장치

아래에 하나라도 맞으면 **아무것도 쓰지 않고** 409로 답하고 로그에 이유 코드와 개수만 남긴다.

| 이유 | 기준 |
|---|---|
| 상품이 모두 사라짐 | 노출 중인 사본이 있는데 Medusa의 상품이 0개 |
| 많은 상품이 한꺼번에 사라짐 | 숨길 상품이 3개 이상이고 노출 중인 상품의 20% 이상 |
| 재고가 모두 0 | 사본에는 재고가 있는데 읽은 재고의 합이 0 |
| 많은 재고가 한꺼번에 0 | 재고가 있던 옵션 가운데 0이 되는 것이 10개 이상이고 절반 이상 |

**사람이 통과시키는 방법**: 관리자 화면이 바뀔 내용과 그 내용의 확인 번호(digest)를 보여 준다. 관리자가 「확인하고 적용」을 누르면 potata가 다시 읽고, 확인 번호가 같을 때만 적용한다. 그 사이 내용이 바뀌었으면 거절하고 새 내용을 보여 준다. 처음 켤 때도 같은 방법을 쓴다.

`COMMERCE_ORDERS_ENABLED=true`이거나 ACTIVE 재고 예약이 있으면 확인 번호와 관계없이 거절한다. 예약 조회는 `commerceSchemaReady()`일 때만 한다.

### 응답과 재시도

| 결과 | 답 | Medusa가 하는 일 |
|---|---|---|
| 갱신함 또는 차이 없음 | 200 | 끝 |
| 설정 없음 | 503 | 다시 시도 |
| 비밀값 틀림 | 401 | 다시 시도 뒤 기록 |
| 다른 갱신이 진행 중 | 503 `SYNC_BUSY` | 다시 시도. 먼저 돈 갱신이 바뀌기 전 값을 읽었을 수 있기 때문이다 |
| Medusa를 못 읽음 | 502 | 다시 시도 |
| 멈춤 장치 또는 주문 열림 | 409 `SYNC_NEEDS_REVIEW`·`ORDERS_ACTIVE` | 다시 시도하지 않고 오류로 기록 |
| 저장 실패, 또는 저장 뒤 캐시 비우기 실패 | 500 | 다시 시도 |

재시도는 모두 5번 부르는 것이고, 간격은 2초부터 두 배씩이다. 그래도 실패하면 15분 정기 갱신이 메운다.

### 화면에 보이는 시간

| 경우 | 최대 시간 |
|---|---|
| 알림이 도착해 갱신이 끝남 | 새로 연 화면은 바로, 열려 있던 화면은 60초(`CatalogRefresh`) |
| 알림이 사라짐 | 15분 + 열려 있던 화면 60초 |
| 저장은 됐는데 캐시 비우기가 실패함 | 목록은 30분 캐시와 30분 화면 주기를 합쳐 약 1시간, 상세는 약 1시간. 만료된 뒤 첫 방문은 옛 화면을 한 번 더 볼 수 있다. 검색은 바로. 관리자가 「지금 맞추기」를 누르면 바로 |

## 시험에서 찾은 문제의 단계별 처리표

| 문제(시험 번호) | 1단계에서 하는 일 | 완성 단계와 방법 |
|---|---|---|
| 장바구니·주문 번호를 알면 다른 사람도 읽고 바꿀 수 있다(Q12, 주문은 3단계에서 시험) | 없음. 브라우저가 Medusa를 부르지 않는 구조를 유지한다 | 2·3: potata 서버가 주인을 먼저 확인 |
| 다 쓴 쿠폰이 오류 없이 정가 주문이 된다(Q08) | 없음 | 4: 주문을 끝내기 전에 할인액과 총액을 대조하고 다르면 멈춤 |
| 취소해도 쿠폰 사용 횟수가 돌아오지 않는다(Q10) | 없음 | 4: potata 원장에서 한 번만 되돌림 |
| 결제하는 동안 재고가 잡히지 않는다(Q06) | 없음 | 3·5: 30분 재고 예약 방법을 시험하고 정함 |
| 비율 할인에 최대 금액을 둘 수 없다(Q09) | 없음 | 4: potata가 고정 금액을 계산 |
| 수동 품절 칸이 없다(Q05) | 표시 방법을 시험으로 정하고 화면에 품절로 보임 | 3: 주문도 막음. 부가 정보 방식이면 Medusa 관리자에서 직접 만든 주문은 막지 못하므로 3단계에서 다룬다 |
| 재고 수량을 읽는 조건이 빠지면 값이 없거나 0이다(Q03) | 연결을 끊어 보는 시험, 건너뛰기와 멈춤 장치 | 3: 담기·주문 때 다시 확인 |

## 비용

- **이번 단계: 0원.** 유료 가입도 새 서버도 없다.
- **앞으로**: ADR-010의 추정은 월 약 $29~31(4GB 서버 한 대와 서버 백업)이다. 6단계 가입 직전에 업체와 요금을 다시 확인한다.
- **추천**: 6단계까지 아무것도 가입하지 않는다. 그전 단계는 이 PC에서 확인한다.

## Prerequisites

- [ ] **승인 전에** 정밀 조사로 세 가지를 보충한다: 알림의 순서 보장, 같은 알림의 중복 전달, 가격만 바꾼 때의 알림 도착. 결과가 「Approach」 1번이나 T016과 어긋나면 계획을 고친 뒤 승인받는다
- [ ] 사용자가 이 계획을 승인한다. 승인에는 프로젝트 규칙의 「먼저 물어볼 것」인 새 `app/api/` 주소 3개(`catalog/sync`, `admin/catalog-sync`, `admin/catalog/[id]/size-guide`), `.env.example`과 `CLAUDE.md` 변경이 포함된다. 병합 승인은 포함되지 않는다
- [ ] PR #99와 #100이 먼저 병합된다. potata 작업은 그 뒤의 최신 origin/main에서 만든 branch에서 한다. 로컬 branch `fix/audit-remediation-local`은 이 계획이 끝난 뒤 다시 판단한다
- [ ] `../potata-commerce`의 port 15461·16391·9010이 비어 있는 것을 `npm run check:ports`로 확인한 뒤 시험 환경을 켠다
- [ ] potata 확인용 DB는 `../potata-commerce`의 Postgres 안에 따로 만든 `potata_sync_test`를 쓴다(주소 `127.0.0.1:15461`). Medusa DB와 이름이 다르고, `npm run db:migrate:deploy`와 seed로 채운다. 주소(`DATABASE_URL`·`DIRECT_URL`)는 그 명령에만 넘기고, 실행 전에 host와 DB 이름을 확인한다. potata의 `.env*`에 있는 DB 주소를 쓰지 않는다

**PR 나누기**: potata PR은 4개다. PR 1 = Phase 1, PR 2 = Phase 2, PR 3 = Phase 3, PR 4 = Phase 4의 기록과 Phase 5. main 병합은 곧 운영 반영이므로 **병합할 때마다 사용자 승인을 받는다.** `../potata-commerce`는 원격 저장소가 없으므로 그 폴더에서 commit만 한다.

## 운영 영향

| 항목 | 지금(출처) | 이 변경 뒤 | 한도(출처) | 여유 |
|---|---|---|---|---|
| DB 연결 수 | potata 프로세스당 최대 2(`lib/prisma.ts`) | 운영(꺼짐): 변화 없음. 켜면 갱신 1번이 연결 1개를 transaction 동안(최대 20초) 쓴다 | session pooler 15(https://supabase.com/docs/guides/database/connection-management · 2026-12-27) | 프로세스당 최대치 2는 그대로라 줄지 않는다. 켠 동안 갱신 중인 프로세스에는 1개가 남는다 |
| 요청당 조회·외부 호출 | 고객 요청의 Medusa 호출 0회(저장소 검색) | 운영(꺼짐): 0 추가. 켜면 갱신마다 Medusa 읽기 1회(상품 100개당 1쪽)와 사본 읽기·쓰기. 고객 요청의 외부 호출은 켜도 0회 | 없음(자체 서버) | 고객 요청은 변화 없음 |
| 그 밖의 한도 | 목록 캐시에 시간 제한 없음(`lib/products.ts:95-99`), Prisma transaction 기본 5초 | 설정과 관계없이 목록 캐시가 30분마다 만료된다. 목록 조회가 30분에 1회꼴로 는다. 갱신은 Medusa 읽기 8초, transaction 20초, 함수 60초로 정한다 | 함수 최대 300초·본문 4.5MB(https://vercel.com/docs/functions/limitations · 2026-12-27) | 함수 240초. 하루에 느는 목록 조회는 약 48회 |

- **로그인과 기존 사용자**: 다시 로그인해야 하는 사람이 없고 끊기는 세션이 없다. 로그인 코드를 고치지 않는다.
- **시험 환경과 운영의 차이**: 시험은 Windows PC, 상품 9개 안팎, 같은 PC 안의 연결, 시험용 사진 저장소다. 지역 사이의 지연, 상품이 많을 때의 갱신 시간, 여러 인스턴스의 캐시, 실제 사진 저장소는 드러나지 않는다. 6·7단계에서 다시 잰다.
- **되돌리는 방법**: 기준 — 병합 뒤 화면이나 smoke 가운데 하나라도 달라지면 되돌린다. 절차 — 이전 배포로 되돌리고 그 PR을 되돌리는 PR을 만든다. 돌아오지 않는 것 — 운영에는 없다. 이 PC에서 켠 뒤 끄면 사본의 값은 마지막 갱신 그대로다.
- **배포 뒤 확인**: 병합할 때마다 배포가 끝난 뒤 기존 읽기 전용 smoke(`npm run smoke`)가 7/7이고 `/api/health`가 200인지, `POST /api/catalog/sync`가 503인지 본다(PR 2부터).

## Phase 분할 근거

- **Phase 1 (Foundational)**: 관리자 화면에서 만든 상품의 실제 모양을 모르면 뒤의 모든 규칙이 추측이 된다. 끝나면 읽기 모듈만 넓어지고 쓰는 화면이 없어 potata는 그대로다.
- **Phase 2**: 사본 갱신이 한 번의 호출로 동작한다. 설정이 없으면 503이라 운영은 그대로다.
- **Phase 3**: 켰을 때 potata 관리자와 부딪히지 않게 한다. 자동 갱신을 붙이기 **전에** 두어야 관리자가 고친 값이 조용히 덮이는 때가 생기지 않는다.
- **Phase 4**: Medusa에서 고치면 자동으로 반영된다. 받는 쪽이 이미 있으므로 여기서 멈춰도 동작한다.
- **Phase 5**: 전체를 이어서 확인하고 문서를 맞춘다.

## Test Strategy

- [ ] potata: 단위 시험을 먼저 쓰고 구현한다(Vitest). 관리자 화면은 기존 Testing Library 방식을 따른다
- [ ] 실제 연결 시험은 환경값을 켠 때만 돌고 CI에서는 건너뛴다(기존 `describe.skipIf` 방식). 켠 상태에서 값이 빠졌으면 건너뛰지 않고 실패한다. DB를 쓰는 새 시험은 주소가 `127.0.0.1`의 `potata_sync_test`가 아니면 실패한다
- [ ] `../potata-commerce`: Node 내장 test로 순수 규칙을 시험하고, 엔진 동작은 시험 script가 `results/*.json`에 남긴다. 「불가」도 올바른 결과다

---

# 섹션 3 — 할 일 (Tasks)

모든 task 공통: Medusa의 명령·설정·workflow 이름은 코딩 직전에 2.25.5 공식 문서와 설치된 소스로 다시 확인한다. 줄 번호는 PR #99·#100 병합 뒤 다시 확인한다. 운영·개발 DB 주소를 넣지 않는다. 비밀값·주소·상품 내용을 로그에 남기지 않는다. DB를 비우거나 volume을 지우는 명령을 쓰지 않는다. 직접 켠 서버만 끈다.

## Phase 1: 관리자 화면의 실제 모양을 확인하고 읽기 모듈을 넓힌다

- [ ] T001 이 PC에서 Medusa 관리자 화면과 시험용 사진 저장소를 켤 수 있게 한다 — `../potata-commerce/package.json` `../potata-commerce/scripts/run-medusa.mjs` `../potata-commerce/medusa-config.ts` `../potata-commerce/.gitignore` `category:ultrabrain`
  - **Goal**: `npm run build:admin`과 `npm run start:admin`으로 관리자 화면이 `http://127.0.0.1:9010/app`에서 열리고, 올린 사진이 같은 서버의 `/static/` 주소로 열린다.
  - **References**: `../potata-commerce/medusa-config.ts:18`(`MEDUSA_ADMIN=on`일 때만 켜짐) · `../potata-commerce/scripts/run-medusa.mjs:24`(명령을 한 곳에서 부름) · `../potata-commerce/node_modules/@medusajs/file-local/dist/services/local-file.js:60`(주소 기본값이 `localhost:9000`이라 그대로 두면 사진이 열리지 않음).
  - **Must DO**: 켜는 값은 script 안에서 넣어 shell 종류와 관계없이 같은 명령이 되게 한다. 사진 저장소 설정은 `@medusajs/medusa/file`에 local 방식과 `http://127.0.0.1:9010/static`을 적는다. `static/`을 git에서 뺀다. 관리자 계정은 이 PC 전용 이메일로 만들고 비밀번호는 git과 문서에 남기지 않는다. `setup:local`이 `.env.local`을 통째로 다시 쓰므로 그 파일에 두지 않는다. `medusa start`가 관리자 build 결과를 어디서 읽는지 소스로 확인한다.
  - **Must NOT do**: 기존 `start:local`(관리자 꺼짐)의 동작을 바꾸지 않는다. 새 패키지를 넣지 않는다. 실제 사진 저장소 key를 넣지 않는다.
  - **QA**: `npm run typecheck` → exit 0. `npm run build:admin` → exit 0. `npm run start:admin` 뒤 `curl -sL -o /dev/null -w "%{http_code}" http://127.0.0.1:9010/app` → `200`이고, 브라우저에서 로그인해 상품 9개가 보인다. 사진 하나를 올리면 `/static/` 주소가 `200`이다. `netstat -ano`에서 9010은 `127.0.0.1`에만 열림. `npm run start:local`로 켜면 `/app`이 `200`이 아니다.

- [ ] T002 관리자 화면이 만드는 상품의 모양과 읽기 조건 Q15~Q21을 시험한다 — `../potata-commerce/src/scripts/trial-admin.ts` `../potata-commerce/src/lib/trial.ts` `../potata-commerce/package.json` (depends on T001) `category:ultrabrain`
  - **Goal**: 항목마다 `가능`·`조건부`·`불가`와 관찰한 값이 `results/admin.json`에 있고, 수동 품절 표시 방법이 하나로 정해진다.
  - **References**: `../potata-commerce/src/scripts/trial-catalog.ts:16`(시험과 정리의 틀) · `../potata-commerce/src/lib/trial.ts:72`(시험 상품만 지움) · `../potata-commerce/src/lib/product-mapping.ts:72`(옮기기가 만드는 모양, 견줄 대상).
  - **Must DO**: 아래 일곱 가지를 관리자 화면이 쓰는 관리 API로 시험하고, Q15·Q16·Q19는 실제 화면에서도 한 번씩 해 본다.

    | 번호 | 질문 |
    |---|---|
    | Q15 | 관리자 화면에서 새로 만든 상품은 연결 번호·옵션 이름과 값·부가 정보·재고 관리·재고 수량이 읽기 응답에 어떻게 나오나. 옵션 없이 만든 상품도 본다 |
    | Q16 | 옵션 값의 이름을 바꾸면 응답의 옵션 값과 부가 정보가 각각 어떻게 되나 |
    | Q17 | 옵션 부가 정보 `potata_sold_out`을 읽기 key로 읽을 수 있고 재고 수량은 그대로인가. 재고 예약 방식은 읽기 key로 구분되나 |
    | Q18 | 상품·옵션의 부가 정보를 일부만 저장하면 나머지 값이 남나, 지워지나 |
    | Q19 | 올린 사진의 주소 모양, 대표 사진과 나머지 사진의 순서, 한글·빈칸이 든 파일 이름은 어떻게 되나 |
    | Q20 | 읽기 key–판매 채널, 판매 채널–창고 연결이 빠지면 상품과 재고가 어떻게 보이나 |
    | Q21 | 이름·가격·재고를 바꾼 직후의 읽기 응답이 옛 값을 주는 때가 있나 |

    Q20은 이 시험용으로 만든 별도의 key·판매 채널·창고로 하고 끝나면 지운다. Q21은 바꾸고 바로 읽기를 항목마다 20번 되풀이해 옛 값의 횟수를 적는다. 옛 값이 나오면 원인과 막는 설정을 확인해 결과에 적는다.
  - **Must NOT do**: 옮겨 둔 상품 9개와 기본 key·판매 채널·창고의 연결을 바꾸지 않는다. 결과를 맞추려고 기준을 바꾸지 않는다.
  - **QA**: `npm run trial:admin` → `judged=7`, exit 0. 화면에서 만든 상품은 연결 번호가 비어 있으므로 이름을 `TRIAL`로 시작하게 하고, script는 `TRIAL-` 연결 번호의 상품과, `TRIAL` 이름이면서 연결 번호가 빈 상품만 정리한다. 끝난 뒤 `npm run import:dry -- --stock 7` → `create=0 skip=9 variants=40`, `diff=0`. Medusa를 끄고 실행하면 exit 1이고 옛 결과 파일이 남지 않는다.

- [ ] T003 시험 결과와 확정한 규칙을 문서에 적는다 — `docs/research/medusa-local-trial.md` `docs/work-plans/medusa-transition-inputs.md` (depends on T002) `category:writing`
  - **Goal**: Q15~Q21의 판정이 시험 결과 문서에 있고, 전환 입력 문서의 「수동 품절을 표현하는 방법」이 정해진 값으로 바뀐다.
  - **References**: `docs/research/medusa-local-trial.md:26`(표의 형식) · `docs/work-plans/medusa-transition-inputs.md:126`(남은 결정).
  - **Must DO**: 1순위는 옵션 부가 정보 방식이다. Q17이 `불가`면 예약 방식에 필요한 것(관리자 권한 key 또는 전용 주소)을 적고 **구현을 멈춰 사용자에게 알린다.** 시험으로 갱신 규칙이 바뀌면 이 계획의 「갱신 규칙」 표도 함께 고친다. 한 상품 한 가격, 사진 올리기, 부가 정보에 둘 값을 정해진 항목으로 옮긴다.
  - **Must NOT do**: key·개인 경로·원문 로그를 넣지 않는다. 시험하지 않은 것을 확인한 것처럼 적지 않는다.
  - **QA**: `grep -oE '^\| Q(1[5-9]|2[01]) ' docs/research/medusa-local-trial.md | sort -u | wc -l` → `7`. 각 판정이 `../potata-commerce/results/admin.json`과 같다. 기존 Q01~Q14 행의 판정은 그대로다(`git diff`로 확인).

- [ ] T004 읽기 모듈이 사본에 필요한 값을 모두 읽고, 실제 옵션 값을 기준으로 삼게 한다 — `lib/medusa-catalog.ts` `lib/medusa-catalog.test.ts` (depends on T002) `category:ultrabrain`
  - **Goal**: 결과 상품에 이름·가격 하나·설명·한/영 설명·대표 사진과 사진 목록·브랜드·분류·할인 전 가격·할인율·태그·사이즈와 색상의 순서·옵션별 재고와 수동 품절이 있고, 값이 빠진 상품은 이유와 함께 `skipped`에 나온다.
  - **References**: `lib/medusa-catalog.ts:6`(요청 항목) · `:67-89`(쪽을 모으는 방법, 바꾸지 않음) · `:150-173`(옵션을 부가 정보로 읽어 상품 전체를 빼는 곳) · `lib/products.ts:158`(분류 6종) · `app/api/admin/catalog/[id]/route.ts:33-35`(가격·할인 전 가격·할인율의 범위) · `lib/product-description.ts`(설명 길이 규칙).
  - **Must DO**: 요청 항목에 상품 부가 정보, 옵션의 재고 수량과 재고 관리 여부를 더하고 각각 `+`로 적는다. 옵션은 상품의 옵션 이름과 연결해 읽는다. `Default`만 `""`로 되돌리고 T002에서 확인한 「옵션 없는 상품」도 같은 규칙으로 읽는다. 연결 번호는 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`만 받는다. 재고 수량이 없거나 재고 관리가 꺼져 있으면 0으로 바꾸지 않고 `skipped`다. 옵션 가격이 다르면 `skipped`다. 꼭 있어야 하는 값(브랜드·분류·대표 사진)이 없으면 `skipped`이고, 없어도 되는 값(설명·할인 전 가격·할인율·태그)은 없음으로 읽되 형식이 틀리면 `skipped`다. `potata_sold_out`은 없으면 품절이 아니고, 있으면 `true`·`false`만 받으며 다른 형식이면 `skipped`다. 사진 주소의 허용 목록 확인은 T006·T007의 몫이고 여기서는 주소가 비어 있지 않은지만 본다.
  - **Must NOT do**: 이 모듈에서 환경값을 읽지 않는다. 화면·API에 연결하지 않는다. 일부만 읽힌 목록을 전체처럼 돌려주지 않는다. 오류에 key나 주소를 넣지 않는다.
  - **QA**: `npx vitest run lib/medusa-catalog.test.ts` → exit 0. 쪽 모으기·시간 초과·오류 시험은 기대 결과를 바꾸지 않고 통과한다. 옵션을 부가 정보로 읽던 시험만 새 규칙으로 바꾼다. 새로 다음을 본다: 옵션 이름을 바꾸고 부가 정보가 옛 값일 때 새 이름을 읽음, 부가 정보가 없는 옵션을 읽음, `Default` → `""`, 모르는 옵션 이름, 재고 수량 없음, 재고 관리 꺼짐, 옵션 가격 719·729, 분류 `All`, 브랜드 없음, 할인율 `101`, 연결 번호 `a/b`. `npx tsc --noEmit` → exit 0. `grep -rn "medusa-catalog" app components store` → 출력 없음.

- [ ] T005 켜 둔 Medusa와 seed의 대조 범위를 넓힌다 — `lib/medusa-catalog.integration.test.ts` (depends on T004) `category:ultrabrain`
  - **Goal**: 상품 9개·옵션 40개의 이름·옵션·가격에 더해 설명·사진·분류·브랜드·할인 전 가격·할인율·재고가 `prisma/seed.ts`와 전부 같다.
  - **References**: `lib/medusa-catalog.integration.test.ts:24`(seed를 글자로 읽는 방법) · `prisma/seed.ts:4`(원본). 옮기기는 한/영 설명과 태그를 넣지 않으므로 이 둘은 「없음」으로 견준다.
  - **Must DO**: 재고는 옮길 때 넣은 `7`로 견준다. 환경값이 빠지면 건너뛰지 않고 실패하는 지금의 규칙을 지킨다.
  - **Must NOT do**: `../potata-commerce`의 뽑아 둔 파일을 견줄 기준으로 쓰지 않는다. potata의 `.env*`에 값을 쓰지 않는다.
  - **QA**: Medusa를 켜고 환경값 4개(`RUN_MEDUSA_INTEGRATION=1`과 `MEDUSA_TEST_*` 3개)를 넘겨 `npx vitest run lib/medusa-catalog.integration.test.ts` → 통과, `skipped` 0. Medusa에서 할인율 하나를 바꾸고 실행 → 실패(확인 뒤 되돌림). Medusa를 끄고 실행 → `unavailable`로 실패. 환경값 없이 실행 → 건너뜀, exit 0.

**Checkpoint**: `npx tsc --noEmit`·`npm run lint`·`npm run test`·`npm run build`가 모두 exit 0이고 T005의 실제 연결 시험이 통과한 기록이 있다. potata 화면은 이전과 같다. PR 1.

## Phase 2: 한 번의 호출로 사본을 맞춘다 (skeleton — 시작 직전에 완벽본으로 채운다)

- [ ] T006 [P] 켜는 설정과 사진 주소 규칙을 만든다 — `lib/catalog-source.ts` `lib/catalog-source.test.ts` `lib/catalog-image-source.ts` `lib/catalog-image-source.test.ts` `next.config.ts` `.env.example` (depends on T004) `category:ultrabrain`
  - **Goal**: 설정 다섯 개를 한 곳에서 읽고, 사진을 허용하는 곳의 목록을 `next.config.ts`와 갱신이 함께 쓴다.
  - **DoD 방향**: `CATALOG_SOURCE`가 `medusa`가 아닌 모든 값은 꺼짐. 값이 빠지면 빠진 이름만 알리고 값은 알리지 않음. `MEDUSA_URL`이 `127.0.0.1`일 때만 그 주소의 `/static/` 사진을 허용하고, 설정이 없으면 이미지 설정의 결과가 지금과 같음을 시험으로 고정한다.
  - **영향 범위**: 이미지 설정은 모든 화면이 쓴다. 이 PC의 사진을 여는 옵션(`dangerouslyAllowLocalIP`)이 운영에서 켜지지 않는 것을 확인한다.

- [ ] T007 [P] 차이 계산을 순수 함수로 만든다 — `lib/catalog-sync-plan.ts` `lib/catalog-sync-plan.test.ts` (depends on T004) `category:ultrabrain`
  - **Goal**: Medusa 상품과 사본을 넣으면 만들 것·고칠 것·숨길 것·건너뛴 것·멈출 이유·확인 번호가 나온다.
  - **DoD 방향**: 「갱신 규칙」과 「멈춤 장치」 표의 모든 줄마다 시험이 있다. 멈춤 기준은 경계 값(숨김 2개·3개, 19%·20%, 옵션 9개·10개)을 본다. 같은 입력은 순서가 달라도 같은 확인 번호를 낸다. 적용한 결과를 다시 넣으면 차이 0이다. 허용하지 않는 사진 주소는 건너뛴다.
  - **영향 범위**: 새 파일뿐이다. DB·네트워크·환경값을 쓰지 않는다. 사진 규칙은 인자로 받아 T006을 기다리지 않는다.

- [ ] T008 잠금을 잡고 읽어 한 번에 저장한다 — `lib/catalog-sync.ts` `lib/catalog-sync.test.ts` (depends on T006, T007) `category:ultrabrain`
  - **Goal**: 「Approach」 2번의 순서대로 한 transaction 안에서 갱신하고, 결과를 Result 형태로 돌려준다.
  - **DoD 방향**: 첫 질의가 기다리지 않는 잠금(`pg_try_advisory_xact_lock`)이고, 못 잡으면 Medusa를 부르지 않고 `busy`다. Medusa 읽기 8초, transaction 20초를 명시한다. 격리 수준은 기본(Read Committed)을 유지한다. 더 높이면 잠금 전의 값을 볼 수 있기 때문이다. 차이가 없으면 쓰기 0건, 바뀐 칸만 쓴다. 주문이 열려 있거나 ACTIVE 예약이 있으면 거절한다. `lib/prisma-transaction.static.test.ts`가 통과한다.
  - **영향 범위**: 연결 pool이 2개이므로 갱신이 연결 하나를 넘게 쓰지 않아야 한다. `lib/commerce-schema.ts:3`의 조건을 지키지 않으면 표가 없는 DB에서 실패한다.

- [ ] T009 갱신 주소를 만든다 — `app/api/catalog/sync/route.ts` `app/api/catalog/sync/route.test.ts` (depends on T008, T010) `category:ultrabrain`
  - **Goal**: Medusa가 부르는 주소 하나가 「응답과 재시도」 표대로 답한다.
  - **DoD 방향**: `app/api/orders/reservations/expire/route.ts:9-13`과 같은 확인 방식(32자 이상, Bearer, `timingSafeEqual`). 꺼져 있으면 503이고 DB·캐시 호출 0회임을 시험으로 본다. 요청 본문은 읽지 않는다. `maxDuration`은 60초. 로그는 상수 tag와 개수·코드만 남긴다(`lib/server-log.ts`).
  - **영향 범위**: 새 공개 주소다. 비밀값이 없는 요청이 DB나 Medusa에 닿지 않아야 한다.

- [ ] T010 바뀐 상품의 화면을 비우고 목록 캐시에 시간 제한을 둔다 — `lib/catalog-cache.ts` `lib/catalog-cache.test.ts` `lib/products.ts` (depends on T008) `category:ultrabrain`
  - **Goal**: 저장이 확정된 뒤 `products` 이름표와 바뀐·새·숨긴 상품의 상세 주소를 비우고, 노출이 바뀌면 `hot-products`도 비운다.
  - **DoD 방향**: `revalidateTag("products", { expire: 0 })`와 상품마다 `revalidatePath("/product/<id>")`. 차이가 없으면 0회. 하나가 실패해도 나머지를 끝까지 비우고, 실패가 있으면 성공으로 답하지 않는다. `getCachedProductRows`의 시간 제한은 1800초다.
  - **영향 범위**: 시간 제한은 **설정과 관계없이 운영에 적용되는 유일한 변화**다. 근거는 「운영 영향」에 있다. `app/product/[id]/page.tsx:6`의 1시간은 바꾸지 않는다.

- [ ] T011 실제 DB와 Medusa로 갱신을 시험한다 — `lib/catalog-sync.integration.test.ts` (depends on T009) `category:ultrabrain`
  - **Goal**: Success Criteria의 두 번째·세 번째·네 번째 항목이 실제 Postgres에서 확인된다.
  - **DoD 방향**: 대조 범위 전부 일치 · 두 번째 쓰기 0건(`updatedAt` 그대로) · 첫 읽기를 일부러 늦춘 동시 갱신 뒤 Medusa 최신 값과 같음 · 저장 도중 오류를 내면 전부 그대로 · 리뷰·찜·문의가 달린 상품을 숨겨도 연결된 기록이 남음 · 평점·조회수·사이즈 가이드 그대로 · 새 옵션의 재고가 5로 들어가지 않음 · 전 상품 0개와 전 재고 0에서 멈춤.
  - **영향 범위**: `potata_sync_test`만 쓴다. CI에서는 건너뛴다.

**Checkpoint**: 전체 검사와 build가 exit 0이다. 설정을 켠 이 PC에서 갱신 주소를 한 번 부르면 사본이 맞고, 설정이 없으면 503이며 화면은 이전과 같다. PR 2.

## Phase 3: 켰을 때 potata 관리자와 부딪히지 않게 한다 (skeleton)

- [ ] T012 상품과 재고의 쓰기를 서버에서 막는다 — `lib/catalog-write-guard.ts` `lib/products.ts` `lib/admin-product-catalog.ts` `lib/admin-product-image.ts` `lib/inventory-adjustment-service.ts` `app/api/admin/products/route.ts` `app/api/admin/catalog/[id]/route.ts` `app/api/admin/catalog/[id]/status/route.ts` `app/api/admin/catalog/[id]/image/route.ts` `app/api/admin/catalog/status/route.ts` `app/api/admin/inventory-adjustments/route.ts` `lib/catalog-write.static.test.ts` (depends on T006, T010) `category:ultrabrain`
  - **Goal**: 켜져 있으면 상품 등록·수정·노출(하나·여러 개)·사진·재고 조정이 409와 정해진 코드로 거절된다.
  - **DoD 방향**: 화면을 거치지 않고 주소를 직접 불러도 거절된다. 등록과 사진은 **파일을 저장하기 전에** 거절한다. 관리자 확인이 먼저다(권한이 없으면 지금과 같은 답). 함수 안에서도 한 번 더 막는다. 정적 검사로 `product`·`productVariant` 쓰기가 있는 파일을 허용 목록(갱신·막힌 함수 네 파일·리뷰 평점·조회수·주문)으로 고정한다. 꺼져 있으면 기존 시험이 고치지 않고 통과한다.
  - **영향 범위**: `lib/order-service.ts:84`·`:121`의 재고 차감은 3단계까지 그대로 둔다. 주문이 열려 있으면 갱신이 거절된다.

- [ ] T013 사이즈 가이드만 저장하는 길을 따로 만든다 — `app/api/admin/catalog/[id]/size-guide/route.ts` `app/api/admin/catalog/[id]/size-guide/route.test.ts` `lib/admin-size-guide.ts` `components/admin/AdminSizeGuideEditor.tsx` `components/admin/AdminSizeGuideEditor.test.tsx` `lib/catalog-write.static.test.ts` (depends on T012) `category:visual-engineering`
  - **Goal**: 켜져 있어도 관리자가 기존 상품의 사이즈 가이드를 넣고 고치고 지울 수 있다.
  - **DoD 방향**: `lib/size-guide.ts`의 형식과 상품의 지금 사이즈로 확인한다. 본문은 `lib/request-body.ts`로 크기를 제한해 읽는다. `sizeGuide` 한 칸만 쓴다. 저장 뒤 목록과 그 상품의 상세를 비운다. 관리자만 쓸 수 있다. T012의 허용 목록에 이 파일을 더한다.
  - **영향 범위**: 수정 화면에 새 입력 칸이 생긴다(화면에 넣는 일은 T014). 꺼져 있을 때도 같은 칸을 쓴다.

- [ ] T014 관리자 화면에 기준과 차이를 보이고, 멈춘 갱신을 확인해 통과시킨다 — `app/api/admin/catalog-sync/route.ts` `components/admin/AdminCatalogSyncPanel.tsx` `app/admin/products/page.tsx` `app/admin/products/new/page.tsx` `app/admin/products/[id]/edit/page.tsx` `app/admin/inventory/page.tsx` `components/admin/AdminProductCatalogClient.tsx` `components/admin/AdminProductEditForm.tsx` `components/admin/AdminInventoryAdjustmentPanel.tsx` (depends on T012, T013) `category:visual-engineering`
  - **Goal**: 켜져 있으면 「상품은 Medusa 관리자에서 고칩니다」 안내, 지금 두 쪽의 차이 수, 건너뛴 상품과 이유, 「지금 맞추기」와 「확인하고 적용」이 보인다.
  - **DoD 방향**: 화면을 열 때마다 새로 견준다. 저장된 상태를 보여 주지 않으므로 정기 작업이 멈춰도 차이가 드러난다. 「지금 맞추기」는 차이가 없어도 캐시를 비운다. 확인 번호가 다르면 적용하지 않고 새 내용을 보인다. Medusa가 꺼져 있으면 「연결할 수 없음」이고 화면의 나머지는 열린다. 막힌 입력은 읽기 전용으로 보인다. 관리자 화면은 한국어다.
  - **영향 범위**: 새 관리자 주소는 기존 관리자 확인을 따른다. 고객 화면에는 아무것도 더하지 않는다. 멈춤 알림은 이 화면과 서버 로그까지이며, 메시지 발송은 넣지 않는다.

- [ ] T015 [P] 켜져 있으면 seed를 실행하지 못하게 한다 — `prisma/seed.ts` `lib/seed-guard.test.ts` (depends on T006) `category:quick`
  - **Goal**: `CATALOG_SOURCE=medusa`이면 DB에 쓰기 전에 이유를 알리고 exit 1이다.
  - **DoD 방향**: 꺼져 있으면 지금과 같다. 새 개발 환경은 「설정을 끈 채 seed → 켠다」 순서를 쓴다. T005가 읽는 상품 배열의 모양은 바꾸지 않는다.
  - **영향 범위**: CI는 seed를 실행하지 않는다.

**Checkpoint**: 전체 검사와 build가 exit 0이다. 켠 상태에서 막힌 주소 여섯 곳이 모두 409이고 사이즈 가이드는 저장된다. 끈 상태의 관리자는 사이즈 가이드 칸이 는 것 말고는 이전과 같다. PR 3.

## Phase 4: Medusa에서 고치면 자동으로 반영된다 (skeleton)

- [ ] T016 변경 알림과 15분 정기 갱신을 만든다 — `../potata-commerce/src/subscribers/catalog-changed.ts` `../potata-commerce/src/jobs/catalog-sync.ts` `../potata-commerce/src/lib/notify-potata.ts` `../potata-commerce/medusa-config.ts` (depends on T009) `category:ultrabrain`
  - **Goal**: 상품·옵션·재고·재고 예약이 바뀌면 potata의 갱신 주소를 부르고, 실패하면 정해진 만큼 다시 부른다.
  - **DoD 방향**: 재시도는 알림 모듈의 `jobOptions`(5번, 2초부터 두 배)로 정한다. 200은 끝, 409는 오류로 기록하고 끝, 나머지는 예외를 던져 다시 부르게 한다. 받는 쪽이 두 번 실패하고 세 번째에 성공하는 시험 서버로 **도착과 재시도를 실제로 확인**한다(Q04에서 못 본 것). 문서로 확인하지 못한 세 가지도 여기서 본다: 가격만 바꾼 때의 도착, 같은 알림을 두 번 보낸 때, 순서를 바꿔 보낸 때. 뒤의 둘은 사본이 최신 값과 같으면 통과다. 가격 알림이 오지 않으면 정기 갱신만으로 반영되는 것을 확인하고 「화면에 보이는 시간」을 고친다. 상품을 숨긴 때도 본다. 주소와 비밀값이 없으면 이유를 한 번 알리고 부르지 않는다.
  - **영향 범위**: 재시도 설정은 앞으로 만들 모든 subscriber에 적용된다. 상품 하나를 저장해도 알림이 여러 개 올 수 있다. 바뀐 것이 없는 갱신은 쓰기 0건이다.

- [ ] T017 [P] 연결 번호가 빈 상품에 번호를 채운다 — `../potata-commerce/src/subscribers/fill-external-id.ts` `../potata-commerce/src/lib/external-id.ts` (depends on T002) `category:ultrabrain`
  - **Goal**: 관리자 화면에서 만든 상품이 손을 대지 않아도 potata에 나타날 수 있는 번호를 갖는다.
  - **DoD 방향**: 비어 있을 때만 새 UUID를 넣고, 다시 불려도 바꾸지 않는다. 이미 있는 번호는 절대 고치지 않는다. 채운 뒤의 변경 알림으로 갱신이 이어진다. 상품을 복사해 번호가 겹치면 고르지 않고 건너뛴 이유로 보이게 둔다.
  - **영향 범위**: 이 번호가 상품 주소가 된다(ADR-005). 한 번 정하면 바꾸지 않는다.

- [ ] T018 [P] 상품 상세에 potata 정보 입력 칸을 만든다 — `../potata-commerce/src/admin/widgets/potata-product.tsx` `../potata-commerce/src/admin/lib/potata-fields.ts` `../potata-commerce/test/potata-fields.test.ts` (depends on T002) `category:visual-engineering`
  - **Goal**: 브랜드·분류(6종 고르기)·한/영 설명·할인 전 가격·할인율·태그와 옵션별 수동 품절을 이름 붙은 한국어 칸에서 넣는다.
  - **DoD 방향**: Q18에서 확인한 방법으로 다른 부가 정보를 지우지 않고 저장한다. T004와 같은 범위로 확인하고, 빠진 필수 값이 있으면 「potata에 반영되지 않습니다」와 빠진 이름을 보인다. 이미 설치된 관리자 화면 패키지만 쓴다.
  - **영향 범위**: 화면의 확인은 도움일 뿐이고 최종 확인은 potata의 읽기 모듈이 한다.

- [ ] T019 사진 올리기를 potata 화면까지 확인한다 — `../potata-commerce/src/scripts/trial-photo.ts` `docs/research/medusa-local-trial.md` (depends on T006, T016, T017, T018) `category:ultrabrain`
  - **Goal**: Medusa 관리자에서 올린 사진이 이 PC의 potata 목록·상세에 보이고, 6단계에서 실제 저장소로 바꿀 때 할 일이 적혀 있다.
  - **DoD 방향**: jpg·png·webp가 보이고, 한글·빈칸이 든 이름도 열린다. 대표 사진을 바꾸면 순서가 맞는다. AI 피팅은 외부 서비스가 이 PC의 사진을 읽을 수 없으므로 확인하지 않는다고 적는다. 6단계 할 일: potata 저장소(ADR-007)에 올리는 연결, 파일 종류와 5MB 제한, 이 PC의 사진 주소가 남지 않았는지 확인.
  - **영향 범위**: 시험용 저장소의 주소가 든 상품을 운영으로 옮기면 사진이 깨진다. 7단계의 옮기기 확인 항목에 넣는다.

**Checkpoint**: `../potata-commerce`의 `npm run typecheck`·`npm test`가 exit 0이고, 관리자 화면에서 이름·가격·재고를 바꾸면 potata에 반영된다. potata 코드의 동작 변화는 없다.

## Phase 5: 전체를 확인하고 문서를 맞춘다 (skeleton)

- [ ] T020 [P] 프로젝트 문서를 지금의 상태로 고친다 — `docs/work-plans/roadmap.md` `docs/work-plans/medusa-transition-inputs.md` `CLAUDE.md` (depends on T014, T019) `category:writing`
  - **Goal**: 로드맵 백로그 10번이 「Medusa 관리자에서 입력」이 되고, 전환 입력 문서의 1단계 항목이 정해진 값이 되며, `CLAUDE.md`에 Medusa 별도 폴더와 금지할 일이 적힌다.
  - **DoD 방향**: `CLAUDE.md`의 Stack과 경계 변경은 **사용자 승인 대상**이며 이 계획의 승인에 포함된다. 더할 경계: 운영 Medusa DB에 직접 쓰거나 비우는 명령 금지, 7단계 승인 전 운영에 `CATALOG_SOURCE` 설정 금지. 백로그 10번에는 운영에서는 7단계 전까지 지금의 관리자를 쓴다고 함께 적는다.
  - **영향 범위**: 문서뿐이다.

- [ ] T021 [P] 상품 등록 스킬의 절차를 바꾼다 — `.claude/skills/product-detail/SKILL.md` (depends on T015, T018) `category:writing`
  - **Goal**: seed를 고쳐 상품을 넣는 절차를 멈추고 Medusa 관리자에서 넣도록 안내한다.
  - **DoD 방향**: 받은 상품 정보를 입력 칸에 맞춰 정리하는 부분은 살린다. seed 실행 명령이 절차에 남지 않는다. 운영 상품은 7단계 전까지 potata 관리자에서 넣는다고 적는다.
  - **영향 범위**: 스킬을 쓰는 다른 세션이 옛 값으로 덮는 일을 막는다.

- [ ] T022 이 PC에서 처음부터 끝까지 확인하고 켠 것을 끈다 — `docs/research/medusa-local-trial.md` (depends on T016, T017, T018, T019, T020, T021) `category:ultrabrain`
  - **Goal**: production build로 켠 potata와 관리자 화면을 켠 Medusa를 이어 Success Criteria 여덟 개를 하나씩 확인한 기록이 있다.
  - **DoD 방향**: ① 고치기·새로 만들기·숨기기를 목록·상세·검색에서 각각 보고 걸린 시간을 적는다 ② 알림을 막고 바꾼 뒤 정기 갱신이 메우는지 본다 ③ Medusa를 끄고 세 화면과 build를 확인한다 ④ 멈춤 장치를 일부러 걸고 관리자 화면에서 통과시킨다 ⑤ `CATALOG_SOURCE`를 비우고 potata 관리자의 쓰기가 열리고 값이 그대로인지 본다. 끝나면 직접 켠 서버와 DB를 끄고 port 세 개가 비었는지 확인한다.
  - **영향 범위**: 이 PC의 `potata_sync_test`와 시험용 Medusa뿐이다.

**Checkpoint**: 여덟 개가 모두 확인됐고, 설정이 없는 potata는 목록 캐시의 시간 제한과 사이즈 가이드 칸 말고는 이 계획 이전과 같다. PR 4.

---

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 관리자 화면을 켜는 시작점 |
| T002 | T001 | 켜진 관리자 화면과 사진 저장소로 시험한다 |
| T003 | T002 | 시험 결과를 적는다 |
| T004 | T002 | 관찰한 모양으로 읽기 규칙을 정한다 |
| T005 | T004 | 넓힌 결과를 seed와 견준다 |
| T006 | T004 | 읽기 모듈의 설정 모양을 따른다 |
| T007 | T004 | 읽기 모듈의 결과를 입력으로 쓴다 |
| T008 | T006, T007 | 설정과 차이 계산을 쓴다 |
| T009 | T008, T010 | 갱신과 캐시 비우기를 부른다 |
| T010 | T008 | 갱신 결과의 상품 목록을 받는다 |
| T011 | T009 | 주소까지 이어진 전체를 시험한다 |
| T012 | T006, T010 | 설정을 읽고, 같은 `lib/products.ts`를 고친다 |
| T013 | T012 | 막은 뒤에도 남길 길과 허용 목록 |
| T014 | T012, T013 | 막힌 상태와 사이즈 가이드 칸을 화면에 보인다 |
| T015 | T006 | 켜는 설정을 읽는다 |
| T016 | T009 | 받는 주소가 있어야 한다 |
| T017 | T002 | 관리자 화면에서 만든 상품의 모양을 안다 |
| T018 | T002 | 부가 정보의 저장 방식을 안다 |
| T019 | T006, T016, T017, T018 | 사진 규칙·자동 갱신·연결 번호·필수 값이 모두 필요하다 |
| T020 | T014, T019 | 확정된 동작을 적는다 |
| T021 | T015, T018 | seed가 막히고 새 입력 칸이 있다 |
| T022 | T016, T017, T018, T019, T020, T021 | 전체를 이어서 본다 |

---

## Parallel Execution Graph

```
Phase 1:
├── T001 (deps: 없음)
├── T002 (deps: T001)
├── T003 (deps: T002)
├── T004 (deps: T002)
└── T005 (deps: T004)

Phase 2 (Phase 1 완료 후):
├── T006 [P] (deps: T004)
├── T007 [P] (deps: T004)
├── T008 (deps: T006, T007)
├── T010 (deps: T008)
├── T009 (deps: T008, T010)
└── T011 (deps: T009)

Phase 3 (Phase 2 완료 후):
├── T012 (deps: T006, T010)
├── T013 (deps: T012)
├── T014 (deps: T012, T013)
└── T015 [P] (deps: T006)

Phase 4 (Phase 3 완료 후):
├── T016 (deps: T009)
├── T017 [P] (deps: T002)
├── T018 [P] (deps: T002)
└── T019 (deps: T006, T016, T017, T018)

Phase 5 (Phase 4 완료 후):
├── T020 [P] (deps: T014, T019)
├── T021 [P] (deps: T015, T018)
└── T022 (deps: T016, T017, T018, T019, T020, T021)

Critical Path: T001 → T002 → T004 → T006 → T008 → T010 → T009 → T016 → T019 → T020 → T022
```

---

## Category + Skills

| Task | Category | Category Reason | Skills |
|------|----------|----------------|--------|
| T001 | ultrabrain | 여러 설정과 build 위치의 연결 | - |
| T002 | ultrabrain | 엔진 동작 판정 | - |
| T003 | writing | 결과 문서 | - |
| T004 | ultrabrain | 외부 응답 검증 규칙 | - |
| T005 | ultrabrain | 독립된 원본 대조 | - |
| T006 | ultrabrain | 운영에 새지 않아야 하는 설정 | - |
| T007 | ultrabrain | 차이와 멈춤 규칙 | - |
| T008 | ultrabrain | 잠금과 transaction | - |
| T009 | ultrabrain | 서버 사이의 확인 | - |
| T010 | ultrabrain | 캐시 정합 | - |
| T011 | ultrabrain | 동시 실행 시험 | - |
| T012 | ultrabrain | 서버의 쓰기 막기 | - |
| T013 | visual-engineering | 관리자 입력 화면 | frontend-ui-ux |
| T014 | visual-engineering | 관리자 상태 화면 | frontend-ui-ux |
| T015 | quick | 작은 확인 하나 | - |
| T016 | ultrabrain | 알림과 재시도 | - |
| T017 | ultrabrain | 바꿀 수 없는 번호 | - |
| T018 | visual-engineering | Medusa 관리자 입력 칸 | frontend-ui-ux |
| T019 | ultrabrain | 두 서버를 잇는 확인 | - |
| T020 | writing | 문서 | - |
| T021 | writing | 스킬 문서 | - |
| T022 | ultrabrain | 전체 확인 | - |

---

## Final Verification

- [ ] F1. potata에서 `npx tsc --noEmit` · `npm run lint` · `npm run test` · `npm run build`를 새 설정 없이 실행한다 → 모두 exit 0, lint 오류 0
- [ ] F2. 별도 폴더에서 `npm run typecheck`와 `npm test`를 실행한다 → 모두 exit 0
- [ ] F3. T005와 T011의 실제 연결 시험 기록을 확인한다 → 대조 범위 전부 일치, 두 번째 쓰기 0건, 동시 갱신 뒤 최신 값, 중간 실패 뒤 변화 0, 멈춤 장치 동작과 관리자 확인 뒤 통과
- [ ] F4. T022의 기록에서 고치기·새로 만들기(사진 포함)·숨기기가 목록·상세·검색에 각각 보인 것과 걸린 시간을 확인한다 → 알림의 갱신이 끝난 뒤 60초 안, 정기 갱신 16분 안
- [ ] F5. Medusa를 끈 상태의 기록을 확인한다 → 목록·상세·검색 200, `npm run build` exit 0
- [ ] F6. 새 설정 없이 켠 potata에 `POST /api/catalog/sync`를 보낸다 → 503. 시험에서 DB·캐시 호출 0회를 확인한다. 켠 상태의 막힌 주소 여섯 곳은 409, 사이즈 가이드 저장은 200이다
- [ ] F7. `git diff --name-only`로 네 PR의 변경 파일을 모은다 → `prisma/schema.prisma`·`prisma/migrations/`·`package.json`·`package-lock.json`·`auth.ts`가 없고, `.env.example` 말고 `.env*`가 없다
- [ ] F8. 바뀐 공개 문서의 낱말 검사: `grep -nEi '공(격)|탈(취)|우(회)|취(약)|도(배)|독(점)|hi(jack)|by(pass)|stat(e)/' docs/work-plans/medusa-catalog-transition.md docs/work-plans/medusa-transition-inputs.md docs/research/medusa-local-trial.md` → 출력 없음. 다른 프로젝트의 이름·비용, 비밀값, 운영 식별자가 없는 것을 눈으로도 확인한다
- [ ] F9. 의도 검증(validator)이 계획·코드·시험 기록·문서를 견준다 → `INTENT_PASS`. 갱신 주소와 쓰기 막기는 위험 1등급의 추가 검토를 1회 받는다
- [ ] F10. 별도 폴더에서 `npm run check:ports`를 실행한다 → 직접 켠 서버·DB가 꺼져 세 port가 비어 있음
- [ ] F11. (PR 뒤) 네 PR의 CI가 모두 통과하고 실제 연결 시험은 건너뛴 것으로 나온다

---

## Decisions

- 2026-12-27 사용자: Medusa를 정식으로 쓰고 다음 단계 계획을 세운다. 한 상품 한 가격. 새 상품 사진을 Medusa 관리자에서 올리는 기능을 이번 단계에 넣는다.
- 2026-12-28: 순서는 potata 관리자의 쓰기 막기(Phase 3)를 Medusa의 자동 알림(Phase 4)보다 앞에 둔다. 반대로 하면 관리자가 고친 값이 조용히 덮이는 때가 생긴다.
- 2026-12-28: 목록 캐시의 시간 제한은 30분이다. 목록 화면들이 이미 30분마다 다시 만들어지므로 그 횟수가 늘지 않는다.
- 2026-12-28: 상품 9의 사진은 상대 주소를 예외로 허용한다. 전체 주소로 바꾸는 일은 운영 주소를 정하는 7단계에서 한다.
- 2026-12-28: 사본 갱신에 다시 쓸 기존 코드는 없어(검색 0건) 새 모듈을 만든다. 비밀값 확인·서버 로그·commerce 설정 확인은 기존 방식을 다시 쓴다.
- 2026-12-28: 운영에 아직 넣지 않은 주문·결제 DB 변경 3개는 이 단계에서도 보류한다. DB 구조를 바꾸지 않기 때문이다.
- 2026-12-28: **고치지 않는 파일과 이유.** 영향 건수에 든 파일 가운데 task에 없는 것은 바꾸지 않는다.
  - 상품을 읽기만 하는 파일은 사본을 그대로 읽는다: 찜(`app/api/wishlist/route.ts`) · 최근 본 상품(`app/api/recents/route.ts`) · 문의(`app/api/products/[id]/questions/route.ts`) · 리뷰(`app/api/products/[id]/reviews/route.ts`) · 게시물 상품 태그(`app/api/ootd/route.ts`) · AI 피팅(`app/api/try-on/route.ts`) · 쿠폰 브랜드 목록(`lib/benefits/admin-service.ts`) · 재고 조회(`lib/admin-inventory.ts`) · `lib/admin-dashboard.ts` · `lib/operations-assistant.ts` · `prisma/check-product.ts` · 목록·상세·검색 등 고객 화면.
  - 장바구니(`app/api/cart/route.ts`)도 사본을 읽는다. Medusa에서 다시 확인하는 일은 3단계다. 재고가 잘못 0으로 복사되면 장바구니의 줄이 지워질 수 있어 멈춤 장치를 둔다.
  - 평점(`lib/reviews.ts`)과 조회수(`app/api/products/[id]/view/route.ts`)는 potata가 기준인 칸만 쓰고, 갱신은 그 칸을 덮지 않는다.
  - 주문(`lib/order-service.ts`)의 재고 차감은 3단계에서 바꾼다. 그때까지 주문은 닫혀 있고, 열려 있으면 갱신이 거절된다.
- 2026-12-28: 옵션마다 다른 가격으로 넓힐 때 바뀌는 것 — `ProductVariant`의 가격 칸(DB 구조 변경), 상품·장바구니·주문 화면의 가격 계산, 사본 갱신.
- **가정**(다르면 승인 때 알려 주세요):
  - 1단계는 이 PC에서만 켜고 운영 환경에는 설정을 넣지 않는다.
  - 수동 품절은 옵션의 부가 정보로 표시한다. T002에서 확정하며, 예약 방식이 되면 관리자 권한 key나 전용 주소가 더 필요하다.
  - 정보가 빠진 상품은 옛 값과 노출 상태를 유지하고, 사본에 없던 상품이면 만들지 않는다.
  - 할인 전 가격·할인율·한/영 설명·브랜드·분류·태그는 Medusa의 부가 정보에 둔다.
  - 갱신으로 바뀐 재고는 potata의 재고 조정 이력에 남기지 않는다.
  - 정기 갱신은 15분마다 Medusa가 potata를 부른다.
  - 멈춤 장치의 기준(3개·20%, 옵션 10개·절반)은 상품이 수십 개일 때를 생각해 정한 처음 값이다.

## Implementation Log

_(Phase 시작 후 누적)_
