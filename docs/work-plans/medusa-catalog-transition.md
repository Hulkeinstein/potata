---
title: "Medusa 상품 전환 — 상품·재고 관리를 운영에서 Medusa 관리자로 옮기기"
created: 2026-12-28
updated: 2026-12-28
status: approved
risk: 2
goal_source: "Medusa 정식으로 쓰기로 승인, 다음 단계 계획 세워줘 (사용자, 2026-12-27)"
---

# Work Plan: Medusa 상품 전환(상품 관리의 운영 전환 포함)

> **이 계획이 끝나면 운영의 상품·재고는 Medusa 관리자에서 다루고, potata의 옛 상품·재고 관리자 화면은 없어진다.** 주문과 결제는 계속 닫혀 있다. Phase 1~3은 이 PC에서만 하고, 운영은 Phase 4부터 바뀐다.

---

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview

- **Objective**: Medusa 관리자가 운영에서 상품·재고 관리를 맡고, 고객 화면에는 Medusa 상품이 보이며, potata의 옛 상품·재고 관리자 화면은 없어진다.
- **Scope**:
  - **IN**
    - Medusa 관리자 화면 시험(사용자가 직접 눌러 보기 포함), 읽기 규칙 확정, 읽기 모듈(`lib/medusa-catalog.ts`) 확장
    - Medusa → potata `Product`·`ProductVariant` 한 방향 사본 갱신, 갱신 주소, 잠금, 캐시 비우기, 멈춤 장치 2개
    - Medusa 쪽 변경 알림·15분 정기 갱신·연결 번호 자동 채우기·추가 입력 칸(사이즈 가이드 포함)·사진 올리기
    - 운영 Medusa 서버: 비공개 저장소, HTTPS 주소, 관리자 로그인, 사진 저장소, 매일 백업과 복구 1회 시험, 감시
    - 운영 상품 옮기기, 운영에서 켜기, 옛 관리자 화면·주소·코드 없애기
    - ADR-010 개정과 관련 문서
  - **OUT**
    - 판매 시작. 회원 연결(ADR-010의 2단계) · 장바구니·주문·재고 차감(3) · 쿠폰·포인트(4) · 결제(5) · 옛 주문·결제 코드와 표 삭제(8)
    - potata DB 구조 변경, potata의 새 의존성, 운영 표와 자료 삭제(`InventoryAdjustment` 표도 남긴다)
    - 재고 조정 사유와 이력 화면을 새로 만들기
    - 옵션마다 다른 가격(사용자 결정: 한 상품 한 가격)

## 위험 등급 근거

- risk 2: 운영 서버와 관리자 로그인을 새로 열고 운영 상품 자료를 옮기므로, 실수하면 고객이 보는 화면과 운영 자료에 바로 닿는다.

## 사전 조사

| 조사 | 한 일(누가 · 무엇으로) | 결과 | 계획에 반영한 곳 |
|---|---|---|---|
| 겹침 — 진행 중 계획 | 주 모델 · `docs/work-plans` 32개 | 같은 기능의 진행 중 계획 0건. 끝난 시험 계획 `medusa-integration.md`는 입력으로 재사용 | Research Findings · T002 |
| 겹침 — 열린 PR·branch | 주 모델 · `gh pr list --state open` 3건 · 병합 안 된 branch 7개 · 지금 branch `feat/medusa-catalog-sync` 제외 | 상품 코드를 만지는 열린 PR 0건. #99·#100은 2026-12-28에 병합됨. 로컬 branch `fix/audit-remediation-local`이 `lib/products.ts`와 관리자 상품 route를 만짐 → 순서: 이 계획이 끝난 뒤 다시 판단. #64는 광고 영상 자료로 파일이 겹치지 않음 | Prerequisites |
| 겹침 — 기존 코드 | explore + 주 모델 · 검색어 `webhook` `cron` `timingSafeEqual` `productVariant.upsert` | 사본 갱신·상품 알림 수신 0건. 재사용: `lib/medusa-catalog.ts`, `lib/request-body.ts:51`, `lib/server-log.ts:105`, `lib/commerce-schema.ts:4`, `app/api/orders/reservations/expire/route.ts:9` | T004 · T010 · T012 (`lib/request-body.ts`는 갱신 주소가 본문을 읽지 않아 쓰지 않는다) |
| 맥락·위치 | explore · 주 모델이 근거 38곳 대조(불일치 0) | 상품 쓰기 경로와 캐시 위치 확인. 통합 시험은 `describe.skipIf`와 환경값으로 켠다. 영향 건수: 직접 19건(`git grep -lE "\b(prisma\|tx\|db\|client)\.(product\|productVariant)\." -- "*.ts" "*.tsx" "*.js" "*.jsx" ":!*.test.*" ":!*.spec.*"`) · 감싼 모듈 37건(`git grep -lE "/(products\|admin-product-catalog\|admin-product-image\|inventory-adjustment-service\|order-service\|reviews\|medusa-catalog\|admin-inventory\|admin-dashboard\|operations-assistant)['\"]" -- "*.ts" "*.tsx" "*.js" "*.jsx" ":!*.test.*" ":!*.spec.*"`) · 테스트 63건(`git grep -lE "\.(product\|productVariant)\b\|/(products\|admin-product-catalog\|admin-product-image\|inventory-adjustment-service\|order-service\|reviews\|medusa-catalog\|admin-inventory\|admin-dashboard\|operations-assistant)['\"]" -- "*.test.*" "*.spec.*"`) | T005 · T011 · T014 · T030 · Decisions(고치지 않는 파일) |
| 외부 | librarian(새 기술·방식 선택, 운영 한도) + 주 모델 보충 · 깊이: 정밀(A 바꾸기 어렵다 — 두 앱을 함께 고쳐야 한다) · 공식 페이지 27개 열람 · 패키지 저장소 명령 10번 | 아래 「기술 선택」. 결정을 좌우하는 미확인 0건 | 기술 선택 · Research Findings · 비용과 업체 · 운영 영향 · T015 |

감싼 모듈의 수에는 주소 문자열이 우연히 맞은 파일이 섞여 있을 수 있다.

### 기술 선택

| 고른 것 | 버전 | 근거 URL · 확인 날짜 | 대안과 버린 이유 |
|---|---|---|---|
| Medusa subscriber로 변경 알림 + 재시도 설정 | Medusa·event-bus-redis 2.25.5(2026-12-25 릴리스), bullmq 6.7.6(2026-11-12). 폐기 표시 없음, 두 패키지에 걸리는 보안 권고 0건(npm view·npm audit, 2026-12-28) | https://docs.medusajs.com/resources/infrastructure-modules/event/redis · 2026-12-27, 2026-12-28 — "it doesn't retry the subscriber." (기본은 재시도 없음, 소스 기본값 `attempts: 1`), 재시도를 켜면 "Only the subscribers that failed run again in a retry." · 중복 전달: https://docs.bullmq.io/llms-full.txt · 2026-12-28 — "if a worker crashes or loses the lock of a job while processing it, the job can be processed again" · 널리 쓰임: 주간 내려받기 event-bus-redis 약 33만, bullmq 약 1,436만(npm downloads API, 2026-12-28) · 알림과 정기 작업을 막는 열린 이슈는 찾은 범위에서 0건(2026-12-28) · 바꿀 때 드는 것: subscriber 하나, 정기 작업 하나, potata 주소 하나. 옮길 데이터와 요금은 없음 | workflow step 재시도: 변경 지점마다 연결해야 한다. 정기 읽기만: 반영이 늦다(보조로 함께 쓴다) |
| Medusa scheduled job으로 정기 갱신 | 2.25.5 | https://docs.medusajs.com/learn/fundamentals/scheduled-jobs · 2026-12-27 — "Medusa doesn't guarantee that a job's executions never overlap" → 받는 쪽 잠금 필요 · 정기 작업을 막는 열린 이슈는 찾은 범위에서 0건(gh search, 2026-12-28) | Vercel Cron: 무료 요금제는 하루 1번(https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing · 2026-12-27) |
| 알림 확인은 기존 Bearer 비밀값 방식 | 저장소의 기존 방식 | https://raw.githubusercontent.com/standard-webhooks/standard-webhooks/main/spec/standard-webhooks.md · 2026-12-27(대안 규격 확인) | Standard Webhooks(`standardwebhooks` 1.4.2, 2026-12-04): 알림에 내용이 없어 본문 서명의 이득이 작고 새 의존성이 필요하다. 알림에 내용을 싣게 되면 다시 검토한다 |
| 운영 서버: DigitalOcean 4GB 한 대 | 해당 없음(서비스) | https://www.digitalocean.com/pricing/droplets · 2026-12-28 · 필요한 메모리: https://docs.medusajs.com/llms-full.txt · 2026-12-28 — "must offer at least 2GB of RAM" | Medusa Cloud Develop·Launch(https://medusajs.com/pricing/ · 2026-12-28). 이유는 「비용과 업체」 |
| 운영 상품 사진: DigitalOcean Spaces | `@medusajs/file-s3` 2.25.5(이미 설치됨) | https://www.digitalocean.com/pricing/spaces-object-storage · 2026-12-28 — "$5 per month"(250GiB) · 공간별 key: https://docs.digitalocean.com/products/spaces/how-to/manage-access/ · 2026-12-28 — "Limited access allows you to grant permissions for specific buckets" · Medusa 공식 문서의 S3 모듈 설명에 DigitalOcean Spaces가 있음(2026-12-28) | Supabase 저장소: S3 key 하나가 모든 저장 공간에 닿아 회원 사진까지 새 서버에 맡기게 된다(https://supabase.com/docs/guides/storage/s3/authentication · 2026-12-28 — "S3 access keys provide full access to all S3 operations across all buckets"). Cloudflare R2: 무료 10GB이지만 업체가 하나 더 늘어난다(https://developers.cloudflare.com/r2/pricing/ · 2026-12-28). 서버 디스크: 서버가 멈추면 사진도 사라진다 |
| HTTPS 앞단 서버: Caddy | 판본은 T021에서 고정 | https://caddyserver.com/docs/automatic-https · 2026-12-28 — "keeps them renewed" | 인증서를 직접 발급하고 갱신: 갱신을 놓치면 관리자와 갱신이 함께 멈춘다 |
| DB 백업 ①: 서버 전체 백업(매일, 7개 보관) | 해당 없음(서비스) | https://www.digitalocean.com/pricing/backups · 2026-12-28 — "30% of Droplet cost" | 이것 하나만 쓰기: DB만 따로 되살리기 어렵고 같은 업체의 서버 기능에만 기댄다 |
| DB 백업 ②: 매일 `pg_dump`를 비공개 Spaces에 둠 | Postgres 17 | https://www.postgresql.org/docs/17/app-pgdump.html · 2026-12-28 — "makes consistent backups even if the database is being used concurrently" | 이것 하나만 쓰기: 서버가 가진 key로 백업도 지울 수 있다 |
| 관리자 로그인 보호: Medusa의 2단계 확인 + 직접 만드는 횟수 제한 | 2.25.5(로그인 화면도 지원하는 것을 dashboard 소스로 확인) | https://docs.medusajs.com/llms-full.txt · 2026-12-28 — 「Multi-Factor Authentication」, 「Rate Limit API Routes」의 "Medusa doesn't include a built-in rate limiting middleware" | 비밀번호만 쓰기: 주소가 밖에 열려 있어 부족하다 |

## Success Criteria

- [ ] 운영 Medusa 관리자에서 상품을 고치거나, 새로 만들거나, 숨기면 고객 화면의 목록·상세·검색에 모두 반영된다(알림의 갱신이 끝나면 60초 안, 알림이 사라지면 16분 안)
- [ ] 옮긴 뒤 두 쪽의 이름·가격·옵션·설명(한/영)·사진·분류·브랜드·할인 전 가격·할인율·태그·사이즈 가이드·노출·재고·수동 품절이 전부 같고, 상품 주소와 찜·리뷰·문의가 그대로다
- [ ] 같은 갱신을 두 번 하면 두 번째 쓰기는 0건이고, 동시에 두 개가 와도 마지막 값은 Medusa의 최신 값이며, 중간에 실패하면 하나도 바뀌지 않는다
- [ ] 상품이 전부 사라지거나 재고가 전부 0으로 보이면 갱신이 멈추고, 의도한 때에만 명령 하나로 통과된다
- [ ] Medusa 관리자에서 사진을 올린 새 상품이 고객 화면에 사진과 함께 보인다
- [ ] Medusa가 꺼져도 목록·상세·검색이 열리고, Medusa 없이 production build와 CI가 통과한다
- [ ] 운영 Medusa가 HTTPS로만 열리고, DB와 Redis는 밖에서 닿지 않으며, 매일 백업이 쌓이고 복구를 1회 성공했고, 멈추면 알림이 온다
- [ ] potata 관리자에는 고객 문의와 쿠폰·포인트만 보이고, 없앤 화면과 주소는 404이며, `/admin`은 문의 화면으로 간다

**Gap Probe(전부 통과해도 목표를 놓치는 경우)**

| 어긋날 수 있는 경우 | 넣은 확인 |
|---|---|
| 목록만 보고 통과시켰는데 상세 화면은 1시간 동안 옛 값이다 | 상세 주소마다 따로 캐시를 비우고, 목록·상세·검색을 각각 본다(T011·T033) |
| 옮기기 프로그램이 만든 상품만 확인해서, 관리자 화면에서 직접 만든 상품은 부가 정보가 없어 빠진다 | 관리자 화면에서 만든 상품을 기준으로 규칙을 정하고(T002), 마지막에도 운영 관리자 화면에서 새로 만든다(T033) |
| 늦게 끝난 옛 읽기가 새 값을 덮는다 | Medusa를 읽기 **전에** 잠금을 잡고, 읽기를 일부러 늦춘 동시 실행을 시험한다(T010·T014) |
| 처음 상품 9개만 견줘서, 운영에서 고친 상품의 값이 옛 값으로 돌아간다 | 운영 값을 읽기 전용으로 다시 뽑아 그것과 견주고, 켜기 전에 차이 0건을 확인한다(T028·T029) |
| 화면은 없어졌는데 필요한 정보를 넣을 곳도 함께 없어진다 | 옛 화면의 입력 항목마다 Medusa의 자리를 확인한 뒤 없앤다(T006·T017·T030) |

## Context

### Project Context (from docs/)

- **Product Goal**: 한국→UAE 패션 커머스·SNS의 판매 시작. 상품 관리를 Medusa 한 곳으로 모으는 첫 단계다.
- **ADR Constraints Applied**: ADR-010(기준은 Medusa, 한 방향 사본, 연결 번호 = `Product.id` = `external_id`, 브라우저는 Medusa를 직접 부르지 않음, DB 분리) · ADR-005(상품 id·주소 유지, 분류 6종) · ADR-006(로그인 유지) · ADR-007(게시물 사진은 Supabase 저장소, 유지) · ADR-009(운영 DB 변경 절차). ADR-008은 ADR-010으로 대체됐다.
- **Aligned with Existing Plans**: 끝난 `medusa-integration.md`의 시험 환경·읽기 모듈·입력 문서를 이어서 쓴다. `offsite-backup.md`의 저장소·알림 서비스 가입이 끝나 있으면 Medusa DB 백업도 같은 곳을 쓴다(T025). 그 계획의 범위는 바꾸지 않는다.

### ADR-010과 어긋나는 곳(이 계획의 승인에서 함께 확인받는다)

| ADR-010의 문구 | 이 계획 |
|---|---|
| 7단계 전까지 운영은 지금 방식 그대로 둔다 | 상품·재고 관리만 먼저 운영에서 바꾼다. 주문·결제는 계속 닫혀 있다 |
| 6단계(운영 서버)는 결제 다음이다 | 1단계 바로 뒤로 당긴다 |
| 7단계 「운영 전환과 판매 시작」 | 상품의 운영 전환만 앞으로 온다. 「판매 시작」은 그대로 뒤에 남는다 |
| 사이즈 가이드의 기준은 potata다 | Medusa 상품 화면에서 넣고 potata는 사본을 갖는다. 옛 등록 화면이 유일한 입력 자리였기 때문이다 |
| 상품 사진 파일은 potata의 저장소에 둔다 | 새로 올리는 상품 사진은 DigitalOcean Spaces에 둔다. 이미 있는 상품 사진의 주소와 회원이 올리는 사진(Supabase)은 그대로다 |
| 늘어나는 비용은 월 약 $29~31로 추정한다 | 월 약 $36.2(세금 제외)와 도메인 1년 요금. 사진 저장소를 나눴기 때문이다 |

ADR은 계획이 승인된 뒤 T007에서 고친다. 승인 전에는 고치지 않는다.

### Interview Summary

- **가격**: 한 상품 한 가격. 옵션마다 가격이 다르면 그 상품은 갱신하지 않고 알린다.
- **사진**: Medusa 관리자에서 바로 올리는 기능을 이번에 넣는다.
- **앞서 정한 것**: 상품·재고·주문 관리는 Medusa 관리자, 서버는 직접 관리, 쿠폰·포인트는 첫 판매부터.
- **방향 변경(2026-12-28, 전달받음, 승인 화면에서 직접 확인)**: 「관리자 화면이 이제는 메두사로 돼야 되는 거 아니야?」 「지금 모두 다가 서비스 전이야. 그러니까 지금 바꿔도 돼.」 음성을 지휘 창이 옮긴 말이므로 승인으로 다루지 않는다.

### 관리자 기능 조사 결과(주 모델, 2026-12-28)

| 메뉴 | 대신할 수 있나 | 처리 |
|---|---|---|
| 운영 홈(`app/admin/page.tsx`) | 상품·재고 숫자는 Medusa 화면에서 본다 | 없앤다. `/admin`은 문의 화면으로 보낸다 |
| 상품 관리(목록·등록·수정·노출·사진) | Medusa 기본 화면(products, product-create, product-media, product-prices) | 없앤다. 브랜드·분류·한/영 설명·할인 전 가격·태그·수동 품절·사이즈 가이드는 Medusa 상품 화면의 추가 입력 칸 |
| 재고 운영 | Medusa 기본 화면(product-stock, inventory-stock). 조정 사유와 이력은 없다 | 없앤다. 기존 `InventoryAdjustment` 표는 지우지 않는다 |
| 고객 문의 | potata 고유 자료(문의·답변·회원) | 남긴다 |
| 쿠폰·포인트 | ADR-010에서 potata가 기준 | 남긴다 |
| 결제 검토 | 주문·결제를 옮기면 Medusa 주문 화면이 맡는다. 운영에는 필요한 표가 아직 없어 지금 쓸 수 없다 | 이번에는 메뉴에서만 뺀다. 코드는 주문·결제 단계에서 옛 결제 코드와 함께 없앤다 |
| 운영 이슈 | 상품·재고 이슈는 Medusa로, 문의는 문의 화면으로 | 없앤다 |

회원 기준 기록: 2026-12-24에 회원 수만 조회한 기록이 있음(비공개 기록). 주문 건수는 `미수집 — 사용자의 직접 승인 뒤 T019에서 개수만 조회`.

### Research Findings

- Medusa의 상품 응답에는 부가 정보·재고·재고 관리 여부가 기본으로 들어 있지 않다. 요청 항목에 더하지 않으면 오류 없이 빠지므로, 빠진 값과 「0」을 구분해 읽어야 한다.
- 재시도 횟수는 subscriber마다가 아니라 알림 모듈 전체의 설정(`jobOptions`)으로 정한다. 이미 성공한 subscriber는 다시 부르지 않는다(2.25.5 소스).
- 같은 알림이 두 번 올 수 있고, 실패해 늦춰진 알림은 뒤로 밀린다. 그래서 전체를 다시 읽는 방식을 쓴다.
- 가격만 바꾸면 `product-variant.updated`가 나가고 `product.updated`는 나가지 않는다. 관리자의 가격 화면도 같다(2.25.5 소스).
- 알림은 기본으로 한 번에 하나씩 처리된다(bullmq `concurrency: 1`). potata가 늦게 답하면 다른 알림도 기다리므로 부르는 시간을 짧게 끊는다.
- 실패한 알림의 기록은 기본으로 Redis에 계속 남는다. 보관 한도를 따로 정해야 한다.
- 홈·브랜드·랭킹·쇼핑 화면은 이미 30분, 상세 화면은 1시간마다 다시 만들어진다. 목록 캐시의 시간 제한을 30분으로 맞추면 화면을 다시 만드는 횟수가 늘지 않는다.
- `../potata-commerce`의 설정은 이 PC의 주소가 아니면 시작하지 않는다(`medusa-config.ts:6-7`). 운영용 설정을 따로 만들어야 하고, 시험 script가 운영에서 돌지 않게 하는 이 장치는 남겨야 한다.
- 옮기기 프로그램은 seed의 값과 재고 숫자 하나만 받고, 이름·옵션·가격·재고만 견준다(`../potata-commerce/src/lib/product-mapping.ts:129`). 운영 값을 옮기려면 넓혀야 한다.
- 사이즈 가이드는 지금 상품 등록 때만 넣을 수 있고 수정 화면에는 입력 칸이 없다.

### Metis Review

첫 초안의 분석을 이어 쓴다. 바뀐 방향은 주 모델의 조사로 보충했다.

| 지적 | 계획에 반영한 것 |
|---|---|
| 상세 화면은 이름표를 비워도 바뀌지 않는다 | 바뀐·새·숨긴 상품마다 상세 주소를 비운다(T011) |
| 읽은 뒤 잠그면 옛 값이 새 값을 덮는다 | 읽기 전에 잠그고, 못 잡으면 실패로 답한다(T010·T012) |
| 저장 뒤 캐시 비우기가 실패할 수 있다 | 목록 캐시에 30분 제한, 실패하면 500으로 답한다(T011·T012) |
| 수동 품절을 읽기 key로 구분할 수 없다 | 옵션 부가 정보로 표시하고 T002에서 확정한다 |
| 관리자 화면에서 만든 옵션에는 potata 부가 정보가 없다 | 실제 옵션 값을 기준으로 읽는다(T004) |
| 연결 번호를 넣을 칸이 없다 | 비어 있을 때만 자동으로 채운다(T016) |
| 막힌 관리자 쓰기는 서버에서 거절해야 한다 | 막는 장치 대신 옛 화면과 주소를 없앤다(T030) |
| 「설정 하나로 되돌리기」의 뜻이 모호하다 | 「켜기·끄기와 되돌리기」에 적었다 |

---

# 섹션 2 — 어떻게 (How)

## Approach

1. Medusa가 「바뀌었다」고만 알린다. 내용은 싣지 않는다. potata가 전체 상품을 다시 읽어 차이만 쓴다. 순서와 중복에 대한 Medusa의 보장에 기대지 않는다.
2. 한 번의 갱신은 **잠금 → Medusa 읽기 → 사본 읽기 → 차이 계산 → 멈춤 확인 → 쓰기 → 저장 확정 → 캐시 비우기** 순서다. 잠금부터 쓰기까지 하나의 DB transaction 안에 있다.
3. 차이 계산은 DB와 네트워크를 쓰지 않는 순수 함수로 나눈다.
4. 이 PC에서 전체를 완성한 뒤(Phase 1~3) 운영 서버를 세우고(Phase 4), 운영 자료를 옮겨 켠다(Phase 5).
5. 운영 전환의 순서는 **옮기고 대조 → 켜기 → 고객 화면 확인 → 옛 관리자 화면 없애기**다. 바꾸지 않는다. 옛 화면을 먼저 없애면 상품을 고칠 곳이 사라진다.

### 남기는 장치와 이유

| 장치 | 이유 |
|---|---|
| 설정 하나(`CATALOG_SOURCE`) | Medusa 없이 build와 CI가 돌아야 하고, 운영에서 켜는 순간과 되돌리는 순간이 필요하다 |
| 읽기 전 잠금, 모두 저장하거나 모두 되돌리기, 두 번 해도 같은 결과 | 알림이 겹치면 손님이 없어도 값이 틀어진다 |
| 상품 행을 지우지 않고 숨기기 | 찜·리뷰·문의가 상품에 딸려 함께 지워진다 |
| 15분 정기 갱신 | 알림이 빠질 때를 메우는 유일한 길이다 |

뺀 것: potata 관리자의 쓰기 막기, 사이즈 가이드 별도 주소, 차이 표시와 확인 화면, 비율로 멈추는 기준. 옛 화면과 주소를 없애므로 필요 없다.

### 켜기·끄기와 되돌리기

| potata 설정(서버 전용) | 뜻 |
|---|---|
| `CATALOG_SOURCE` | 정확히 `medusa`일 때만 켜진다. 그 밖의 값과 빈 값은 모두 꺼짐이다 |
| `MEDUSA_URL` · `MEDUSA_PUBLISHABLE_KEY` · `MEDUSA_REGION_ID` | 읽을 곳. 하나라도 없으면 갱신은 503이다 |
| `CATALOG_SYNC_SECRET` | 갱신 주소의 비밀값, 32자 이상 |
| `CATALOG_IMAGE_BASE_URL` | 운영 상품 사진 저장소의 공개 주소 하나(`https`). build할 때 사진 허용 목록에 더해진다. 비어 있으면 목록은 지금과 같다. 저장소 주소를 공개 코드에 적지 않으려고 설정으로 둔다 |

**되돌리기** = `CATALOG_SOURCE`를 비운다. 갱신이 멈추고 **값은 마지막 사본 그대로 남는다.** 옛 값으로 돌아가지 않는다. 옛 관리자 화면을 없앤 뒤에는 그 PR도 되돌려야 potata에서 상품을 고칠 수 있다. 켠 뒤 옛 화면을 없애기 전까지는 Medusa에서만 고친다. 혼자 운영하므로 막는 장치를 만들지 않는다.

### 갱신 규칙

| 상황 | 처리 |
|---|---|
| 읽는 옵션 값 | 실제 옵션 값(`Size`·`Color`)을 쓴다. `Default`만 `""`로 되돌린다. 관리자가 옵션 없이 만든 상품은 이름이 `Default option`, 값이 `Default option value`이며 사이즈와 색상이 모두 없는 것으로 읽는다(T002에서 확인). 다른 이름의 옵션이 있으면 그 상품을 건너뛴다 |
| 건너뛰는 상품(`skipped`) | 연결 번호 없음·겹침·형식 틀림 · 옵션 없음·겹침 · 가격 없음·옵션마다 다름 · 재고 수량 없음 또는 재고 관리 꺼짐 · 브랜드·분류·사진 없음 또는 형식 틀림. **옛 값과 노출 상태를 그대로 두고**, 사본에 없던 상품이면 만들지 않는다. 연결 번호와 이유 코드는 갱신의 답에 담겨 Medusa 서버 기록에 남는다. 연결 번호가 아예 없으면 어느 사본인지 알 수 없으므로, 그 사본은 응답에 없는 상품처럼 노출이 꺼진다. 번호의 형식이 틀리게 바뀐 상품도 어느 사본인지 알 수 없으므로 번호가 없는 것과 같이 숨는다 |
| 응답에 없는 상품 | 행을 지우지 않고 노출만 끈다. 다시 나타나면 켠다 |
| 사라진 옵션 | 행을 지우지 않고 재고 0, `sizes`·`colors`에서 뺀다. 옵션 이름을 바꾸면 potata에서는 새 옵션이다 |
| 새 옵션 | 재고와 수동 품절을 항상 적는다. DB 기본값 5에 맡기지 않는다 |
| 덮지 않는 값 | 평점 · 리뷰 수 · 조회수 · `createdAt` · `isNew`·`isBest`·`isHot` |
| 재고 이력 | `InventoryAdjustment`에 남기지 않는다 |
| 값이 바뀌었는지 견줄 때 | 사이즈 가이드는 항목의 순서를 무시하고 견준다. Medusa가 저장하면서 순서를 바꿀 수 있다(T002에서 확인) |
| 재고 0 | 창고 수량을 넣지 않았거나 판매 채널과 창고의 연결이 빠져도 0으로 보인다(T002에서 확인). 상품 하나로는 품절과 구분할 수 없으므로 「멈춤 장치」의 전체 0 확인에 맡긴다 |
| 부가 정보 이름 | 상품: `brand` `category` `original_price` `discount_rate`(이미 씀) · `description_ko` `description_en` `tags` `size_guide`(새로). 옵션: `potata_sold_out` |
| 사진 주소 | `https`이고 `next.config.ts`가 허용하는 곳만(지금의 목록 + `CATALOG_IMAGE_BASE_URL` 하나). 예외 두 가지: 상품 9처럼 `/products/`로 시작하는 potata 안의 그림 파일, 그리고 `MEDUSA_URL`이 `127.0.0.1`일 때 그 주소의 `/static/` |

### 멈춤 장치

아래에 하나라도 맞으면 **아무것도 쓰지 않고** 409로 답하고, 로그에 이유 코드와 개수만 남긴다.

| 이유 | 기준 |
|---|---|
| 상품이 모두 사라짐 | 노출 중인 사본이 있는데, 그 가운데 Medusa에서도 확인되는 상품이 0개. 다른 상품만 보이는 때도 멈춘다(2026-12-28 검토 뒤 강화) |
| 재고가 모두 0 | 사본에는 재고가 있는데 읽은 재고의 합이 0 |

**의도한 때에 통과시키는 방법**: `../potata-commerce`의 명령 `npm run sync:potata -- --allow-empty` 하나다. 갱신 주소를 `mode=allow-empty`로 한 번 부른다. 알림과 정기 갱신은 이 값을 쓰지 않는다. 같은 명령의 `--check`는 쓰지 않고 차이의 수만 돌려주며, 운영에서 켜기 직전의 대조에 쓴다.

`COMMERCE_ORDERS_ENABLED=true`이거나 ACTIVE 재고 예약이 있으면 항상 거절한다. 예약 조회는 `commerceSchemaReady()`일 때만 한다.

### 응답과 재시도

| 결과 | 답 | Medusa가 하는 일 |
|---|---|---|
| 갱신함 또는 차이 없음 | 200 | 끝. 건너뛴 상품이 있으면 기록 |
| 설정 없음 | 503 | 다시 시도 |
| 비밀값 틀림 | 401 | 다시 시도 뒤 기록 |
| 다른 갱신이 진행 중 | 503 `SYNC_BUSY` | 다시 시도. 먼저 돈 갱신이 바뀌기 전 값을 읽었을 수 있기 때문이다 |
| Medusa를 못 읽음 | 502 | 다시 시도 |
| 멈춤 장치 또는 주문 열림 | 409 `SYNC_NEEDS_REVIEW`·`ORDERS_ACTIVE` | 다시 시도하지 않고 오류로 기록 |
| 저장 실패, 또는 캐시 비우기를 부르다 난 오류 | 500 | 다시 시도. 실제로 비우는 일은 답을 만든 뒤에 돌기 때문에 거기서 난 실패는 답에 나타나지 않는다. 그때는 아래의 시간 제한이 메운다 |
| 25초 안에 답이 없음 | 없음(Medusa가 끊음) | 다시 시도 |

재시도는 모두 5번 부르는 것이고, 간격은 2초부터 두 배씩이다. 그래도 실패하면 15분 정기 갱신이 메운다.

### 화면에 보이는 시간

| 경우 | 최대 시간 |
|---|---|
| 알림이 도착해 갱신이 끝남 | 새로 연 화면은 바로, 열려 있던 화면은 60초(`CatalogRefresh`) |
| 알림이 사라짐 | 15분 + 열려 있던 화면 60초 |
| 저장은 됐는데 캐시 비우기가 계속 실패함 | 목록은 30분 캐시와 30분 화면 주기를 합쳐 약 1시간, 상세는 약 1시간. 만료된 뒤 첫 방문은 옛 화면을 한 번 더 볼 수 있다. 검색은 바로 |

### 없앨 것과 남길 것

`git ls-files`의 대상에서 남는 화면이 쓰는 파일을 import로 확인해 나눈 목록이다. 지우기 직전에 다시 확인한다. **DB 표와 자료는 지우지 않는다.**

| 구분 | 파일 |
|---|---|
| 화면(9개) | `app/admin/products/` 아래 3개 · `app/admin/inventory/` 아래 3개 · `app/admin/operations/` 아래 3개 |
| 주소(14개) | `app/api/admin/products/` 아래 2개 · `app/api/admin/catalog/` 아래 10개 · `app/api/admin/inventory-adjustments/` 아래 2개 |
| 부품(23개) | `components/admin/`의 `AdminCatalogSavedViews` · `AdminInventoryAdjustmentPanel` · `AdminInventoryProductThumbnail` · `AdminProductCatalogClient` · `AdminProductEditForm` · `AdminProductForm` · `AdminProductImageEditor` · `OperationsIssueList`와 각 시험(19개) · `AdminProductStatusConfirmation.tsx` · `AdminSavedViewDeleteConfirmation.tsx` · `ProductDescriptionFields.tsx` · `useCatalogSavedViews.ts` |
| 서버 코드(29개) | `lib/`의 `admin-dashboard` · `admin-catalog-query` · `admin-catalog-saved-views` · `admin-inventory` · `admin-product-catalog` · `admin-product-image` · `admin-product-status-input` · `inventory-adjustment-contract` · `inventory-adjustment-service` · `operations-assistant`와 각 시험, `admin-product-status.test.ts` · `admin-product-status.integration.test.ts` · `inventory-adjustment.integration.test.ts` |
| 함께 쓰는 곳이 없어지는 파일(3개) | `lib/inventory-thresholds.ts` · `lib/product-image-signature.ts` · `types/operations-assistant.ts` |
| 일부만 지움 | `lib/products.ts`의 `createProduct`와 입력 타입(시험 포함) · `lib/product-variants.ts`의 `buildInitialProductVariants` · `lib/supabase-storage.ts`의 상품 사진 올리기·지우기 · `types/index.ts`의 `CreateProductInput`·`ProductVariantStockInput`·`AdminProductCreateData` |
| 고침 | `app/admin/page.tsx`(문의 화면으로 보냄)와 시험 · `components/admin/AdminNav.tsx`(고객 문의, 쿠폰·포인트만)와 시험 · 옛 상품 화면으로 가는 링크가 있는 `app/admin/benefits/page.tsx:18`과 `components/admin/AdminQuestionsInbox.tsx:84` |
| **남김** | `app/admin/`의 layout·오류 화면·`questions`·`benefits`·`payments` · `app/api/admin/`의 `questions`·`benefits`·`payment-reviews` · `components/admin/`의 `AdminShell`·`AdminNav`·`AdminQuestionsInbox`·`AdminQuestionAnswerComposer`·`AdminQuestionThumbnail`·`AdminPaymentReviews` · `lib/admin.ts`·`lib/admin-questions.ts`·`lib/benefits/` 전부 · 화면이 읽는 `lib/product-description.ts`·`lib/size-guide.ts` · 장바구니와 주문이 쓰는 `lib/product-variants.ts`의 나머지 |

## 승인 항목

| 때 | 받는 것 |
|---|---|
| **이 계획을 승인할 때 함께** | ① 방향: 상품·재고 관리를 운영에서 Medusa로 옮기고 옛 화면을 없앤다 ② ADR-010의 순서 변경과 「ADR-010과 어긋나는 곳」의 여섯 가지(상품 사진의 새 위치 포함) ③ 운영 DB에서 회원·주문·결제의 **개수만** 읽기 전용으로 조회(T019) ④ 월 약 $36.2(세금 제외)와 도메인 1년 요금, 업체 방향(DigitalOcean의 4GB 서버 한 대·매일 백업·Spaces) ⑤ 프로젝트 규칙의 「먼저 물어볼 것」인 새 주소 `app/api/catalog/sync`, `.env.example`과 `CLAUDE.md` 변경, 옛 관리자 주소 삭제 |
| **그때그때 다시** | ① 유료 가입 직전의 금액(T022) ② 운영 상품 읽기(T028) ③ 운영 DB 백업과 운영 설정 켜기(T029) ④ potata PR마다의 병합 ⑤ 되돌리기 |

가입·결제·비밀번호 입력은 사용자가 직접 한다. 다른 창이 옮긴 말은 승인으로 쓰지 않는다.

## 시험에서 찾은 문제의 단계별 처리표

아래 단계 번호는 ADR-010의 것이다.

| 문제(시험 번호) | 이 계획에서 하는 일 | 완성 단계와 방법 |
|---|---|---|
| 장바구니·주문 번호를 알면 다른 사람도 읽고 바꿀 수 있다(Q12, 주문은 3단계에서 시험) | 브라우저가 Medusa를 부르지 않는 구조를 유지한다. 운영 주소가 밖에 열리므로 장바구니·주문 요청을 앞단에서 닫아 둔다(T023) | 2·3: potata 서버가 주인을 먼저 확인 |
| 다 쓴 쿠폰이 오류 없이 정가 주문이 된다(Q08) | 없음 | 4: 주문을 끝내기 전에 할인액과 총액을 대조하고 다르면 멈춤 |
| 취소해도 쿠폰 사용 횟수가 돌아오지 않는다(Q10) | 없음 | 4: potata 원장에서 한 번만 되돌림 |
| 결제하는 동안 재고가 잡히지 않는다(Q06) | 없음 | 3·5: 30분 재고 예약 방법을 시험하고 정함 |
| 비율 할인에 최대 금액을 둘 수 없다(Q09) | 없음 | 4: potata가 고정 금액을 계산 |
| 수동 품절 칸이 없다(Q05) | 표시 방법을 시험으로 정하고 화면에 품절로 보임 | 3: 주문도 막음. 부가 정보 방식이면 Medusa 관리자에서 직접 만든 주문은 막지 못하므로 3단계에서 다룬다 |
| 재고 수량을 읽는 조건이 빠지면 값이 없거나 0이다(Q03) | 연결을 끊어 보는 시험, 건너뛰기와 멈춤 장치 | 3: 담기·주문 때 다시 확인 |

## 비용과 업체

| 후보 | 월 비용 | 판단 |
|---|---|---|
| **DigitalOcean 4GB 서버 한 대(추천)** | 서버 $24(https://www.digitalocean.com/pricing/droplets · 2026-12-28) + 매일 백업 $7.2(서버 요금의 30%) + 사진·백업 저장소 $5 = **약 $36.2**(세금 제외) | 사용자가 정한 「직접 관리하는 서버」다. 시험에서 잰 메모리는 최대 695MB이고 공식 권장은 2GB 이상이다 |
| Medusa Cloud Develop | $29(https://medusajs.com/pricing/ · 2026-12-28) | 서버 관리는 덜지만 자동 백업과 무중단 배포가 없다 |
| Medusa Cloud Launch | $99(같은 쪽) | 백업 7일이 있다. 관리가 부담되면 나중에 옮길 수 있다 |

- **지역**: 후보는 Bangalore·Frankfurt·Singapore(DigitalOcean 지역 문서, 2026-12-28). potata 서버·DB와의 지연을 재서 정한다(T022).
- **늘어난 까닭**: ADR-010의 추정은 $29~31이었다. 상품 사진 저장소를 회원 사진과 나눠 $5가 더해졌고, 같은 요금으로 DB 백업도 둔다.
- **도메인**: 사용자가 이름을 정한다. potata는 지금 vercel.app 주소를 쓰고 고객 메일용 도메인도 판매 시작 체크리스트에 남아 있으므로, 하나를 두 곳에 함께 쓴다. 비용은 `미수집 — T022에서 고른 이름의 1년 요금을 확인`.
- Phase 1~3의 비용은 0원이다. Phase 4의 T022 전에는 아무것도 가입하지 않는다.

## Prerequisites

- [x] 정밀 조사로 알림의 순서, 중복 전달, 가격만 바꾼 때의 알림을 보충했다(2026-12-28)
- [x] PR #99와 #100이 병합됐다(2026-12-28). potata 작업은 그 뒤의 최신 origin/main에서 만든 branch에서 하며, 지금 branch는 `feat/medusa-catalog-sync`다. 로컬 branch `fix/audit-remediation-local`은 이 계획이 끝난 뒤 다시 판단한다
- [ ] 사용자가 이 계획을 직접 승인한다(「승인 항목」의 첫 줄)
- [ ] `../potata-commerce`의 port 15461·16391·9010이 비어 있는 것을 `npm run check:ports`로 확인한 뒤 시험 환경을 켠다
- [ ] potata 확인용 DB는 `../potata-commerce`의 Postgres 안에 따로 만든 `potata_sync_test`를 쓴다(주소 `127.0.0.1:15461`). Medusa DB와 이름이 다르고, `npm run db:migrate:deploy`와 seed로 채운다. 주소(`DATABASE_URL`·`DIRECT_URL`)는 그 명령에만 넘기고, 실행 전에 host와 DB 이름을 확인한다. potata의 `.env*`에 있는 DB 주소를 쓰지 않는다
- [x] 운영 서버에 쓸 사진 저장소·HTTPS·백업·로그인 보호를 조사했다(2026-12-28, 「기술 선택」)

**PR 나누기**: potata PR은 4개다. PR 1 = Phase 1, PR 2 = Phase 2, PR 3 = 옛 관리자 없애기(T030), PR 4 = Phase 3~5의 기록과 Phase 6의 문서. main 병합은 곧 운영 반영이므로 **병합할 때마다 사용자 승인을 받는다.** `../potata-commerce`는 T020에서 비공개 저장소가 생기기 전까지 그 폴더에서 commit만 한다.

## 운영 영향

| 항목 | 지금(출처) | 이 변경 뒤 | 한도(출처) | 여유 |
|---|---|---|---|---|
| DB 연결 수 | potata 프로세스당 최대 2(`lib/prisma.ts`) | PR 2까지는 변화 없음. 켠 뒤에는 갱신 1번이 연결 1개를 transaction 동안(최대 20초) 쓴다. Medusa는 자기 서버의 DB를 쓰며 potata DB에 연결하지 않는다 | session pooler 15(https://supabase.com/docs/guides/database/connection-management · 2026-12-27) | 잠금 때문에 갱신은 한 번에 하나이므로 늘어나는 동시 사용은 1개다. 다른 요청이 이미 쓰는 수는 `미수집 — T029 직전에 Supabase 화면에서 확인` |
| 요청당 조회·외부 호출 | 고객 요청의 Medusa 호출 0회(저장소 검색) | 고객 요청의 외부 호출은 켜도 0회. 갱신마다 Medusa 읽기 1회(상품 100개당 1쪽)와 사본 읽기·쓰기. 정기 갱신은 하루 96회 | 없음(자체 서버) | 고객 요청은 변화 없음 |
| 그 밖의 한도 | 목록 캐시에 시간 제한 없음(`lib/products.ts:95-99`), Prisma transaction 기본 5초 | 설정과 관계없이 PR 2부터 목록 캐시가 30분마다 만료돼 목록 조회가 하루 약 48회 는다. 갱신은 Medusa 읽기 8초, transaction 20초, 부르는 쪽 25초, 함수 60초로 정한다 | 함수 최대 300초·본문 4.5MB(https://vercel.com/docs/functions/limitations · 2026-12-27) | 함수 240초 |
| 새 서버의 메모리 | 이 PC의 시험에서 최대 695MB(ADR-010, Q13) | Medusa·Postgres·Redis·앞단 서버가 한 대에서 돈다. 관리자 화면을 켠 값은 `미수집 — T023에서 잰다` | 4GB(가입할 크기) | `미수집 — T023에서 계산` |
| 새 서버의 디스크 | 없음 | DB·Redis·기록·백업 사본. 사진은 서버에 두지 않는다. 쓰는 양은 `미수집 — T025에서 잰다` | `미수집 — T022에서 상품 화면으로 확인` | `미수집 — T026에서 80% 알림을 둔다` |

- **로그인과 기존 사용자**: 고객이 다시 로그인할 일은 없다. potata의 로그인 코드를 고치지 않는다. Medusa 관리자는 별도의 계정이며 사용자가 직접 만든다.
- **시험 환경과 운영의 차이**: 이 PC의 시험은 Windows, 상품 9개 안팎, 같은 PC 안의 연결이다. 지역 사이의 지연, 여러 인스턴스의 캐시, 실제 사진 저장소, 서버 재시작 뒤의 동작은 드러나지 않는다. T023~T026과 T029에서 운영 환경으로 다시 본다.
- **되돌리는 방법**: 기준 — 켠 뒤 고객 화면이나 smoke 가운데 하나라도 달라지거나, 갱신이 두 번의 정기 갱신(30분) 동안 성공하지 못하면 되돌릴지 사용자에게 묻는다. 절차 — `CATALOG_SOURCE`를 비우고 다시 배포한다. 값은 마지막 사본 그대로다. 옛 관리자 화면은 T030의 PR을 되돌려 복구한다. 돌아오지 않는 것 — 켠 뒤 바뀐 상품 값. 켜기 전 값이 필요하면 T029의 백업에서 따로 승인받아 되살린다.
- **배포 뒤 확인**: 병합할 때마다 읽기 전용 smoke(`npm run smoke`)가 7/7이고 `/api/health`가 200인지 본다. PR 2 뒤에는 `POST /api/catalog/sync`가 503인지, 켠 뒤에는 비밀값 없는 요청이 401인지 본다. PR 3 뒤에는 로그인한 관리자로 문의와 쿠폰·포인트가 열리고 옛 주소가 404인지 본다.

## Phase 분할 근거

- **Phase 1 (Foundational)**: 관리자 화면에서 만든 상품의 실제 모양을 모르면 뒤의 모든 규칙이 추측이 된다. 끝나면 읽기 모듈만 넓어지고 쓰는 화면이 없어 potata는 그대로다.
- **Phase 2**: 사본 갱신이 한 번의 호출로 동작한다. 설정이 없으면 503이라 운영은 그대로다.
- **Phase 3**: 이 PC에서 Medusa를 고치면 자동으로 반영된다. 운영에는 설정이 없어 변화가 없다.
- **Phase 4**: 운영 Medusa가 켜지지만 potata는 아직 읽지 않는다. 여기서 멈춰도 고객 화면과 옛 관리자는 그대로다.
- **Phase 5**: 옮기고, 켜고, 확인하고, 없앤다. 각 걸음 사이에서 멈춰도 상품을 고칠 곳이 하나는 있다.
- **Phase 6**: 전체를 이어서 확인하고 문서를 맞춘다.

## Test Strategy

- [ ] potata: 단위 시험을 먼저 쓰고 구현한다(Vitest)
- [ ] 실제 연결 시험은 환경값을 켠 때만 돌고 CI에서는 건너뛴다(기존 `describe.skipIf` 방식). 켠 상태에서 값이 빠졌으면 건너뛰지 않고 실패한다. DB를 쓰는 새 시험은 주소가 `127.0.0.1`의 `potata_sync_test`가 아니면 실패한다
- [ ] `../potata-commerce`: Node 내장 test로 순수 규칙을 시험하고, 엔진 동작은 시험 script가 `results/*.json`에 남긴다. 「불가」도 올바른 결과다. 시험 script는 운영에서 실행되지 않는다

---

# 섹션 3 — 할 일 (Tasks)

모든 task 공통: Medusa의 명령·설정·workflow 이름은 코딩 직전에 2.25.5 공식 문서와 설치된 소스로 다시 확인한다. 줄 번호도 코딩 직전에 다시 확인한다. Phase 1~3에서는 운영·개발 DB 주소를 넣지 않는다. 비밀값·주소·상품 내용을 로그에 남기지 않는다. DB를 비우거나 volume을 지우는 명령을 쓰지 않는다. 직접 켠 이 PC의 서버만 끈다.

## Phase 1: 관리자 화면의 실제 모양을 확인하고 읽기 모듈을 넓힌다

- [x] T001 이 PC에서 Medusa 관리자 화면과 시험용 사진 저장소를 켤 수 있게 한다 — `../potata-commerce/package.json` `../potata-commerce/scripts/run-medusa.mjs` `../potata-commerce/medusa-config.ts` `../potata-commerce/.gitignore` `category:ultrabrain`
  - **Goal**: `npm run build:admin`과 `npm run start:admin`으로 관리자 화면이 `http://127.0.0.1:9010/app`에서 열리고, 올린 사진이 같은 서버의 `/static/` 주소로 열린다.
  - **References**: `../potata-commerce/medusa-config.ts:18`(`MEDUSA_ADMIN=on`일 때만 켜짐) · `../potata-commerce/scripts/run-medusa.mjs:24`(명령을 한 곳에서 부름) · `../potata-commerce/node_modules/@medusajs/file-local/dist/services/local-file.js:60`(주소 기본값이 `localhost:9000`이라 그대로 두면 사진이 열리지 않음).
  - **Must DO**: 켜는 값은 script 안에서 넣어 shell 종류와 관계없이 같은 명령이 되게 한다. 사진 저장소 설정은 `@medusajs/medusa/file`에 local 방식과 `http://127.0.0.1:9010/static`을 적는다. `static/`은 `../potata-commerce/.gitignore:6`에 이미 있으므로 확인만 한다. `medusa start`는 `NODE_ENV`가 없으면 production으로 돌아 로그인 cookie가 `secure`가 되고, 이 PC의 `http://127.0.0.1:9010`에서는 로그인이 유지되지 않을 수 있다(`@medusajs/framework/dist/http/express-loader.js:79-82`, 소스로 본 추정). 이 PC의 관리자 실행에만 `projectConfig.cookieOptions`의 `secure: false`를 두고, 운영 설정(T021·T023)에는 들어가지 않는 것을 시험으로 확인한다. 시험용 관리자 계정은 이 PC 전용 이메일로 만들고 비밀번호는 git과 문서에 남기지 않는다. `setup:local`이 `.env.local`을 통째로 다시 쓰므로 그 파일에 두지 않는다. `medusa start`가 관리자 build 결과를 어디서 읽는지 소스로 확인한다.
  - **Must NOT do**: 기존 `start:local`(관리자 꺼짐)의 동작을 바꾸지 않는다. 새 패키지를 넣지 않는다. 실제 사진 저장소 key를 넣지 않는다.
  - **QA**: `npm run typecheck` → exit 0. `npm run build:admin` → exit 0. `npm run start:admin` 뒤 `curl -sL -o /dev/null -w "%{http_code}" http://127.0.0.1:9010/app` → `200`이고, 브라우저에서 로그인해 상품 9개가 보인다. 로그인한 뒤 새로고침해도 유지된다. 사진 하나를 올리면 `/static/` 주소가 `200`이다. `netstat -ano`에서 9010은 `127.0.0.1`에만 열림. `npm run start:local`로 켜면 `/app`이 `200`이 아니다.

- [x] T002 관리자 화면이 만드는 상품의 모양과 읽기 조건 Q15~Q21을 시험한다 — `../potata-commerce/src/scripts/trial-admin.ts` `../potata-commerce/src/lib/trial.ts` `../potata-commerce/package.json` (depends on T001) `category:ultrabrain`
  - **Goal**: 항목마다 `가능`·`조건부`·`불가`와 관찰한 값이 `results/admin.json`에 있고, 수동 품절 표시 방법이 하나로 정해진다.
  - **References**: `../potata-commerce/src/scripts/trial-catalog.ts:16`(시험과 정리의 틀) · `../potata-commerce/src/lib/trial.ts:72`(시험 상품만 지움) · `../potata-commerce/src/lib/product-mapping.ts:72`(옮기기가 만드는 모양, 견줄 대상).
  - **Must DO**: 아래 일곱 가지를 관리자 화면이 쓰는 관리 API로 시험하고, Q15·Q16·Q19는 실제 화면에서도 한 번씩 해 본다.

    | 번호 | 질문 |
    |---|---|
    | Q15 | 관리자 화면에서 새로 만든 상품은 연결 번호·옵션 이름과 값·부가 정보·재고 관리·재고 수량이 읽기 응답에 어떻게 나오나. 옵션 없이 만든 상품도 본다 |
    | Q16 | 옵션 값의 이름을 바꾸면 응답의 옵션 값과 부가 정보가 각각 어떻게 되나 |
    | Q17 | 옵션 부가 정보 `potata_sold_out`을 읽기 key로 읽을 수 있고 재고 수량은 그대로인가. 재고 예약 방식은 읽기 key로 구분되나 |
    | Q18 | 상품·옵션의 부가 정보를 일부만 저장하면 나머지 값이 남나, 지워지나. 사이즈 가이드처럼 여러 겹인 값도 그대로 돌아오나 |
    | Q19 | 올린 사진의 주소 모양, 대표 사진과 나머지 사진의 순서, 한글·빈칸이 든 파일 이름은 어떻게 되나 |
    | Q20 | 읽기 key–판매 채널, 판매 채널–창고 연결이 빠지면 상품과 재고가 어떻게 보이나 |
    | Q21 | 이름·가격·재고를 바꾼 직후의 읽기 응답이 옛 값을 주는 때가 있나 |

    Q20은 이 시험용으로 만든 별도의 key·판매 채널·창고로 하고 끝나면 지운다. Q21은 바꾸고 바로 읽기를 항목마다 20번 되풀이해 옛 값의 횟수를 적는다. 옛 값이 나오면 원인과 막는 설정을 확인해 결과에 적는다.
  - **Must NOT do**: 옮겨 둔 상품 9개와 기본 key·판매 채널·창고의 연결을 바꾸지 않는다. 결과를 맞추려고 기준을 바꾸지 않는다.
  - **QA**: `npm run trial:admin` → `judged=7`, exit 0. 화면에서 만든 상품은 연결 번호가 비어 있으므로 이름을 `TRIAL`로 시작하게 하고, script는 `TRIAL-` 연결 번호의 상품과, `TRIAL` 이름이면서 연결 번호가 빈 상품만 정리한다. 끝난 뒤 `npm run import:dry -- --stock 7` → `create=0 skip=9 variants=40`, `diff=0`. Medusa를 끄고 실행하면 exit 1이고 옛 결과 파일이 남지 않는다.

- [x] T003 시험 결과와 확정한 규칙을 문서에 적는다 — `docs/research/medusa-local-trial.md` `docs/work-plans/medusa-transition-inputs.md` (depends on T002) `category:writing`
  - **Goal**: Q15~Q21의 판정이 시험 결과 문서에 있고, 전환 입력 문서의 「수동 품절을 표현하는 방법」이 정해진 값으로 바뀐다.
  - **References**: `docs/research/medusa-local-trial.md:26`(표의 형식) · `docs/work-plans/medusa-transition-inputs.md:125`(남은 결정).
  - **Must DO**: 1순위는 옵션 부가 정보 방식이다. Q17이 `불가`면 예약 방식에 필요한 것(관리자 권한 key 또는 전용 주소)을 적고 **구현을 멈춰 사용자에게 알린다.** 시험으로 갱신 규칙이 바뀌면 이 계획의 「갱신 규칙」 표도 함께 고친다. 한 상품 한 가격, 사진 올리기, 부가 정보에 둘 값(사이즈 가이드 포함)을 정해진 항목으로 옮긴다.
  - **Must NOT do**: key·개인 경로·원문 로그를 넣지 않는다. 시험하지 않은 것을 확인한 것처럼 적지 않는다.
  - **QA**: `grep -oE '^\| Q(1[5-9]|2[01]) ' docs/research/medusa-local-trial.md | sort -u | wc -l` → `7`. 각 판정이 `../potata-commerce/results/admin.json`과 같다. 기존 Q01~Q14 행의 판정은 그대로다(`git diff`로 확인).

- [x] T004 읽기 모듈이 사본에 필요한 값을 모두 읽고, 실제 옵션 값을 기준으로 삼게 한다 — `lib/medusa-catalog.ts` `lib/medusa-catalog.test.ts` (depends on T002) `category:ultrabrain`
  - **Goal**: 결과 상품에 이름·가격 하나·설명·한/영 설명·대표 사진과 사진 목록·브랜드·분류·할인 전 가격·할인율·태그·사이즈 가이드·사이즈와 색상의 순서·옵션별 재고와 수동 품절이 있고, 값이 빠진 상품은 이유와 함께 `skipped`에 나온다.
  - **References**: `lib/medusa-catalog.ts:6`(요청 항목) · `:67-89`(쪽을 모으는 방법, 바꾸지 않음) · `:150-173`(옵션을 부가 정보로 읽어 상품 전체를 빼는 곳) · `lib/products.ts:158`(분류 6종) · `app/api/admin/catalog/[id]/route.ts:33-35`(가격·할인 전 가격·할인율의 범위) · `lib/product-description.ts`(설명 길이 규칙) · `lib/size-guide.ts:71`(사이즈 가이드의 형식).
  - **Must DO**: 요청 항목에 상품 부가 정보, 옵션의 재고 수량과 재고 관리 여부를 더하고 각각 `+`로 적는다. 옵션은 상품의 옵션 이름과 연결해 읽는다. `Default`만 `""`로 되돌리고 T002에서 확인한 「옵션 없는 상품」도 같은 규칙으로 읽는다. 연결 번호는 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`만 받는다. 재고 수량이 없거나 재고 관리가 꺼져 있으면 0으로 바꾸지 않고 `skipped`다. 옵션 가격이 다르면 `skipped`다. 꼭 있어야 하는 값(브랜드·분류·대표 사진)이 없으면 `skipped`이고, 없어도 되는 값(설명·할인 전 가격·할인율·태그·사이즈 가이드)은 없음으로 읽되 형식이 틀리면 `skipped`다. 사이즈 가이드는 형식만 보고 상품의 사이즈와 맞는지는 보지 않는다. 맞지 않으면 화면이 지금처럼 숨긴다(`lib/products.ts:61`). `potata_sold_out`은 없으면 품절이 아니고, 있으면 `true`·`false`만 받으며 다른 형식이면 `skipped`다. 사진 주소의 허용 목록 확인은 T008·T009의 몫이고 여기서는 주소가 비어 있지 않은지만 본다.
  - **Must NOT do**: 이 모듈에서 환경값을 읽지 않는다. 화면·API에 연결하지 않는다. 일부만 읽힌 목록을 전체처럼 돌려주지 않는다. 오류에 key나 주소를 넣지 않는다.
  - **QA**: `npx vitest run lib/medusa-catalog.test.ts` → exit 0. 쪽 수, 순서, 오류 종류의 기대는 그대로 두고, 요청 항목 문자열·상품 모양·가격 규칙의 기대는 새 규칙에 맞춰 바꾼다. 해당 시험은 `lib/medusa-catalog.test.ts:77-88`과 `:234-249`(옵션 가격이 서로 다른 상품은 이제 `skipped`)이고, 공용 fixture에 브랜드·분류·사진·재고·옵션을 더한다. 새로 다음을 본다: 옵션 이름을 바꾸고 부가 정보가 옛 값일 때 새 이름을 읽음, 부가 정보가 없는 옵션을 읽음, `Default` → `""`, 모르는 옵션 이름, 재고 수량 없음, 재고 관리 꺼짐, 옵션 가격 719·729, 분류 `All`, 브랜드 없음, 할인율 `101`, 연결 번호 `a/b`, 사이즈 가이드 정상·`version: 2`. `npx tsc --noEmit` → exit 0. `grep -rn "medusa-catalog" app components store` → 출력 없음.

- [x] T005 켜 둔 Medusa와 seed의 대조 범위를 넓힌다 — `lib/medusa-catalog.integration.test.ts` (depends on T004) `category:ultrabrain`
  - **Goal**: 상품 9개·옵션 40개의 이름·옵션·가격에 더해 설명·사진·분류·브랜드·할인 전 가격·할인율·재고가 `prisma/seed.ts`와 전부 같다.
  - **References**: `lib/medusa-catalog.integration.test.ts:24`(seed를 글자로 읽는 방법) · `prisma/seed.ts:4`(원본). 옮기기는 한/영 설명·태그·사이즈 가이드를 넣지 않으므로 이 셋은 「없음」으로 견준다.
  - **Must DO**: 재고는 옮길 때 넣은 `7`로 견준다. 환경값이 빠지면 건너뛰지 않고 실패하는 지금의 규칙을 지킨다.
  - **Must NOT do**: `../potata-commerce`의 뽑아 둔 파일을 견줄 기준으로 쓰지 않는다. potata의 `.env*`에 값을 쓰지 않는다.
  - **QA**: Medusa를 켜고 환경값 4개(`RUN_MEDUSA_INTEGRATION=1`과 `MEDUSA_TEST_*` 3개)를 넘겨 `npx vitest run lib/medusa-catalog.integration.test.ts` → 통과, `skipped` 0. Medusa에서 할인율 하나를 바꾸고 실행 → 실패(확인 뒤 되돌림). Medusa를 끄고 실행 → `unavailable`로 실패. 환경값 없이 실행 → 건너뜀, exit 0.

- [x] T006 사용자가 Medusa 관리자를 직접 눌러 보고 불편한 점을 적는다 — `docs/work-plans/medusa-transition-inputs.md` (depends on T002, T003) `category:writing`
  - **Goal**: 사용자가 상품 고치기·재고 고치기·사진 올리기를 한 번씩 해 봤고, 불편한 점과 꼭 필요한 입력 항목이 T017의 입력으로 적혀 있다.
  - **References**: `../potata-commerce/node_modules/@medusajs/cli/dist/create-cli.js`(관리자 계정을 만드는 명령) · 이 계획의 「관리자 기능 조사 결과」 표.
  - **Must DO**: 이름이 `TRIAL`로 시작하는 연습용 상품 하나를 준비한다. 옮겨 둔 상품 9개를 고치면 T005의 대조가 어긋나기 때문이다. 연습용 상품이 있는 동안에는 그 상품이 `skipped`로 나오므로 T005·T014의 대조는 지운 뒤에 돌린다. 관리자를 띄워 두고 `http://127.0.0.1:9010/app`을 알린다. **사용자 계정의 비밀번호는 사용자가 직접 정한다.** 비밀번호를 명령줄·계획·기록·채팅에 적지 않아도 되는 방법(초대 링크 등)을 설치된 소스로 확인해 안내한다. 옛 관리자 화면의 입력 항목(이름·브랜드·분류·가격·할인 전 가격·할인율·설명 3종·사진·사이즈·색상·태그·옵션별 재고·수동 품절·사이즈 가이드·노출)마다 Medusa에서 넣을 자리를 표로 적는다.
  - **바뀐 점(2026-12-28)**: 사용자가 「열어서 잘 되는지 확인해 달라」며 눌러 보기를 맡겼다. 사용자가 손으로 해 본 것은 아니며, 문서에도 그렇게 적는다.
  - **Must NOT do**: 사용자 대신 눌러 보고 사용자가 한 것으로 적지 않는다. 답을 기다리는 동안 다른 task를 멈추지 않는다(T004·T005와 Phase 2는 계속한다).
  - **QA**: 세 가지마다 「됐다·불편하다·못 했다」와 이유가 문서에 있다. 입력 항목 표에 빈칸이 없다. 끝난 뒤 연습용 상품을 지우고 `npm run import:dry -- --stock 7` → `diff=0`. 켠 서버를 끄고 `npm run check:ports` → 세 port가 비어 있음. 사용자가 못 하겠다고 한 항목이 있으면 T017에 넣고, 입력 칸으로 풀 수 없으면 멈추고 사용자에게 묻는다.

- [x] T007 [P] 바뀐 순서와 기준을 ADR-010에 적는다 — `docs/adr/adr-010-commerce-engine-medusa.md` `category:writing`
  - **Goal**: 「ADR-010과 어긋나는 곳」의 여섯 가지가 ADR에 개정 날짜와 함께 있다.
  - **References**: `docs/adr/adr-010-commerce-engine-medusa.md:5`(상태) · `:40`(사이즈 가이드의 기준) · `:41`과 `:89`(상품 사진의 위치) · `:79`(비용) · `:98-109`(전환 순서).
  - **Must DO**: 계획이 직접 승인된 뒤에 고친다. 승인한 날짜와 이 계획의 경로를 적는다. 옛 문구를 지우지 말고 「2026-12 개정」 절에 바뀐 것과 이유를 적은 뒤 표를 맞춘다.
  - **Must NOT do**: 전달받은 말을 승인 근거로 적지 않는다. 나머지 결정(B안, 고정 금액 할인, 직접 지킬 것)을 바꾸지 않는다.
  - **QA**: `grep -c "개정" docs/adr/adr-010-commerce-engine-medusa.md` → `1` 이상. `git diff`에서 바뀐 것이 여섯 가지뿐이고, ADR-007 파일은 바뀌지 않는다. 「판매 시작」이 주문·결제 단계 뒤에 남아 있다.

**Checkpoint**: `npx tsc --noEmit`·`npm run lint`·`npm run test`·`npm run build`가 모두 exit 0이고 T005의 실제 연결 시험이 통과한 기록이 있다. potata 화면은 이전과 같다. PR 1. T006만 남았으면 Phase 2를 먼저 시작할 수 있다.

## Phase 2: 이 PC에서 한 번의 호출로 사본을 맞춘다

이 Phase의 QA 공통:
- **순서**: 시험을 먼저 쓰고 실패를 본 뒤 구현한다. 통과한 뒤 QA의 「망가뜨리기」를 하나씩 해 보고, 시험이 실패하는 것을 확인하고 되돌린다. 끝나면 `git diff`에 그 흔적이 없어야 한다.
- **정적 검사**: task마다 `npx tsc --noEmit`과 `npm run lint` → exit 0.
- **전체 시험**: `npx vitest run --exclude '.claude/**' --exclude '**/node_modules/**'` → exit 0. `npm run test`는 `.claude/worktrees`의 옛 사본까지 돌리므로 이 PC에서는 쓰지 않는다(F1도 같다).
- **build의 DB 주소**: `npm run build`는 상품을 조회하므로 `DATABASE_URL`과 `DIRECT_URL`에 `potata_sync_test` 주소를 shell로 넘긴다. DB는 T014의 「준비」대로 먼저 만들어 둔다.

- [x] T008 [P] 켜는 설정과 사진 주소 규칙을 만든다 — `lib/catalog-source.ts` `lib/catalog-source.test.ts` `lib/catalog-image-source.ts` `lib/catalog-image-source.test.ts` `next.config.ts` `.env.example` (depends on T004) `category:ultrabrain`
  - **Goal**: 설정 여섯 개를 한 곳에서 읽고, 사진을 허용하는 곳의 목록을 `next.config.ts`와 갱신이 함께 쓴다.
  - **References**: `next.config.ts:17-43`(지금의 허용 목록 5개. 글자 그대로 옮긴다) · `lib/medusa-catalog.ts:29-35`(읽기 설정의 모양, `timeoutMs` 포함) · `:148`(주소는 `new URL`로 붙이므로 `MEDUSA_URL`의 경로 부분은 버려진다) · `app/api/orders/reservations/expire/route.ts:9-10`(32자 기준) · `.env.example:15-17`(설명 주석의 형식) · `node_modules/next/dist/shared/lib/match-remote-pattern.js:24-54`(Next가 사진 주소를 견주는 방법) · `node_modules/next/dist/server/image-optimizer.js:646-670`(내부 주소의 사진을 막는 곳).
  - **Must DO**:
    - `lib/catalog-source.ts`는 `server-only`이고 환경값을 인자로 받을 수 있다(기본 `process.env`). 결과는 Result 형태로, 꺼짐(`off`)과 빠진 값 있음(`incomplete`, 빠진 이름 목록)을 구분한다. `CATALOG_SOURCE`는 정확히 `medusa`일 때만 켜짐이다.
    - `MEDUSA_URL`은 `https`이거나 host가 정확히 `127.0.0.1`인 `http`만 받는다. 형식이 틀리거나 비밀값이 32자보다 짧으면 그 이름을 빠진 목록에 넣는다. `CATALOG_IMAGE_BASE_URL`은 비어 있어도 된다.
    - `lib/catalog-image-source.ts`는 `next.config.ts`가 불러오므로 `server-only`와 `@/` 경로를 쓰지 않는다. 허용 목록, `dangerouslyAllowLocalIP` 값, 사진 주소 하나를 확인하는 함수를 내보낸다. **구현 전에** 빈 목록만 내보내는 파일을 `next.config.ts`에서 불러 `npm run build`가 되는지 먼저 본다. 상대 경로로 불러오지 못하면 멈추고 보고한다.
    - 이 PC의 사진은 `CATALOG_SOURCE=medusa`이고 `MEDUSA_URL`의 host가 정확히 `127.0.0.1`일 때만 그 port의 `/static/**`을 더하고, 같은 조건에서만 `dangerouslyAllowLocalIP`를 켠다. 조건이 아니면 그 칸을 아예 넣지 않는다.
    - `CATALOG_IMAGE_BASE_URL`은 `https`, 계정 정보·query·`#` 없음, host와 경로가 영문·숫자·`.`·`-`·`_`·`~`·`/`뿐일 때만 `<경로>/**` 하나로 더한다. 값이 있는데 틀리면 조용히 빼지 않고 이름만 적은 오류로 build를 멈춘다.
    - 주소 확인 함수는 「갱신 규칙」의 「사진 주소」 줄을 따른다. `/products/`로 시작하는 주소는 `//`·`..`·`\`가 없을 때만 받는다. 같은 주소 묶음을 Next의 `matchRemotePattern`에도 넣어 판정이 같은지 시험한다(시험에서만 불러온다).
    - `.env.example`에는 이름 여섯 개와 뜻만 적고 값은 비워 둔다.
  - **Must NOT do**: 지금의 허용 목록을 넓히거나 줄이지 않는다. `images`의 다른 설정과 `headers`를 바꾸지 않는다. 오류와 로그에 값을 넣지 않는다. `.env.local`을 고치지 않는다.
  - **QA**: `npx vitest run lib/catalog-source.test.ts lib/catalog-image-source.test.ts` → exit 0. 보는 것: 꺼짐 = 없음·빈 값·`Medusa`·`medusa `·`true` / 빠진 이름만 나오고 결과 글자에 값이 없음 / 비밀값 31자 거절·32자 통과 / `http://example.com`·`http://127.0.0.1.example.com` 거절 / 설정이 없으면 이미지 설정이 지금의 5개와 완전히 같고 `dangerouslyAllowLocalIP`가 없음 / 운영 모양의 설정(`https` 주소)에서도 그 칸이 없음 / 사진 저장소 주소 `https://img.example.com/shop`은 `/shop/a.jpg` 통과, `/shop2/a.jpg`·`/a.jpg` 거절 / `*`·`http`·계정 정보가 든 값은 오류 / percent-encoding된 파일 이름 통과 / `/products/a.jpg` 통과, `//example.com/a.jpg`·`/products/../a.jpg` 거절. 설정 없이 `npm run build` → exit 0.
  - **망가뜨리기**: `=== "medusa"`를 「값이 있으면」으로 바꿈 · `127.0.0.1` 조건을 뺌 · 저장소 경로를 견주지 않음 → 각각 시험이 실패한다.
  - **영향 범위**: 이미지 설정은 모든 화면이 쓴다. 이 PC의 사진을 여는 옵션(`dangerouslyAllowLocalIP`)이 운영에서 켜지지 않는 것을 확인한다.

- [x] T009 [P] 차이 계산을 순수 함수로 만든다 — `lib/catalog-sync-plan.ts` `lib/catalog-sync-plan.test.ts` (depends on T004) `category:ultrabrain`
  - **Goal**: Medusa 상품과 사본을 넣으면 만들 것·고칠 것·숨길 것·건너뛴 것·멈출 이유가 나온다.
  - **References**: `lib/medusa-catalog.ts:37-68`(입력 상품과 옵션) · `:70-95`(건너뛴 이유 20종) · `prisma/schema.prisma:439-477`(상품 칸) · `:479-494`(옵션 칸, 재고 기본값 5와 유일 조건) · `lib/products.ts:60-61`(화면이 사이즈 가이드를 읽는 방법) · 이 계획의 「갱신 규칙」·「멈춤 장치」.
  - **Must DO**:
    - 입력은 읽은 상품과 건너뛴 목록, 사본(상품과 옵션), 사진 확인 함수다. 출력은 만들 상품, 고칠 상품(**바뀐 칸만**), 만들 옵션, 고칠 옵션, 숨길 상품, 건너뛴 목록, 멈출 이유(없으면 `null`), 화면을 비울 상품 번호, 노출이 바뀌었는지다. 만들고 고치는 순서는 상품 번호 순으로 고정한다.
    - 대표 사진이나 사진 목록에 허용하지 않는 주소가 하나라도 있으면 이유 `image-not-allowed`로 건너뛴다. 이 이유는 이 모듈의 타입에 더하고 `lib/medusa-catalog.ts`는 고치지 않는다.
    - 건너뛴 상품은 연결 번호로 사본을 찾아 값과 노출을 그대로 두며, 「응답에 없는 상품」으로 세지 않는다. 연결 번호가 아예 없는 것(`missing-external-id`)은 어느 사본인지 알 수 없으므로 건너뛴 목록에만 남는다. 번호가 지워진 상품의 사본은 응답에 없는 상품과 같이 숨는다.
    - 멈춤 기준 둘을 이렇게 센다. **상품이 모두 사라짐** = 노출 중인 사본이 있는데, 그 번호 가운데 Medusa에서도 확인되는 것(읽은 것과 건너뛴 것)이 0개. **재고가 모두 0** = 읽은 상품이 1개 이상이고 그 재고의 합이 0인데, 같은 번호의 노출 중인 사본에는 재고가 있음. 멈출 이유가 있어도 차이의 수는 함께 돌려준다(`check`가 쓴다).
    - 새 옵션은 재고와 수동 품절을 항상 담는다. 사라진 옵션은 재고 0으로만 고치고, 이미 0이면 차이가 아니다. 다시 나타난 옵션은 같은 행을 고친다.
    - 사이즈 가이드는 안쪽 항목의 이름 순서만 무시하고 견준다. 배열의 순서는 뜻이 있으므로 그대로 견준다. 사진·사이즈·색상·태그의 순서가 바뀌면 차이다.
  - **Must NOT do**: 「덮지 않는 값」을 출력에 넣지 않는다. 입력을 바꾸지 않는다. DB·네트워크·환경값·시각을 읽지 않는다. 새 이유로 멈추는 기준을 더하지 않는다.
  - **QA**: `npx vitest run lib/catalog-sync-plan.test.ts` → exit 0. 보는 것: 「갱신 규칙」과 「멈춤 장치」 표의 줄마다 1개 이상 / 결과를 사본에 적용해 다시 넣으면 모든 차이 0 / 가격만 바꾸면 고칠 칸이 `price` 하나 / 새 옵션의 재고 0과 수동 품절이 그대로 담김 / 숨긴 상품이 다시 나타나면 노출이 켜짐 / 건너뛴 상품의 사본은 숨지 않고, 사본에 없으면 만들지 않음 / 연결 번호를 아는 상품이 전부 건너뛴 것이면 멈추지 않고 차이 0 / 전부 연결 번호가 없으면 「상품이 모두 사라짐」으로 멈춤 / 사본의 재고가 원래 전부 0이면 재고로 멈추지 않음 / 숨긴 사본에만 재고가 있으면 재고로 멈추지 않음 / 사이즈 가이드의 항목 순서만 다르면 차이 0, 배열 순서가 다르면 차이 1.
  - **망가뜨리기**: 새 옵션에서 재고를 뺌 · 건너뛴 상품을 사라진 것으로 셈 · 멈춤 조건 하나를 뺌 · 사이즈 가이드를 글자 그대로 견줌 · 평점을 출력에 넣음 → 각각 시험이 실패한다.
  - **영향 범위**: 새 파일뿐이다. DB·네트워크·환경값을 쓰지 않는다. 사진 규칙은 인자로 받아 T008을 기다리지 않는다.

- [x] T010 잠금을 잡고 읽어 한 번에 저장한다 — `lib/catalog-sync.ts` `lib/catalog-sync.test.ts` (depends on T008, T009) `category:ultrabrain`
  - **Goal**: 「Approach」 2번의 순서대로 한 transaction 안에서 갱신하고, 결과를 Result 형태로 돌려준다.
  - **References**: `lib/prisma.ts:18`(연결 2개) · `:33`(transaction 시작을 기다리는 시간 5초) · `lib/prisma-transaction.static.test.ts:10`과 `:249-252`(callback은 그 자리에 적고, 안에서 바깥 `prisma`를 쓰지 않는다) · `lib/admin-product-catalog.ts:88`(상품을 고치는 transaction의 지금 모양) · `lib/commerce-schema.ts:3-5` · `app/api/orders/route.ts:17`(주문이 열렸는지 보는 조건) · `prisma/schema.prisma:287-307`과 `:318`(예약 상태는 `Order.reservationStatus`에 있다) · `lib/medusa-catalog.ts:97-106`(읽기 오류의 종류).
  - **Must DO**:
    - 순서: 주문 설정 확인 → transaction 시작 → 잠금 → 예약 확인 → Medusa 읽기 → 사본 읽기 → 차이 계산 → 멈춤 확인 → 쓰기. 첫 질의는 `pg_try_advisory_xact_lock`이고 번호는 상수 하나다. 못 잡으면 Medusa를 부르지 않고 `busy`다.
    - transaction에 `timeout: 20_000`, `maxWait: 2_000`, 격리 수준 Read Committed를 명시한다. 시작을 기다리는 기본값 5초를 그대로 두면 합이 25초가 되어 부르는 쪽이 먼저 끊을 수 있다. 격리 수준을 더 높이면 잠금 전의 값을 볼 수 있다. Medusa 읽기는 8초다.
    - `COMMERCE_ORDERS_ENABLED`가 `true`이거나, `commerceSchemaReady()`일 때 `Order.reservationStatus`가 `ACTIVE`인 행이 있으면 `orders-active`다. 준비되지 않았으면 그 표를 조회하지 않는다. `allow-empty`와 `check`도 같다.
    - 결과는 Result 형태다. 성공 = 만든·고친·숨긴 수, 건너뛴 목록, 화면을 비울 상품 번호, 노출이 바뀌었는지. 실패 = `orders-active`·`busy`·`medusa`(읽기 오류의 종류)·`needs-review`(멈출 이유와 수). `check`는 멈출 이유가 있어도 실패로 답하지 않고 수와 그 이유를 함께 돌려준다. `--allow-empty` 전에 수를 보여 줘야 하기 때문이다(T015).
    - 저장 중의 예외는 잡지 않고 그대로 던진다. 여기서 잡으면 일부만 저장된 채 성공으로 보일 수 있다. 처리는 T012의 맨 바깥이 한다.
    - 사이즈 가이드를 없앨 때는 JSON 값 `null`이 아니라 DB의 빈 값(`Prisma.DbNull`)을 쓴다.
  - **Must NOT do**: 잠금보다 먼저 Medusa나 사본을 읽지 않는다. 연결을 하나 더 쓰지 않는다(`tx`로만 읽고 쓴다). 상품이나 옵션 행을 지우지 않는다. `InventoryAdjustment`에 쓰지 않는다. 캐시를 비우지 않는다(T011의 몫). 실패했을 때 안에서 다시 시도하지 않는다.
  - **QA**: `npx vitest run lib/catalog-sync.test.ts lib/prisma-transaction.static.test.ts` → exit 0. DB와 읽기 모듈은 mock으로 두고 부른 순서를 기록해 본다: 잠금 → 읽기 → 사본 → 쓰기 / 못 잡으면 Medusa 0회·쓰기 0건 / 읽기 오류 4종이 그대로 전달되고 쓰기 0건 / 차이 없음과 `check`는 쓰기 0건 / 바뀐 칸만 씀 / 멈출 이유가 있으면 쓰기 0건, `allow-empty`면 씀 / 주문이 열려 있으면 transaction을 시작하지 않음 / 예약 1건이면 거절, 준비되지 않은 DB면 예약 조회 0회 / 저장 오류가 밖으로 던져짐 / `timeout`·`maxWait`·격리 수준·8초가 넘겨짐.
  - **망가뜨리기**: 잠금을 읽기 뒤로 옮김 · 저장 오류를 잡아 성공으로 돌려줌 · `commerceSchemaReady()` 확인을 뺌 · `check`에서 씀 → 각각 시험이 실패한다.
  - **영향 범위**: 연결 pool이 2개이므로 갱신이 연결 하나를 넘게 쓰지 않아야 한다. `lib/commerce-schema.ts:3`의 조건을 지키지 않으면 표가 없는 운영 DB에서 실패한다.

- [x] T011 바뀐 상품의 화면을 비우고 목록 캐시에 시간 제한을 둔다 — `lib/catalog-cache.ts` `lib/catalog-cache.test.ts` `lib/products.ts` (depends on T010) `category:ultrabrain`
  - **Goal**: 저장이 확정된 뒤 `products` 이름표와 바뀐·새·숨긴 상품의 상세 주소를 비우고, 노출이 바뀌면 `hot-products`도 비운다.
  - **References**: `lib/products.ts:95-99`(시간 제한이 없는 목록 캐시) · `:36-48`(1800초를 이미 쓰는 `hot-products`) · `:91-110`(함께 고칠 설명 주석) · `app/api/admin/products/route.ts:271`(이름표를 비우는 지금의 형태) · `app/api/products/[id]/reviews/route.ts:310`(상세 주소를 비우는 지금의 형태) · `lib/products.test.ts:25`(`next/cache`를 대신하는 방법).
  - **Must DO**:
    - 입력은 T010의 「화면을 비울 상품 번호」와 「노출이 바뀌었는지」뿐이다. 번호가 0개면 아무것도 부르지 않는다. 옵션이나 재고만 바뀐 상품도 번호에 들어 있어야 한다.
    - `revalidateTag("products", { expire: 0 })` 1회, 상품마다 `revalidatePath("/product/<번호>")` 1회, 노출이 바뀌었으면 `revalidateTag("hot-products", { expire: 0 })` 1회.
    - 부르는 것마다 따로 예외를 받아 끝까지 비우고, 하나라도 실패했으면 실패한 수를 담은 실패 결과를 돌려준다. 하나의 실패가 나머지 상품의 화면을 막지 않게 하려는 것이므로 여기서는 맨 바깥이 아닌 곳의 try-catch를 쓰고 이유를 주석에 적는다.
    - `getCachedProductRows`에 `revalidate: 1800`을 더하고 이유를 주석에 적는다. 저장은 됐는데 비우기가 실패하면, 다시 부른 갱신은 차이가 0이라 비우지 않는다. 그때 목록을 바로잡는 것은 이 시간 제한뿐이다.
  - **Must NOT do**: 캐시의 이름(`all-product-rows`)과 이름표를 바꾸지 않는다. `/product/[id]` 전체를 한꺼번에 비우지 않는다. `lib/products.ts`의 다른 함수를 정리하지 않는다. 기존 관리자 주소가 쓰는 캐시 코드를 이 파일로 옮기지 않는다(T030에서 없앤다).
  - **QA**: `npx vitest run lib/catalog-cache.test.ts lib/products.test.ts` → exit 0. 보는 것: 번호 0개면 0회 / 번호 3개면 상세 3회와 목록 1회 / 노출이 그대로면 `hot-products` 0회 / 첫 번째가 실패해도 나머지를 모두 부르고 결과는 실패 / `unstable_cache`에 넘긴 값이 `all-product-rows`는 `{ revalidate: 1800, tags: ["products"] }`(넘긴 값을 기록하는 mock으로 확인). `npm run build` → exit 0이고 상품 화면의 다시 만드는 주기가 전과 같다(목록 30분, 상세 1시간).
  - **망가뜨리기**: 상세 주소 비우기를 뺌 · `revalidate`를 뺌 · 첫 실패에서 멈춤 · 실패를 성공으로 돌려줌 → 각각 시험이 실패한다.
  - **영향 범위**: 시간 제한은 켜기 전 운영에 적용되는 유일한 변화다. 근거는 「운영 영향」에 있다. `app/product/[id]/page.tsx:6`의 1시간은 바꾸지 않는다.

- [x] T012 갱신 주소를 만든다 — `app/api/catalog/sync/route.ts` `app/api/catalog/sync/route.test.ts` (depends on T010, T011) `category:ultrabrain`
  - **Goal**: Medusa가 부르는 주소 하나가 「응답과 재시도」 표대로 답한다.
  - **References**: `app/api/orders/reservations/expire/route.ts:9-13`(비밀값 확인) · `:15-23`(맨 바깥 try-catch, 답과 로그의 모양) · `app/api/orders/reservations/expire/route.test.ts`(시험의 틀) · `lib/server-log.ts:105-113`(로그 함수 셋) · `:78`(`name`·`code`·`dbCode`·`kind`라는 key는 쓸 수 없다) · 이 계획의 「응답과 재시도」.
  - **Must DO**:
    - `POST`만 두고 순서는 설정(503) → 비밀값(401) → `mode`(400) → 갱신 → 캐시 비우기다. `mode`는 주소의 query에서 읽고 없음·`check`·`allow-empty`만 받는다. 두 번 적힌 `mode`도 400이다. `export const maxDuration = 60`을 둔다.
    - 비밀값 확인은 지금의 방식(32자 이상, Bearer, 길이를 견준 뒤 `timingSafeEqual`)과 같다.
    - 결과를 표대로 옮긴다: 성공 200 · `busy` 503 `SYNC_BUSY` · Medusa 읽기 오류 502 · `needs-review` 409 `SYNC_NEEDS_REVIEW` · `orders-active` 409 `ORDERS_ACTIVE` · 저장 예외와 캐시 비우기 실패 500.
    - 성공의 답에는 만든·고친·숨긴 수와 건너뛴 상품의 연결 번호·이유만 담는다. `check`이면 멈출 이유(없으면 `null`)를 더한다. 409의 답에는 이유 코드와 수를 담는다.
    - 설정이 빠졌을 때 답에는 빠진 이름을 넣지 않는다. 이름은 서버 로그에만 남긴다. 꺼짐과 401은 로그를 남기지 않는다.
    - `check`는 캐시를 비우지 않는다.
  - **Must NOT do**: 요청 본문을 읽지 않는다. `GET`을 만들지 않는다. 답과 로그에 상품 이름·가격·주소·비밀값을 넣지 않는다. 예외의 문구를 답에 넣지 않는다. 기존 예약 만료 주소를 고치거나 공통 함수로 묶지 않는다.
  - **QA**: `npx vitest run app/api/catalog/sync/route.test.ts lib/server-log.static.test.ts` → exit 0. 보는 것: 「응답과 재시도」 표의 줄마다 1개 이상(마지막 줄 「25초」는 부르는 쪽인 T015에서 본다) / 꺼짐·설정 빠짐·비밀값 틀림·`mode` 틀림에서 갱신과 캐시 비우기 0회 / 비밀값 없음·길이 다름·길이는 같고 글자가 다름 모두 401 / `mode=force`·빈 값·두 번 적힘은 400 / 본문이 깨진 JSON이어도 200 / 저장 예외의 답에 예외 문구가 없음 / 캐시 비우기 실패는 500 / `maxDuration`이 60. 설정 없이 `npm run build`와 `npm start`를 하고 `curl -s -o /dev/null -w "%{http_code}" -X POST http://127.0.0.1:3000/api/catalog/sync` → `503`. 이 server에는 T014의 `potata_sync_test` 주소만 넘기고, 3000번이 쓰이고 있으면 다른 port로 하며, 끝나면 끈다.
  - **망가뜨리기**: 비밀값 확인을 갱신 뒤로 옮김 · 모르는 `mode`를 없음으로 처리 · 캐시 실패를 200으로 답함 · `busy`를 200으로 답함 → 각각 시험이 실패한다.
  - **영향 범위**: 새 공개 주소다. 비밀값이 없는 요청이 DB나 Medusa에 닿지 않아야 한다.

- [x] T013 [P] 켜져 있으면 seed가 멈추게 한다 — `prisma/seed.ts` `lib/seed-guard.test.ts` `category:quick`
  - **Goal**: `CATALOG_SOURCE=medusa`이면 DB에 쓰기 전에 이유를 알리고 exit 1이다.
  - **References**: `prisma/seed.ts:196-197`(`main`의 시작. 여기 첫 줄에 넣는다) · `:221`(쓰는 곳) · `:232-239`(예외를 받아 exit 1로 끝나는 곳) · `prisma.config.ts:9`(실행 명령 `tsx prisma/seed.ts`) · `lib/medusa-catalog.integration.test.ts:40-45`(상품 배열을 글자로 읽는 시험).
  - **Must DO**: `main()`의 첫 줄에서 `process.env.CATALOG_SOURCE`가 `medusa`이면 이유를 담은 예외를 던진다. 지금의 `catch`가 알리고 exit 1로 끝낸다. seed는 불러오기만 해도 실행되므로 시험은 자식 process로 돌리고, DB 주소는 닿지 않는 값(`127.0.0.1`의 port 1)을 `DATABASE_URL`과 `DIRECT_URL`에 넘긴다. 자식 process에는 필요한 환경값만 골라 넘기고 이 PC의 다른 값은 물려주지 않는다. `CATALOG_SOURCE` 한 값만 보므로 T008을 기다리지 않는다.
  - **Must NOT do**: `const PRODUCTS = [` 배열의 모양과 값을 바꾸지 않는다. `lib/catalog-source.ts`를 불러오지 않는다(`server-only`라 seed에서 실행되지 않는다). 시험에서 닿을 수 있는 DB 주소를 쓰지 않는다. seed를 지우지 않는다.
  - **QA**: `npx vitest run lib/seed-guard.test.ts` → exit 0. 보는 것: `medusa`이면 exit 1, 알림에 `CATALOG_SOURCE`가 있고 「시드 시작」이 없음 / 빈 값이면 「시드 시작」이 나오고 알림은 없음(그 뒤 연결 오류로 끝나는 것이 정상). `git diff prisma/seed.ts` → `main()` 안의 추가뿐이다.
  - **망가뜨리기**: 확인을 쓰는 반복문 뒤로 옮김 · 확인을 뺌 → 각각 시험이 실패한다.
  - **영향 범위**: 켜진 사본을 옛 값으로 덮는 일을 막는다.

- [x] T014 실제 DB와 Medusa로 갱신을 시험한다 — `lib/catalog-sync.integration.test.ts` (depends on T012) `category:ultrabrain`
  - **Goal**: Success Criteria의 두 번째·세 번째·네 번째 항목이 실제 Postgres에서 확인된다.
  - **References**: `lib/medusa-catalog.integration.test.ts:9-16`(Medusa 연결 값과 주소 확인) · `:53-93`(대조의 모양) · `lib/shared-daily-limit.integration.test.ts:7-16`(DB 주소를 확인하고 아니면 실패하는 방법) · `:25-31`(자기가 만든 행만 지우는 정리) · `lib/products.test.ts:25`(`next/cache`를 대신하는 방법. Next 밖에서는 캐시 함수가 동작하지 않는다) · `prisma.config.ts:4-5`와 `:12`(shell에 값이 없으면 `.env.local`의 주소를 쓴다).
  - **준비**: ① Medusa와 상품 9개(재고 7)가 T005 때와 같은지 `npm run import:dry -- --stock 7` → `diff=0`으로 본다. ② `docker exec potata-commerce-postgres createdb -U potata potata_sync_test`(이미 있으면 그대로 쓴다). ③ `DATABASE_URL`과 `DIRECT_URL`을 **둘 다** `127.0.0.1:15461/potata_sync_test`로 shell에 넣고, host와 DB 이름만 출력해 확인한 **뒤에** `npm run db:migrate:deploy`와 `npx prisma db seed`를 실행한다. 하나라도 비어 있으면 `.env.local`의 주소로 이어지므로 실행하지 않는다.
  - **Must DO**:
    - `RUN_CATALOG_SYNC_INTEGRATION=1`일 때만 돌고 `CI` 값으로는 켜지지 않는다. 켠 상태에서 `MEDUSA_TEST_*` 3개가 빠졌거나, DB 주소가 host `127.0.0.1`·port `15461`·이름 `potata_sync_test`와 하나라도 다르면 첫 질의 전에 실패한다.
    - T012의 `POST`를 직접 부른다. 캐시 함수만 mock이고 DB와 Medusa 읽기는 진짜다. 값이 바뀐 상황은 읽기 모듈의 진짜 결과를 받아 일부만 고쳐 돌려주는 방법으로 만든다. Medusa의 자료는 바꾸지 않는다.
    - 시험마다 먼저 갱신을 한 번 해 사본을 Medusa와 맞춘 뒤 시작한다. 시험이 만든 회원·리뷰·찜·문의·상품만 끝나고 지운다.
    - 아래를 모두 본다: ① 대조 범위 전부가 Medusa에서 읽은 값과 같음(상품 9개·옵션 40개) ② 두 번째 갱신은 쓰기 0건이고 상품과 옵션의 `updatedAt`이 그대로 ③ 첫 갱신의 읽기를 멈춰 둔 사이 값이 바뀌고 두 번째가 오면, 두 번째는 `SYNC_BUSY`이고 그것을 다시 부른 뒤 사본이 최신 값과 같음 ④ 마지막 상품에 DB가 거절하는 값(정수 한도를 넘는 가격)을 넣으면 500이고 앞의 상품까지 전부 그대로 ⑤ Medusa에 없는 상품은 숨고 달린 리뷰·찜·문의가 남음 ⑥ 평점·리뷰 수·조회수·`createdAt`이 그대로 ⑦ 새 옵션의 재고 0과 3이 그대로 들어감 ⑧ 사라진 옵션은 행이 남고 재고 0 ⑨ 전 상품 0개와 전 재고 0은 409이고 쓰기 0건, `allow-empty`로만 통과 ⑩ `check`는 쓰기 0건이고 수가 실제 갱신과 같음 ⑪ 갱신이 끝난 뒤 같은 잠금을 다시 잡을 수 있음(④의 실패 뒤에도).
  - **Must NOT do**: 표를 비우거나 DB를 다시 만드는 명령을 쓰지 않는다. `.env*`에 주소를 적지 않는다. Medusa DB(`potata_commerce`)에 연결하지 않는다. 기다리는 시간을 늘려 동시 시험을 통과시키지 않는다(멈춤과 풀림을 신호로 맞춘다).
  - **QA**: 위 환경값을 넘겨 `npx vitest run lib/catalog-sync.integration.test.ts` → exit 0, 건너뜀 0. 바로 한 번 더 → exit 0. 환경값 없이 → 전부 건너뜀, exit 0. DB 이름만 다르게 넘기면 → 첫 질의 전에 실패. `RUN_CATALOG_SYNC_INTEGRATION=1`에 `MEDUSA_TEST_URL`만 빼면 → 실패. 끝난 뒤 `npm run import:dry -- --stock 7` → `diff=0`(Medusa의 자료가 그대로).
  - **망가뜨리기**: T010의 잠금을 뺌 → ③이 실패. transaction을 풀어 하나씩 저장 → ④가 실패. 숨기기를 삭제로 바꿈 → ⑤가 실패. 새 옵션에서 재고를 뺌 → ⑦이 실패.
  - **영향 범위**: `potata_sync_test`만 쓴다. CI에서는 건너뛴다.

**Checkpoint**: `npx tsc --noEmit`·`npm run lint`·위 「전체 시험」·`npm run build`(설정 없이)가 모두 exit 0이고 T014의 통과 기록이 있다. 설정을 켠 이 PC에서 갱신 주소를 한 번 부르면 사본이 맞고, 설정이 없으면 503이며 화면은 이전과 같다. PR 2.

## Phase 3: 이 PC에서 Medusa를 고치면 자동으로 반영된다

이 Phase의 QA 공통:
- **순서와 되돌림**: Phase 2와 같다(시험 먼저 → 구현 → 「망가뜨리기」를 하나씩 → 되돌림).
- **정적 검사**: `../potata-commerce`에서 `npm run typecheck`와 `npm test` → exit 0. `npm test`는 Node가 `.ts`를 바로 실행하므로, 시험하는 `src/lib` 파일은 Medusa 패키지와 확장자 없는 상대 경로를 불러오지 않는다.
- **설정 값**: Medusa 쪽 이름은 `POTATA_SYNC_URL`(potata의 주소, 경로 없이)과 `POTATA_SYNC_SECRET`(potata의 `CATALOG_SYNC_SECRET`과 같은 값)이다. git이 무시하는 `../potata-commerce/.env`에만 적는다(`loadEnv`가 이 PC에서 읽는 파일은 이것뿐이다). shell에 넣은 값이 파일보다 먼저이므로, 빈 값을 넣으면 그 실행만 꺼진다. potata에는 파일을 만들지 않고 이 값을 읽어 shell로 넘긴다. 값은 출력하지 않는다.
- **연습용 상품**: T006의 상품은 2026-12-28에 지웠다. T015·T016의 시험은 자기가 만든 상품의 id만 지운다.

- [ ] T015 변경 알림과 15분 정기 갱신, 직접 부르는 명령을 만든다 — `../potata-commerce/src/subscribers/catalog-changed.ts` `../potata-commerce/src/jobs/catalog-sync.ts` `../potata-commerce/src/lib/notify-potata.ts` `../potata-commerce/test/notify-potata.test.ts` `../potata-commerce/src/scripts/trial-notify.ts` `../potata-commerce/scripts/sync-potata.mjs` `../potata-commerce/package.json` `../potata-commerce/medusa-config.ts` (depends on T012) `category:ultrabrain`
  - **Goal**: 상품·옵션·재고·재고 예약이 바뀌면 potata의 갱신 주소를 부르고, 실패하면 정해진 만큼 다시 부른다.
  - **구독할 알림**: `product.created|updated|deleted` · `product-variant.created|updated|deleted` · `inventory-level.created|updated|deleted` · `reservation-item.created|updated|deleted`. 가격만 바꾸면 `product-variant.updated`만 나가므로 이것을 빼면 안 된다. 옵션 이름과 값은 따로 나가므로 `product-option.updated`와 `product-option-value.updated`도 듣는다. 재고는 `inventory.inventory-level.updated`도 함께 나가지만(Q04의 기록) 같은 변경이므로 듣지 않는다.
  - **References**(`node_modules/@medusajs`는 `../potata-commerce` 아래):
    - `app/api/catalog/sync/route.ts:15-78`(답의 코드와 모양의 기준) · `../potata-commerce/medusa-config.ts:22`(`workerMode`)와 `:55`(알림 모듈) · `../potata-commerce/scripts/run-medusa.mjs:7`(`.mjs`에서 `src/lib`의 `.ts`를 부르는 방법) · `../potata-commerce/src/lib/trial.ts:36`(`createTrialProduct`)과 `:141`(`adminClient`).
    - `node_modules/@medusajs/event-bus-redis/dist/loaders/index.js:10`(`options.jobOptions`) · `dist/services/event-bus-redis.js:245-253`(기본값 `attempts: 1`, 성공 기록은 지우고 실패 기록은 남김) · `:55-58`과 `:97-113`(다시 부르는 단위는 알림 하나이고, 그 안에서 끝난 subscriber는 빼고 실패한 것만 다시 부른다. 그래서 T016과 같은 `product.created`를 들어도 서로 되풀이시키지 않는다).
    - `node_modules/@medusajs/framework/dist/jobs/job-loader.js:49-59`(job의 `config`는 `name`과 `schedule`) · `node_modules/@medusajs/workflow-engine-redis/dist/utils/workflow-orchestrator-storage.js:285-293`(앞의 실행이 끝나지 않았으면 이번 실행을 건너뛴다. 서버가 하나면 겹쳐 돌지 않는다).
    - `node_modules/@medusajs/medusa/dist/commands/exec.js:46`과 `node_modules/@medusajs/framework/dist/config/config.js:121-131`(exec는 `MEDUSA_WORKER_MODE=server`를 넣지만, 설정 파일에 `workerMode`가 적혀 있으면 그 값이 이긴다).
  - **Must DO**:
    - **일하는 곳을 서버로 한정**: `medusa-config.ts`의 `workerMode`를 `MEDUSA_WORKER_MODE`가 `server`이면 `server`, 아니면 지금처럼 `shared`로 한다. 지금대로 두면 exec로 도는 script도 알림을 가져가 처리하다가 도중에 끝나고, 그 script의 설정으로 potata를 부른다.
    - **재시도**: 알림 모듈의 `options`에 `jobOptions: { attempts: 5, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: { age: 3600, count: 1000 }, removeOnFail: { age: 3600, count: 1000 } }`를 둔다. 모두 5번 부르고 간격은 2·4·8·16초다.
    - **`notify-potata.ts`**: 환경값을 인자로 받아 주소와 비밀값을 확인하는 함수와, 한 번 부르는 함수를 둔다. 결과는 Result 형태다. 이 Phase에서 주소는 `http://127.0.0.1:<port>`만 받는다(이 PC의 시험이 운영 potata를 부르지 않게. 운영의 `https`는 T021에서 연다). 비밀값은 32자 이상이다. 부르는 제한 시간은 답을 다 읽을 때까지 **25초**이고 `redirect: "error"`다. 200이어도 답이 `success: true`가 아니면 실패로 본다.
    - **25초의 까닭**: 갱신의 transaction 20초보다 길고, 함수 최대 60초를 다 기다려 다른 알림을 미는 일은 없다. 끊긴 뒤에도 potata의 갱신은 계속 돌 수 있지만 받는 쪽의 잠금 덕분에 겹치지 않는다(`SYNC_BUSY`).
    - **subscriber**: 200은 끝, 409는 코드와 `stop`을 오류로 기록하고 끝, 나머지(연결 실패·시간 초과·401·5xx)는 예외를 던져 다시 부르게 한다. 알림의 내용은 읽지 않는다. `context.subscriberId`를 명시한다.
    - **정기 갱신**: `schedule: "*/15 * * * *"`. 실패하면 기록만 남기고 다시 부르지 않는다. 다음 15분이 메운다.
    - **기록**: 수와 코드만 남긴다. 건너뛴 상품이 있으면 연결 번호와 이유를 한 줄로 묶는다. 설정이 없거나 틀리면 이름만 적어 한 번 알리고, 부르지도 예외를 던지지도 않는다.
    - **묶지 않는다**: 상품 하나를 저장해도 알림이 여러 개 올 수 있지만 한 번으로 묶지 않는다. 묶는 설정(`deduplication`)을 모듈에 두면 다른 알림까지 버려진다. 갱신 1번은 약 0.4초이고 차이가 없으면 쓰기 0건이다.
    - **직접 부르는 명령**: `npm run sync:potata`는 `.env`를 읽고 옵션 없음·`--check`·`--allow-empty`만 받는다. 성공은 수를 보이고 exit 0, 나머지는 코드를 보이고 exit 1이다. `--allow-empty`는 먼저 `check`로 바뀔 수와 멈춘 이유를 보이고, `yes`를 입력받은 뒤에만 부른다. 멈춘 이유가 없으면 부르지 않고 옵션 없는 명령을 안내한다.
    - **실제 확인 `trial-notify.ts`**: `127.0.0.1:9019`에 받는 서버를 열고, 관리 API로 상품을 바꿔 부른 횟수와 간격을 센다. 결과는 `results/notify.json`이다. 항목 사이에는 3초 동안 새 호출이 없을 때까지 기다린다. Q23~Q26은 알림이 하나만 나오는 변경(재고 수량)으로 하고, 먼저 1회만 오는지 확인한다. 15분 정각의 정기 갱신이 횟수에 섞이지 않게 정각을 피해 시작한다.

    | 번호 | 확인할 것 | 통과 기준 |
    |---|---|---|
    | Q22 | 이름·가격만·재고·재고 예약·옵션 값 이름·숨기기·삭제가 각각 도착하나(Q04에서 못 본 것) | 일곱 가지 모두 1회 이상 |
    | Q23 | 받는 쪽이 500을 두 번 주고 세 번째에 200을 주면 | 그 알림은 3회, 간격은 2초·4초 이상 |
    | Q24 | 답하지 않으면 | 25초 안팎에 끊고 다시 부름 |
    | Q25 | 409를 주면 | 그 알림은 1회, 기록에 코드 |
    | Q26 | 계속 500이면 | 5회 부르고 멈춤. 그 뒤의 다른 알림은 도착 |
  - **Must NOT do**: 알림에 상품 내용을 싣지 않는다. 비밀값·주소·상품 이름을 기록하지 않는다. 안에서 따로 재시도하지 않는다. `concurrency`를 바꾸지 않는다. 새 패키지를 넣지 않는다. potata 코드를 고치지 않는다.
  - **QA**:
    - `npm test` → exit 0. `notify-potata.test.ts`가 임시 port의 Node `http` 서버로 본다: 답의 코드마다 맞는 결과 / Bearer 비밀값이 가고 본문은 없음 / 200에 HTML이면 실패 / 다른 곳으로 보내는 답(302)은 실패 / 제한 시간을 짧게 넘겨 끊김 확인 / 비밀값 31자·`https`·다른 host·경로가 붙은 주소 거절 / 결과와 오류 글자에 비밀값 없음.
    - 서버를 `POTATA_SYNC_URL=http://127.0.0.1:9019`로 켜고 `npm run trial:notify` → `judged=5`, 전부 통과, exit 0. 끝난 뒤 `npm run import:dry -- --stock 7` → `diff=0`.
    - 실제 potata(`potata_sync_test`)를 켜고 `npm run sync:potata -- --check` → 수가 나오고 exit 0. potata를 끄면 exit 1. `--foo` → 부르지 않고 exit 1. 서버를 켜 둔 채 다음 15분 정각에 정기 갱신의 기록이 1줄 있다.
    - `POTATA_SYNC_URL`을 빈 값으로 켜고 상품을 고치면 → 알림 1줄, 재시도 0회.
  - **망가뜨리기**: `product-variant.updated`를 뺌 → Q22 실패 · `jobOptions`를 뺌 → Q23 실패 · 제한 시간을 뺌 → Q24 실패 · 409에서 예외를 던짐 → Q25 실패 · 200의 본문을 확인하지 않음 → 단위 시험 실패.
  - **영향 범위**: 재시도와 기록 보관 설정은 앞으로 만들 모든 subscriber에 적용된다. 알림은 한 번에 하나씩 처리되므로, 주문 알림이 생기는 ADR-010의 3단계에서 `workerOptions.concurrency`를 다시 정한다. 상품 하나를 저장해도 알림이 여러 개 올 수 있다. 바뀐 것이 없는 갱신은 쓰기 0건이다.

- [ ] T016 [P] 연결 번호가 빈 상품에 번호를 채운다 — `../potata-commerce/src/subscribers/fill-external-id.ts` `../potata-commerce/src/jobs/fill-external-id.ts` `../potata-commerce/src/lib/external-id.ts` `../potata-commerce/src/lib/trial.ts` `../potata-commerce/test/external-id.test.ts` (depends on T002) `category:ultrabrain`
  - **Goal**: 관리자 화면에서 만든 상품이 손을 대지 않아도 potata에 나타날 수 있는 번호를 갖는다.
  - **References**: `lib/medusa-catalog.ts:20-21`(potata가 받는 번호의 형식) · `:209-212`(없음·형식 틀림·겹침을 거르는 곳) · `../potata-commerce/src/lib/trial.ts:76-100`(시험 상품을 고르는 규칙) · `../potata-commerce/node_modules/@medusajs/product/dist/models/product.js:90`(`external_id`는 비어 있을 수 있고 유일 조건을 직접 거는 표시가 없다) · `../potata-commerce/node_modules/@medusajs/core-flows/dist/product/workflows/update-products.js:351`(고치면 `product.updated`가 나간다).
  - **Must DO**:
    - **넣는 값은 그 상품의 Medusa 번호(`prod_…`)다.** 무작위 번호를 쓰면 subscriber와 job이 동시에 빈 값을 보고 서로 다른 번호를 넣어, 이미 쓰인 상품 주소가 바뀔 수 있다. 상품에서 정해지는 값은 몇 번을 넣어도 같다. potata의 번호 형식에 맞는지도 확인한다.
    - 비어 있음은 `null`과 빈 글자(빈칸만 있는 것 포함)다. 저장하기 직전에 상품을 다시 읽어 비어 있을 때만 `updateProductsWorkflow`로 넣는다. DB를 직접 고치지 않는다. 그래야 `product.updated`가 나가 갱신이 이어진다.
    - subscriber는 `product.created`만 듣는다. 알림의 id 하나만 보고, 그 사이 지워진 상품이면 조용히 끝낸다. `context.subscriberId`를 명시한다.
    - 이미 있던 빈 번호와 알림을 놓친 상품은 job이 메운다. `schedule: "10-59/15 * * * *"`로 정기 갱신보다 5분 먼저 돌고, 빈 상품을 모두 찾아 같은 함수를 부른다. T015의 job에 넣지 않으므로 두 task가 서로 기다리지 않는다.
    - 초안(Draft) 상품에도 넣는다. 나중에 공개할 때 번호가 이미 있다.
    - `cleanTrialProducts`가 「이름이 `TRIAL`로 시작하고, 번호가 비었거나 Medusa 번호와 같은 상품」도 지우게 고친다. 고치지 않으면 화면에서 만든 시험 상품이 번호를 얻는 순간 정리되지 않는다. 고르는 규칙은 순수 함수로 빼 시험한다.
  - **Must NOT do**: 이미 있는 번호를 고치지 않는다(형식이 틀리거나 겹쳐도 그대로 두며, potata가 건너뛴 이유로 알린다). 이름이나 주소 이름(handle)으로 번호를 짓지 않는다. 채운 뒤 potata를 직접 부르지 않는다.
  - **QA**:
    - `npm test` → exit 0. 보는 것: `null`·빈 글자·빈칸이면 채움 / `1`·`a/b`처럼 값이 있으면 그대로 / 만든 값이 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`에 맞음 / 정리 규칙은 `TRIAL` 이름에 빈 번호·`TRIAL-` 번호·Medusa 번호면 지우고, `TRIAL` 이름에 `9`이거나 다른 이름에 Medusa 번호면 지우지 않음.
    - 서버를 켜고 관리 API로 번호 없는 상품을 만든다 → 10초 안에 번호가 Medusa 번호와 같다. 이름을 고친다 → 번호가 그대로다. 만든 상품만 지운다.
    - 서버를 끈 채 `npm run import:dry -- --stock 7` → `diff=0`(상품 9개의 번호가 그대로). 서버를 다시 켜고 다음 job 시각(10·25·40·55분) 뒤 → 번호가 빈 상품 0개.
  - **망가뜨리기**: 비었는지 보지 않고 넣음 · 무작위 번호로 바꿈(같은 상품에 두 번 부른 결과가 달라짐) · 정리 규칙에서 이름 확인을 뺌 → 각각 단위 시험이 실패한다.
  - **영향 범위**: 이 번호가 상품 주소가 된다(ADR-005). 한 번 정하면 바꾸지 않는다.

- [ ] T017 [P] Medusa 상품 화면에 potata 정보 입력 칸을 만든다 — `../potata-commerce/src/admin/widgets/potata-product.tsx` `../potata-commerce/src/admin/lib/potata-fields.ts` `../potata-commerce/test/potata-fields.test.ts` (depends on T002, T006) `category:visual-engineering`
  - **Goal**: 브랜드·분류(6종 고르기)·한/영 설명·할인 전 가격·할인율·태그·사이즈 가이드와 옵션별 수동 품절을 이름 붙은 한국어 칸에서 넣는다.
  - **T006에서 나온 것**: 칸의 맨 위에 「재고 고치기」(`/products/<id>/stock`)로 바로 가는 버튼을 둔다. 재고 표의 입력 함정(전환 입력 문서 4절)은 버튼 옆의 짧은 안내로 알린다. 좁은 화면에서도 이 칸은 옆으로 밀지 않고 쓸 수 있어야 한다. 옮긴 상품 9개의 목록 사진은 관리자 화면에서 열리지 않는데, 사진을 새 저장소로 옮기는 T028에서 풀린다.
  - **References**(`node_modules/@medusajs`는 `../potata-commerce` 아래):
    - `docs/work-plans/medusa-transition-inputs.md` 4절(입력 항목 표) · `lib/medusa-catalog.ts:220-258`(옵션을 거르는 이유)과 `:288-327`(부가 정보를 거르는 이유) · `lib/size-guide.ts:20-83`(사이즈 가이드의 형식과 한도) · `lib/product-description.ts:3`(설명 10,000자) · `lib/constants.ts:36-44`(분류).
    - `node_modules/@medusajs/admin-shared/dist/index.js:207`(자리 이름 `product.details.after`) · `node_modules/@medusajs/admin-sdk/dist/index.d.ts:80`(`defineWidgetConfig`) · `node_modules/@medusajs/dashboard/dist/chunk-K7ZULHY2.mjs:6-9`(상품 화면이 넘기는 자료에는 옵션이 없다) · `node_modules/@medusajs/dashboard/dist/hooks.d.ts:1403·1409·1748`(`useUpdateProductVariantsBatch`·`useProduct`·`useUpdateProduct`).
    - `node_modules/@medusajs/utils/dist/common/merge-metadata.js:15-33`(보낸 key만 바뀌고, 빈 글자를 보내면 그 key가 지워진다. 안쪽 값은 통째로 바뀐다).
  - **Must DO**:
    - **자리와 읽기**: `product.details.after`에 둔다. 넘겨받은 자료에서는 상품 id만 쓰고, 부가 정보·옵션(값·가격·재고 관리·부가 정보)·대표 사진·상태·연결 번호는 `useProduct`로 필요한 항목을 적어 따로 읽는다. 저장은 `@medusajs/dashboard/hooks`의 위 함수로 한다. 그러면 로그인과 화면 새로 고침을 관리자 화면과 함께 쓴다. **구현 전에** 빈 칸 하나로 `npm run build:admin`이 되는지 먼저 본다.
    - **칸**: 브랜드 / 분류(`Outer`·`Top`·`Bottom`·`Dress`·`Acc`·`Shoes` 고르기) / 한국어 설명과 영어 설명(여러 줄) / 할인 전 가격 / 할인율 / 태그(하나씩 더하고 빼기) / 사이즈 가이드 / 옵션마다 수동 품절 / 연결 번호(읽기만).
    - **사이즈 가이드**: 행은 상품의 사이즈로 저절로 만든다. 사용자는 기준(옷·몸), 열의 이름, 숫자, 덧붙일 말만 넣는다. 열의 key는 이미 있으면 그대로 두고 새 열이면 자동으로 짓는다. 비우면 통째로 지운다. 사이즈가 없는 상품이면 칸 대신 안내를 보인다.
    - **저장**: 바뀐 key만 보낸다. 비운 칸은 빈 글자를 보내 지운다(값이 `null`로 남은 옮긴 상품도 같다). 목록과 표는 전체를 보낸다. 수동 품절은 켜면 `true`, 끄면 빈 글자이고, 바뀐 옵션만 한 번에 묶어 `useUpdateProductVariantsBatch`로 보낸다.
    - **두 번에 나눠 저장**: 상품 다음에 옵션을 저장한다. 하나만 실패하면 어느 쪽이 실패했는지 보이고 입력한 값을 남긴다. 다시 저장하면 남은 것만 보낸다.
    - **확인**: `potata-fields.ts`는 화면과 통신이 없는 순수 함수다. 부가 정보 → 입력 값, 입력 값 → 보낼 것, 문제 목록을 돌려준다. 문제 목록은 potata가 건너뛰는 이유 가운데 이 화면에서 알 수 있는 것을 모두 본다: 브랜드·분류·대표 사진 없음, AED 가격 없음·옵션마다 다름·정수 아님, 재고 관리 꺼짐, `Size`·`Color`가 아닌 옵션, 할인 전 가격이 가격보다 낮음, 할인율 0~100 밖, 설명 길이, 태그·사이즈 가이드·수동 품절의 형식.
    - 문제가 있으면 「potata에 반영되지 않습니다」와 이유를 한국어로 보인다. 사이즈 가이드가 상품의 사이즈와 맞지 않으면 「고객 화면에 보이지 않습니다」를 보인다. 상태가 Published가 아니면 「숨겨진 상품입니다」를 보인다. 문제가 있어도 저장은 막지 않는다. 다만 이 화면의 칸이 틀린 형식이면 저장하지 않고 그 칸을 알린다.
    - 부가 정보에 숫자로 바뀐 브랜드처럼 형식이 틀린 값이 있으면 그 값을 글자로 보여 주고 문제로 알린다. 조용히 고쳐 저장하지 않는다.
  - **Must NOT do**: 새 패키지를 넣지 않는다. Medusa의 기본 칸(이름·가격·재고·사진·상태)을 다시 만들지 않는다. 화면이 모르는 부가 정보(`potata_size` 등)를 보내지 않는다. 연결 번호를 고치게 하지 않는다. 확인 규칙을 potata보다 느슨하게 두지 않는다.
  - **QA**:
    - `npm test` → exit 0. 보는 것: 바꾼 것이 없으면 보낼 것이 없음 / 브랜드만 바꾸면 key 하나 / `null`이던 할인율을 비워 두면 보내지 않고, 있던 값을 비우면 빈 글자 / 브랜드 `1017`이 글자로 감 / 모르는 key는 결과에 없음 / 사이즈 가이드의 key 순서만 다르면 바뀐 것이 아님 / 위 문제 목록마다 1개 이상 / 만든 사이즈 가이드가 사이즈 `S`·`M`에서 맞고 `L`이 더해지면 「보이지 않습니다」.
    - `npm run build:admin` → exit 0. 화면에서 시험용 상품 하나에 모든 칸을 넣고 저장 → 새로고침해도 같다. 관리 API로 읽어 넣기 전의 다른 부가 정보가 그대로다. 옵션 하나만 수동 품절로 하면 다른 옵션은 그대로다.
    - potata와 이어 `npm run sync:potata`(T015 뒤) → 그 상품이 건너뛴 목록에 없고 상세 화면에 한/영 설명·할인·태그·사이즈 가이드·품절이 보인다. 분류를 지우고 저장 → 화면에 「potata에 반영되지 않습니다」가 보이고 건너뛴 이유는 `invalid-category`다.
    - 옮겨 둔 상품 9개는 열어만 보고 저장하지 않는다. 끝난 뒤 `npm run import:dry -- --stock 7` → `diff=0`.
    - 전환 입력 문서 4절의 표에 「안 된다」가 남아 있지 않다(연결 번호는 T016이 채운다).
  - **망가뜨리기**: 바뀐 key가 아니라 전체를 보냄 · 비운 칸을 보내지 않음 · 옵션 가격 비교를 뺌 · 숫자 브랜드를 조용히 글자로 바꿈 → 각각 단위 시험이 실패한다.
  - **영향 범위**: 화면의 확인은 도움일 뿐이고 최종 확인은 potata의 읽기 모듈이 한다.

- [ ] T018 사진 올리기까지 이 PC에서 처음부터 끝까지 확인한다 — `../potata-commerce/src/scripts/trial-photo.ts` `../potata-commerce/package.json` `docs/research/medusa-local-trial.md` (depends on T014, T015, T016, T017) `category:ultrabrain`
  - **Goal**: 관리자 화면에서 만든 새 상품이 사진과 함께 이 PC의 potata 목록·상세·검색에 보이고, 고치기·숨기기도 반영된다.
  - **References**: `../potata-commerce/src/scripts/trial-admin.ts:33-37`과 `:246-269`(사진 올리기와 순서를 보는 방법) · `app/shop/page.tsx:9`(목록) · `app/product/[id]/page.tsx:6-17`(상세의 1시간 주기와 build 때의 상품 목록) · `app/search/page.tsx:11`(검색은 두 글자부터) · `lib/catalog-image-source.ts`(이 PC의 사진을 여는 조건) · `docs/research/medusa-local-trial.md:26`(표의 형식) · 이 계획의 「화면에 보이는 시간」.
  - **준비**: ① T006이 끝났고 연습용 상품을 지웠다. ② potata를 `potata_sync_test`로 build하고 켠다. `DATABASE_URL`·`DIRECT_URL`은 T014의 「준비」대로 둘 다 shell에 넣고 host와 DB 이름을 확인한다. `CATALOG_SOURCE=medusa`와 나머지 설정도 shell로 넘긴다(값은 `../potata-commerce`의 `.env.local`과 `.env`에서 읽고 출력하지 않는다). 사진 허용 목록이 build 때 정해지므로 **build와 실행에 같은 값**을 넘긴다. ③ Medusa는 `npm run start:admin`으로 켠다. ④ `npm run sync:potata -- --check` → 차이 0, 건너뜀 0에서 시작한다.
  - **Must DO**: `trial-photo.ts`가 화면과 같은 관리 API로 바꾸고, potata 화면 셋(목록·상세·검색)을 HTTP로 읽어 보일 때까지의 시간을 잰다. 화면마다 따로 판정하고 결과는 `results/photo.json`에 둔다. Q27의 새 상품 만들기는 실제 관리자 화면에서도 한 번 한다.

    | 번호 | 확인할 것 | 통과 기준 |
    |---|---|---|
    | Q27 | 새 상품(번호 없이, jpg·png·webp 사진, 필수 값, 재고)을 만들면 | 세 화면에 60초 안. 사진 세 장이 `/_next/image`로 200 |
    | Q28 | 한글·빈칸이 든 사진 이름, 대표 사진과 순서 바꾸기 | 모두 열리고 상세의 순서가 저장한 순서와 같음 |
    | Q29 | 이름·가격·재고·옵션 품절을 고치고, 숨기고, 다시 공개하면 | 세 화면에 60초 안. 숨기면 상세는 404 |
    | Q30 | 같은 알림을 두 번 보내고, 순서를 바꿔 보내면 | 사본이 Medusa의 최신 값과 같고 `--check` 차이 0 |
    | Q31 | potata를 끄고 상품을 고친 뒤, 재시도가 모두 끝나고 나서 켜면 | 다음 정기 갱신이 메움. 켠 때부터 16분 안 |
    | Q32 | Medusa를 끄면 | 목록·상세·검색 200, 사본 그대로. 같은 설정으로 `npm run build` → exit 0 |
  - **Q32의 상세 화면**: 이 PC의 build는 상세를 ƒ(접속할 때 만듦)로, CI는 ●(미리 만들고 주기적으로 다시 만듦)로 적는다. 이유는 미확인이다. 어느 표시로 시험했는지 결과에 함께 적고, 미리 만들지 않은 상품의 상세도 Medusa를 끈 채 하나 연다. ●에서의 동작은 이 PC의 기록으로 확인했다고 적지 않고 T033의 확인 항목으로 남긴다. Medusa를 끄면 이 PC의 사진은 열리지 않는다. 사진도 같은 서버에 있기 때문이며, 운영은 따로 둔 저장소라 다르다.
  - **Must NOT do**: 옮겨 둔 상품 9개를 고치지 않는다. 시간을 맞추려고 캐시를 손으로 비우거나 `sync:potata`를 부르지 않는다(Q30의 확인용 `--check`는 된다). 운영·개발 DB 주소를 쓰지 않는다. AI 피팅은 외부 서비스가 이 PC의 사진을 읽을 수 없으므로 여기서 하지 않는다(T033). 결과 문서에 주소·key·개인 경로를 적지 않는다.
  - **QA**: `npm run trial:photo` → Q27~Q30 판정과 exit 0. Q31·Q32는 서버를 껐다 켜며 차례로 하고 시각과 결과를 적는다. `grep -oE '^\| Q(2[2-9]|3[0-2]) ' docs/research/medusa-local-trial.md | sort -u | wc -l` → `11`(T015의 Q22~Q26 포함)이고 Q01~Q21의 판정은 그대로다. 정리: 시험 상품과 올린 사진을 지운다 → `npm run import:dry -- --stock 7`은 `diff=0`, 번호가 빈 상품 0개, `npm run sync:potata -- --check`는 차이 0. 직접 켠 서버를 모두 끄고 `npm run check:ports` → 세 port가 비어 있음.
  - **망가뜨리기**: T015의 subscriber를 끄고 Q27 → 60초 안에 보이지 않아 실패. 정기 갱신을 끄고 Q31 → 실패. 둘 다 확인 뒤 되돌린다.
  - **영향 범위**: 이 PC의 사진 주소가 든 상품을 운영으로 옮기면 사진이 깨진다. T028의 확인 항목이다.

**Checkpoint**: `../potata-commerce`의 `npm run typecheck`·`npm test`·`npm run build:admin`이 exit 0이고, Q22~Q32의 기록이 있으며, 이 PC에서 전체 흐름이 동작한다. potata의 코드는 이 Phase에서 바뀌지 않고, 운영에는 설정이 없어 이전과 같다.

## Phase 4: 운영 Medusa 서버를 갖춘다 (skeleton)

- [ ] T019 시작 조건: 운영의 회원·주문·결제 개수만 읽는다 — `docs/work-plans/medusa-catalog-transition.md` (depends on T018) `category:quick`
  - **Goal**: 세 개수와 조회한 때가 Implementation Log에 있다.
  - **DoD 방향**: 사용자의 직접 승인을 확인한 뒤 읽기 전용 transaction에서 개수만 센다. 신규 결제 표가 운영에 없으면 「표 없음」으로 적는다. **실제 주문이나 결제가 1건이라도 있으면 멈추고 사용자에게 묻는다.** 이름·연락처·주문 내용은 조회하지 않는다. 주소와 접속 정보를 기록하지 않는다.
  - **영향 범위**: 읽기뿐이다. 이 조회 전에는 T020부터의 task를 시작하지 않는다.

- [ ] T020 별도 폴더를 비공개 저장소로 올린다 — `../potata-commerce/.gitignore` `../potata-commerce/README.md` `../potata-commerce/.github/workflows/ci.yml` (depends on T019) `category:ultrabrain`
  - **Goal**: 비공개 저장소에 코드가 있고 형식·단위 시험이 자동으로 돈다.
  - **DoD 방향**: 올리기 전에 지난 commit 전체에서 비밀값·계정·개인 경로를 찾아 0건을 확인한다. 공개 범위가 비공개인 것을 올린 직후 확인한다. 자동 검사는 배포하지 않는다.
  - **영향 범위**: 저장소 이름과 주소를 공개 저장소의 문서에 적지 않는다.

- [ ] T021 운영에서 켜는 설정과 실행 묶음을 만든다 — `../potata-commerce/medusa-config.ts` `../potata-commerce/src/lib/local-only.ts` `../potata-commerce/src/lib/production-profile.ts` `../potata-commerce/src/lib/trial.ts` `../potata-commerce/test/production-profile.test.ts` `../potata-commerce/Dockerfile` `../potata-commerce/docker-compose.production.yml` `../potata-commerce/src/scripts/setup-production.ts` (depends on T020) `category:ultrabrain`
  - **Goal**: 같은 코드가 이 PC에서는 시험용으로, 서버에서는 운영용으로 켜지고, 빠진 값이 있으면 시작하지 않는다.
  - **DoD 방향**: 운영 설정은 명시한 값이 있을 때만 켜진다. 값이 없으면 지금처럼 이 PC의 주소만 받는다. 시험·정리 script는 운영에서 exit 1이다. 비밀값은 새로 만들고 시험용 값과 같으면 시작하지 않는다. 이 PC에서만 쓰는 cookie 값(`MEDUSA_LOCAL_HTTP_COOKIE`)이 운영 설정에 있으면 시작하지 않는다. DB와 Redis는 밖으로 port를 열지 않는다. 첫 설정(지역·통화·판매 채널·창고·읽기 key)은 두 번 실행해도 하나씩만 생긴다. HTTPS 앞단은 Caddy이고, 인증서 자료는 다시 켜도 남는 곳에 둔다. 서버를 다시 켜면 저절로 올라온다. 이 PC에서 운영 묶음을 한 번 켜 본다. `POTATA_SYNC_URL`은 운영 설정에서만 `https` 주소를 받는다(이 PC에서는 `http://127.0.0.1`만).
  - **영향 범위**: 이 PC의 주소만 받던 장치를 넓히는 일이라, 시험 script가 운영 자료를 지우지 않는 것을 시험으로 고정한다.

- [ ] T022 지역과 금액을 정하고 가입 승인을 받는다 — `docs/work-plans/medusa-catalog-transition.md` (depends on T019) `category:writing`
  - **Goal**: 고른 지역, 달마다 나가는 모든 금액과 확인한 날짜가 「비용과 업체」에 있고, 사용자가 그 금액을 보고 승인했다.
  - **DoD 방향**: potata가 도는 지역과 DB 지역을 확인하고 세 후보와의 지연을 잰다. 서버·백업·Spaces의 요금과 세금, 사용자가 고른 도메인의 1년 요금을 공식 화면에서 다시 본다. 고른 지역에서 Spaces도 쓸 수 있는지 본다. 도메인은 고객 메일에도 쓸 이름으로 정한다. 달마다의 합계가 $36.2(세금 제외)를 넘으면 넘는 이유를 먼저 보인다. **가입·결제·비밀번호는 사용자가 직접 한다.**
  - **영향 범위**: 여기서부터 매달 비용이 나간다. 그만두면 서버와 백업을 지워야 요금이 멈춘다.

- [ ] T023 서버를 켜고 HTTPS 주소와 관리자 로그인을 연다 — `../potata-commerce/docs/server-runbook.md` `../potata-commerce/deploy/setup.sh` `../potata-commerce/deploy/Caddyfile` `../potata-commerce/medusa-config.ts` `../potata-commerce/src/api/middlewares.ts` (depends on T021, T022) `category:ultrabrain`
  - **Goal**: 운영 관리자 화면이 HTTPS로 열리고, 사용자가 직접 만든 계정과 2단계 확인으로 들어간다.
  - **DoD 방향**: 밖에서 열린 port는 HTTPS와 관리 접속뿐이다(DB·Redis는 닿지 않음을 밖에서 확인). 관리 접속은 key로만 한다. HTTP는 HTTPS로 보내거나 닫는다. 인증서의 발급과 갱신은 Caddy가 한다. 상품 읽기 말고 고객용 가입·로그인·장바구니·주문 주소는 Caddy에서 막는다. 관리자 로그인은 두 가지로 지킨다: ① 2단계 확인(인증 앱과 복구 번호, `AUTH_MFA_ENCRYPTION_KEY` 필요)을 켜고, 확인 없이는 들어가지 못하는 것을 본다 ② 로그인 주소에 횟수 제한 middleware를 두고 한도를 넘으면 429인 것을 본다. 제한은 Caddy가 전한 실제 접속 주소를 기준으로 하며, 보낸 쪽이 적은 주소 값을 그대로 믿지 않는다. **비밀번호와 인증 앱 등록은 사용자가 직접 하고** 비밀번호와 복구 번호는 어디에도 적지 않는다. 암호화 key를 잃으면 2단계 확인이 풀리지 않으므로 서버 밖에도 보관한다. 관리자를 켠 상태의 메모리를 재고, 서버 재시작 뒤 저절로 올라오는지 본다. 새 판본을 올리는 절차와 이전 판본으로 돌리는 절차를 적는다.
  - **영향 범위**: 새 공개 서버다. 위험 등급 2의 추가 검토 대상이다.

- [ ] T024 운영 상품 사진을 전용 저장소에 올리게 한다 — `../potata-commerce/medusa-config.ts` `../potata-commerce/src/lib/production-profile.ts` `../potata-commerce/docs/server-runbook.md` (depends on T023) `category:ultrabrain`
  - **Goal**: 운영 관리자에서 올린 사진이 상품 사진만 담는 DigitalOcean Spaces에 있고, `CATALOG_IMAGE_BASE_URL`에 넣을 공개 주소로 열린다.
  - **DoD 방향**: 이미 설치된 `@medusajs/file-s3`를 쓴다. 업로드에 ACL이 필요한지와 공개 주소의 모양을 여기서 확인한다. key는 이 저장 공간 하나에만 닿게 만들고 Medusa 서버에만 두며, 다른 저장 공간이 거절되는 것을 본다. 사진은 누구나 읽지만 목록은 볼 수 없게 한다. jpg·png·webp와 5MB 제한을 지킨다. Medusa에서 사진을 지웠을 때 파일이 어떻게 되는지 적는다. potata 설정에 주소를 넣는 일은 T029에서 한다.
  - **영향 범위**: 이미 있는 상품 사진의 Supabase 주소는 옮기지 않고 그대로 쓴다. 회원 사진의 저장소와 key는 건드리지 않는다. 새 사진도 저장 용량 감시(T026)에 넣는다.

- [ ] T025 매일 백업하고 복구를 한 번 해 본다 — `../potata-commerce/deploy/backup.sh` `../potata-commerce/docs/server-runbook.md` (depends on T023) `category:ultrabrain`
  - **Goal**: Medusa DB가 매일 암호화돼 서버 밖에 쌓이고, 그 파일로 되살린 DB의 상품 수가 같다.
  - **DoD 방향**: 복구는 운영 DB가 아니라 격리된 새 DB에 한다. 되살린 뒤 상품·옵션·재고의 수를 견준다. 복구에 필요한 key를 서버에만 두지 않는다. 보관 기간과 쓰는 용량을 적는다. 두 겹으로 한다: ① DigitalOcean의 서버 전체 백업(매일, 7개 보관) ② 매일 `pg_dump`를 상품 사진과 다른 비공개 Spaces에 둠. 백업용 key는 사진용 key와 따로 만든다.
  - **한계**: 백업용 key에는 읽기·쓰기·삭제 권한이 함께 묶인다. 그래서 서버에 문제가 생기면 ②의 백업까지 지워질 수 있고, 이것은 ①로 보완한다.
  - **영향 범위**: 복구 1회가 끝나기 전에는 T028을 시작하지 않는다.

- [ ] T026 멈추면 알림이 오게 한다 — `docs/work-plans/operations-runbook.md` `../potata-commerce/docs/server-runbook.md` (depends on T023, T025) `category:ultrabrain`
  - **Goal**: 서버가 멈추거나, 디스크가 80%를 넘거나, 백업이나 정기 갱신이 끊기면 사용자에게 알림이 온다.
  - **DoD 방향**: 이미 정한 서비스(UptimeRobot, Healthchecks.io)의 무료 범위를 먼저 쓴다. 정기 갱신은 성공한 때만 신호를 보내고, 30분 넘게 신호가 없으면 알린다. 멈춤 장치에 걸린 때도 이 길로 드러난다. 알림마다 일부러 한 번씩 울려 도착을 확인한다. 가입은 사용자가 직접 한다.
  - **영향 범위**: 알림 주소와 key를 공개 저장소에 적지 않는다.

**Checkpoint**: 운영 Medusa가 상품 없이 켜져 있고 백업·복구·감시가 확인됐다. potata는 아직 읽지 않으므로 고객 화면과 옛 관리자는 이전과 같다.

## Phase 5: 운영 상품을 옮기고 켠 뒤 옛 관리자를 없앤다 (skeleton — 순서를 바꾸지 않는다)

- [ ] T027 운영 값을 그대로 옮기고 전부 견주는 도구를 만든다 — `../potata-commerce/scripts/extract-products.mjs` `../potata-commerce/src/lib/product-mapping.ts` `../potata-commerce/src/lib/catalog-store.ts` `../potata-commerce/src/scripts/import-products.ts` `../potata-commerce/test/product-mapping.test.ts` (depends on T017, T021) `category:ultrabrain`
  - **Goal**: potata DB에서 뽑은 상품을 옵션별 재고까지 그대로 넣고, Success Criteria의 대조 범위 전부를 견준다.
  - **DoD 방향**: 뽑기는 읽기 전용 transaction에서 `Product`와 `ProductVariant`의 필요한 칸만 읽는다. 재고를 숫자 하나가 아니라 옵션마다 넣는다. 숨긴 상품은 숨긴 채로 옮긴다. 지금의 옵션은 상품 번호·사이즈·색상으로 잇는다. 넣을 수 없는 상품은 이유와 함께 멈춘다. 두 번 실행하면 두 번째는 만들기 0건이다. 이 PC의 `potata_sync_test`에 숨긴 상품·수동 품절·사이즈 가이드·관리자에서 만든 옵션을 넣어 연습한다.
  - **영향 범위**: 뽑은 파일은 git에 올리지 않고 끝나면 지운다.

- [ ] T028 운영 상품을 읽어 운영 Medusa에 옮기고 대조한다 — `docs/work-plans/medusa-catalog-transition.md` (depends on T024, T026, T027) `category:ultrabrain`
  - **Goal**: 운영 potata와 운영 Medusa의 대조 범위가 전부 같다.
  - **DoD 방향**: 사용자의 직접 승인 뒤 운영 DB를 읽기 전용으로 읽는다. 옮기기 직전에 연결된 곳을 확인한다. 먼저 넣지 않고 차이만 보는 실행을 하고, 넣은 뒤 다시 견줘 차이 0건을 본다. 이 PC의 사진 주소가 0건인지 본다. 이때부터 켤 때까지 옛 관리자에서 상품을 고치지 않도록 사용자에게 알린다. 고쳤으면 다시 뽑는다.
  - **영향 범위**: potata에는 쓰지 않는다. 멈추면 Medusa의 상품만 남고 고객 화면은 그대로다.

- [ ] T029 운영에서 켜고 고객 화면을 확인한다 — `docs/work-plans/medusa-catalog-transition.md` `docs/work-plans/operations-runbook.md` (depends on T028) `category:ultrabrain`
  - **Goal**: 고객 화면이 Medusa 상품의 사본으로 돌고, 관리자에서 고친 값이 반영된다.
  - **DoD 방향**: 순서는 ① 운영 DB의 상품 자료 백업과 격리 복구 확인(ADR-009) ② 사용자의 직접 승인 ③ Medusa의 알림을 끈 채 potata에 설정 여섯 개를 넣고 다시 배포 ④ `npm run sync:potata -- --check`로 차이 0건 확인. 0건이 아니면 켜지 않고 이유를 본다 ⑤ 알림과 정기 갱신을 켬 ⑥ 상품 하나의 설명을 고쳐 목록·상세·검색과 smoke 7/7을 확인하고 되돌림. 찜·리뷰·문의의 개수가 전과 같다.
  - **영향 범위**: 여기서부터 상품은 Medusa에서만 고친다. 달라진 것이 있으면 「되돌리는 방법」의 기준을 따른다.

- [ ] T030 옛 상품·재고 관리자 화면·주소·코드를 없앤다 — `app/admin/products/` `app/admin/inventory/` `app/admin/operations/` `app/admin/page.tsx` `app/admin/page.test.ts` `app/admin/benefits/page.tsx` `app/api/admin/products/` `app/api/admin/catalog/` `app/api/admin/inventory-adjustments/` `components/admin/` `lib/products.ts` `lib/products.test.ts` `lib/product-variants.ts` `lib/supabase-storage.ts` `types/index.ts` `types/operations-assistant.ts` (depends on T029) `category:ultrabrain`
  - **Goal**: 「없앨 것과 남길 것」 표대로 78개 파일이 없어지고, 남은 관리자 화면이 그대로 동작한다.
  - **DoD 방향**: 지우기 직전에 표의 파일마다 쓰는 곳을 저장소 전체에서 역방향으로 다시 찾는다(계획 검토에서 전체 확인은 못 했다). `components/admin/AdminShell.tsx:12`의 안내 문구(「상품과 재고, 고객 응대를 한 곳에서 관리합니다」)를 남은 기능에 맞게 고친다. T006의 입력 항목 표가 모두 Medusa에 자리가 있는지 다시 본다. `/admin`은 `/admin/questions`로 보내고, 로그인하지 않은 요청은 지금처럼 로그인으로 간다(`scripts/smoke.ts:67`). 메뉴에서 결제 검토를 빼되 코드는 남긴다. 지운 이름이 저장소에 남지 않았는지 `git grep`으로 본다. 다른 화면의 시험을 지우거나 약하게 하지 않는다. DB 표와 `prisma/schema.prisma`를 바꾸지 않는다. 병합은 T029의 확인 기록을 보인 뒤 사용자 승인으로 한다.
  - **영향 범위**: 병합하면 potata에서 상품을 고칠 곳이 없어진다. 되돌리려면 이 PR을 되돌린다. PR 3.

**Checkpoint**: 운영 상품은 Medusa에서만 고치고, 고객 화면은 이전과 같은 상품·가격·재고를 보인다. potata 관리자는 문의와 쿠폰·포인트만 있다.

## Phase 6: 문서를 맞추고 전체를 확인한다 (skeleton)

- [ ] T031 [P] 프로젝트 문서를 지금의 상태로 고친다 — `docs/work-plans/roadmap.md` `docs/work-plans/medusa-transition-inputs.md` `docs/work-plans/sales-launch-checklist.md` `docs/work-plans/operations-runbook.md` `CLAUDE.md` (depends on T030) `category:writing`
  - **Goal**: 로드맵 백로그 10번이 「Medusa 관리자에서 입력」이 되고, 운영 절차서의 옛 화면 주소가 새 절차로 바뀌며, `CLAUDE.md`에 Medusa 별도 저장소와 금지할 일이 적힌다.
  - **DoD 방향**: 운영 절차서의 `/admin/operations`·`/admin/products`·`/admin/inventory` 안내가 0건이다. 더할 경계: 운영 Medusa DB에 직접 쓰거나 비우는 명령 금지, 승인 없이 `CATALOG_SOURCE` 변경 금지, 주문 요청을 여는 일은 다음 단계의 승인 뒤. 서버 업데이트와 백업 확인을 분기 점검에 넣는다. 판매 시작 항목은 끝난 것만 표시한다.
  - **영향 범위**: 문서뿐이다. 서버 주소·저장소 이름·계정은 적지 않는다.

- [ ] T032 [P] 상품 등록 스킬의 절차를 바꾼다 — `.claude/skills/product-detail/SKILL.md` (depends on T030) `category:writing`
  - **Goal**: seed를 고쳐 상품을 넣는 절차를 멈추고 Medusa 관리자에서 넣도록 안내한다.
  - **DoD 방향**: 받은 상품 정보를 입력 칸에 맞춰 정리하는 부분은 살린다. seed 실행 명령이 절차에 남지 않는다.
  - **영향 범위**: 스킬을 쓰는 다른 세션이 옛 값으로 덮는 일을 막는다.

- [ ] T033 운영에서 처음부터 끝까지 확인한다 — `docs/work-plans/medusa-catalog-transition.md` (depends on T030, T031, T032) `category:ultrabrain`
  - **Goal**: Success Criteria 여덟 개를 하나씩 확인한 기록이 있다.
  - **DoD 방향**: ① 운영 관리자에서 확인용 상품을 만들고 사진을 올려 목록·상세·검색에서 각각 보고 걸린 시간을 적는다 ② 고치고, 재고를 바꾸고, 숨긴다 ③ AI 피팅이 새 사진 주소로 되는지 한 번 본다 ④ 정기 갱신이 하루 동안 성공한 기록을 본다 ⑤ 백업이 새로 쌓인 것을 본다. Medusa를 끄는 확인과 멈춤 장치는 이 PC의 기록(T014·T018)으로 대신하고 운영에서 일부러 하지 않는다. 끝나면 확인용 상품은 숨긴 채 둔다. 상품 상세가 미리 만들어지는 화면(build의 ●)인 상태에서 고친 값이 보이는지, Medusa가 꺼져도 열리는지 본다(이 PC의 build는 ƒ라 확인하지 못했다).
  - **영향 범위**: 확인용 상품이 잠깐 고객에게 보인다. 이름을 「확인용」으로 하고 재고는 0으로 둔다.

**Checkpoint**: 여덟 개가 모두 확인됐고 운영은 하루 동안 알림 없이 돌았다. PR 4.

---

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 관리자 화면을 켜는 시작점 |
| T002 | T001 | 켜진 관리자 화면과 사진 저장소로 시험한다 |
| T003 | T002 | 시험 결과를 적는다 |
| T004 | T002 | 관찰한 모양으로 읽기 규칙을 정한다 |
| T005 | T004 | 넓힌 결과를 seed와 견준다 |
| T006 | T002, T003 | 동작을 확인한 화면을 보이고, 같은 문서를 이어서 고친다 |
| T007 | None | 계획 승인 뒤의 문서 개정 |
| T008 | T004 | 읽기 모듈의 설정 모양을 따른다 |
| T009 | T004 | 읽기 모듈의 결과를 입력으로 쓴다 |
| T010 | T008, T009 | 설정과 차이 계산을 쓴다 |
| T011 | T010 | 갱신 결과의 상품 목록을 받는다 |
| T012 | T010, T011 | 갱신과 캐시 비우기를 부른다 |
| T013 | None | 환경값 하나만 본다 |
| T014 | T012 | 주소까지 이어진 전체를 시험한다 |
| T015 | T012 | 받는 주소가 있어야 한다 |
| T016 | T002 | 관리자 화면에서 만든 상품의 모양을 안다 |
| T017 | T002, T006 | 부가 정보의 저장 방식과 사용자의 의견을 안다 |
| T018 | T014, T015, T016, T017 | 전체를 이 PC에서 잇는다 |
| T019 | T018 | 이 PC에서 끝난 뒤 운영을 시작한다 |
| T020 | T019 | 시작 조건을 통과한 뒤 저장소를 만든다 |
| T021 | T020 | 저장소에서 운영 묶음을 만든다 |
| T022 | T019 | 시작 조건을 통과한 뒤 비용을 쓴다 |
| T023 | T021, T022 | 실행 묶음과 가입한 서버가 필요하다 |
| T024 | T023 | 켜진 서버에 사진 저장소를 잇는다 |
| T025 | T023 | 켜진 DB를 백업한다 |
| T026 | T023, T025 | 서버와 백업을 감시한다 |
| T027 | T017, T021 | 부가 정보의 모양과 운영 설정을 쓴다 |
| T028 | T024, T026, T027 | 사진·백업·감시와 옮기는 도구가 모두 필요하다 |
| T029 | T028 | 차이 0건이어야 켠다 |
| T030 | T029 | 켜고 확인한 뒤에만 없앤다 |
| T031 | T030 | 확정된 상태를 적는다 |
| T032 | T030 | 옛 등록 방법이 없어진 뒤 바꾼다 |
| T033 | T030, T031, T032 | 전체를 이어서 본다 |

---

## Parallel Execution Graph

```
Phase 1:
├── T001 (deps: 없음)
├── T002 (deps: T001)
├── T003 (deps: T002)
├── T004 (deps: T002)
├── T005 (deps: T004)
├── T006 (deps: T002, T003 — 사용자를 기다리는 동안 T004·T005·Phase 2 계속)
└── T007 [P] (deps: 없음)

Phase 2 (T004 완료 후):
├── T008 [P] (deps: T004)
├── T009 [P] (deps: T004)
├── T010 (deps: T008, T009)
├── T011 (deps: T010)
├── T012 (deps: T010, T011)
├── T013 [P] (deps: 없음)
└── T014 (deps: T012)

Phase 3 (Phase 2 완료 후):
├── T015 (deps: T012)
├── T016 [P] (deps: T002)
├── T017 [P] (deps: T002, T006)
└── T018 (deps: T014, T015, T016, T017)

Phase 4 (Phase 3 완료 후):
├── T019 (deps: T018)
├── T020 (deps: T019)
├── T021 (deps: T020)
├── T022 (deps: T019)
├── T023 (deps: T021, T022)
├── T024 (deps: T023)
├── T025 (deps: T023)
└── T026 (deps: T023, T025)

Phase 5 (Phase 4 완료 후, 순서 고정):
├── T027 (deps: T017, T021)
├── T028 (deps: T024, T026, T027)
├── T029 (deps: T028)
└── T030 (deps: T029)

Phase 6 (Phase 5 완료 후):
├── T031 [P] (deps: T030)
├── T032 [P] (deps: T030)
└── T033 (deps: T030, T031, T032)

Critical Path: T001 → T002 → T004 → T008 → T010 → T011 → T012 → T015 → T018 → T019 → T020 → T021 → T023 → T025 → T026 → T028 → T029 → T030 → T031 → T033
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
| T006 | writing | 사용자 의견 정리 | - |
| T007 | writing | 결정 문서 개정 | - |
| T008 | ultrabrain | 운영에 새지 않아야 하는 설정 | - |
| T009 | ultrabrain | 차이와 멈춤 규칙 | - |
| T010 | ultrabrain | 잠금과 transaction | - |
| T011 | ultrabrain | 캐시 정합 | - |
| T012 | ultrabrain | 서버 사이의 확인 | - |
| T013 | quick | 작은 확인 하나 | - |
| T014 | ultrabrain | 동시 실행 시험 | - |
| T015 | ultrabrain | 알림과 재시도 | - |
| T016 | ultrabrain | 바꿀 수 없는 번호 | - |
| T017 | visual-engineering | Medusa 관리자 입력 칸 | frontend-ui-ux |
| T018 | ultrabrain | 두 서버를 잇는 확인 | - |
| T019 | quick | 개수 조회 | - |
| T020 | ultrabrain | 비밀값 확인과 저장소 | - |
| T021 | ultrabrain | 시험과 운영의 분리 | - |
| T022 | writing | 금액과 지역의 정리 | - |
| T023 | ultrabrain | 공개 서버와 로그인 | - |
| T024 | ultrabrain | 저장소 권한 | - |
| T025 | ultrabrain | 백업과 복구 | - |
| T026 | ultrabrain | 감시 | - |
| T027 | ultrabrain | 자료 옮기기 규칙 | - |
| T028 | ultrabrain | 운영 자료 대조 | - |
| T029 | ultrabrain | 운영 전환 | - |
| T030 | ultrabrain | 많은 파일의 삭제와 남길 것 구분 | - |
| T031 | writing | 문서 | - |
| T032 | writing | 스킬 문서 | - |
| T033 | ultrabrain | 전체 확인 | - |

---

## Final Verification

- [ ] F1. potata에서 `npx tsc --noEmit` · `npm run lint` · `npm run test` · `npm run build`를 새 설정 없이 실행한다 → 모두 exit 0, lint 오류 0
- [ ] F2. 별도 폴더에서 `npm run typecheck`와 `npm test`를 실행한다 → 모두 exit 0
- [ ] F3. T005와 T014의 실제 연결 시험 기록을 확인한다 → 대조 범위 전부 일치, 두 번째 쓰기 0건, 동시 갱신 뒤 최신 값, 중간 실패 뒤 변화 0, 멈춤 장치 2개와 `allow-empty` 통과
- [ ] F4. T028·T029의 기록을 확인한다 → 운영 두 쪽의 차이 0건, 찜·리뷰·문의 개수와 상품 주소가 전과 같음
- [ ] F5. T033의 기록에서 새로 만들기(사진 포함)·고치기·숨기기가 운영의 목록·상세·검색에 각각 보인 것과 걸린 시간을 확인한다 → 알림의 갱신이 끝난 뒤 60초 안. 정기 갱신은 T018의 기록에서 16분 안
- [ ] F6. Medusa를 끈 상태의 기록(T018)을 확인한다 → 목록·상세·검색 200, `npm run build` exit 0
- [ ] F7. 새 설정 없이 켠 potata에 `POST /api/catalog/sync`를 보낸다 → 503, 시험에서 DB·캐시 호출 0회. 운영에 비밀값 없이 보내면 401
- [ ] F8. 운영 서버를 밖에서 확인한다 → 관리자 화면은 HTTPS로 200, DB·Redis port는 연결 실패, 고객용 가입·로그인·장바구니·주문 요청은 거절, 관리자는 2단계 확인 없이 들어가지 못하고 되풀이한 로그인 실패는 429. 최근 백업이 24시간 안이고 복구 기록 1회, 알림마다 도착 기록이 있다
- [ ] F9. 관리자로 로그인해 확인한다 → 메뉴는 고객 문의와 쿠폰·포인트 두 개, `/admin`은 문의 화면, `/admin/products`·`/admin/inventory`·`/admin/operations`와 `GET /api/admin/catalog`는 404
- [ ] F10. `git diff --name-only`로 네 PR의 변경 파일을 모은다 → `prisma/schema.prisma`·`prisma/migrations/`·`package.json`·`package-lock.json`·`auth.ts`가 없고, `.env.example` 말고 `.env*`가 없다
- [ ] F11. 바뀐 공개 문서의 낱말 검사: `grep -nEi '공(격)|탈(취)|우(회)|취(약)|도(배)|독(점)|hi(jack)|by(pass)|stat(e)/' docs/work-plans/medusa-catalog-transition.md docs/work-plans/medusa-transition-inputs.md docs/research/medusa-local-trial.md` → 출력 없음. 다른 프로젝트의 이름·비용, 비밀값, 서버 주소·저장소 이름 같은 운영 식별자가 없는 것을 눈으로도 확인한다
- [ ] F12. 의도 검증(validator)이 계획·코드·시험 기록·문서를 견준다 → `INTENT_PASS`. 갱신 주소, 운영 서버, 자료 옮기기는 위험 2등급의 추가 검토를 최대 2회 받는다
- [ ] F13. 별도 폴더에서 `npm run check:ports`를 실행한다 → 이 PC에서 직접 켠 서버·DB가 꺼져 세 port가 비어 있음
- [ ] F14. (PR 뒤) 네 PR의 CI가 모두 통과하고 실제 연결 시험은 건너뛴 것으로 나온다

---

## Decisions

- 2026-12-27 사용자: Medusa를 정식으로 쓰고 다음 단계 계획을 세운다. 한 상품 한 가격. 새 상품 사진을 Medusa 관리자에서 올리는 기능을 이번 단계에 넣는다.
- 2026-12-28(승인 대기): 상품·재고 관리를 운영에서 먼저 Medusa로 옮기고 옛 화면을 없앤다. 서비스 전이라 거래가 없다는 전제이며, T019의 개수로 확인한다.
- 2026-12-28: 쓰기 막기·차이 표시 화면·비율 기준을 뺐다. 옛 화면을 없애면 두 곳에서 고칠 일이 없다.
- 2026-12-28: **재고 조정 사유와 이력은 지금은 없이 간다.** Medusa 기본 화면에 없고, audit 모듈은 별도 사용권이다(`@medusajs/audit`의 package.json에 license가 `SEE LICENSE`). 기존 `InventoryAdjustment` 표와 기록은 남긴다. 판매를 시작해 사유가 필요해지면 다시 정한다.
- 2026-12-28: 사이즈 가이드는 Medusa의 부가 정보에 둔다. 옛 등록 화면이 유일한 입력 자리였고, 별도 화면을 남기면 상품 정보를 두 곳에서 고치게 된다.
- 2026-12-28(승인 대기): 새 상품 사진은 DigitalOcean Spaces에 둔다. Supabase의 S3 key는 회원 사진까지 모두 닿기 때문이다. ADR-007은 게시물 사진의 결정이라 바꾸지 않는다.
- 2026-12-28: 목록 캐시의 시간 제한은 30분이다. 목록 화면들이 이미 30분마다 다시 만들어지므로 그 횟수가 늘지 않는다.
- 2026-12-28: 상품 9의 사진은 상대 주소를 예외로 허용한다. Medusa 관리자에서는 그 사진이 보이지 않을 수 있으므로 T028 뒤 관리자에서 다시 올릴지 정한다.
- 2026-12-28: 사본 갱신에 다시 쓸 기존 코드는 없어(검색 0건) 새 모듈을 만든다. 비밀값 확인·서버 로그·commerce 설정 확인은 기존 방식을 다시 쓴다.
- 2026-12-28: 운영에 아직 넣지 않은 주문·결제 DB 변경 3개는 이 계획에서도 보류한다. DB 구조를 바꾸지 않기 때문이다.
- 2026-12-28: **고치지 않는 파일과 이유.** 영향 건수에 든 파일 가운데 T030에서 없애거나 다른 task에 나온 것 말고는 바꾸지 않는다.
  - 상품을 읽기만 하는 파일은 사본을 그대로 읽는다: 찜(`app/api/wishlist/route.ts`) · 최근 본 상품(`app/api/recents/route.ts`) · 문의(`app/api/products/[id]/questions/route.ts`) · 리뷰(`app/api/products/[id]/reviews/route.ts`) · 게시물 상품 태그(`app/api/ootd/route.ts`) · AI 피팅(`app/api/try-on/route.ts`) · 쿠폰 브랜드 목록(`lib/benefits/admin-service.ts`) · `prisma/check-product.ts` · 목록·상세·검색 등 고객 화면.
  - 장바구니(`app/api/cart/route.ts`)도 사본을 읽는다. Medusa에서 다시 확인하는 일은 ADR-010의 3단계다. 재고가 잘못 0으로 복사되면 장바구니의 줄이 지워질 수 있어 멈춤 장치를 둔다.
  - 평점(`lib/reviews.ts`)과 조회수(`app/api/products/[id]/view/route.ts`)는 potata가 기준인 칸만 쓰고, 갱신은 그 칸을 덮지 않는다.
  - 주문(`lib/order-service.ts`)의 재고 차감은 3단계에서 바꾼다. 그때까지 주문은 닫혀 있고, 열려 있으면 갱신이 거절된다.
- 2026-12-28: 옵션마다 다른 가격으로 넓힐 때 바뀌는 것 — `ProductVariant`의 가격 칸(DB 구조 변경), 상품·장바구니·주문 화면의 가격 계산, 사본 갱신.
- 2026-12-28: ADR-010의 3단계 계획을 세울 때 주문 완료의 잠금 문제(medusajs/medusa#17200)가 풀렸는지 다시 확인한다.
- **가정**(다르면 승인 때 알려 주세요):
  - 수동 품절은 옵션의 부가 정보로 표시한다. T002에서 확정하며, 예약 방식이 되면 관리자 권한 key나 전용 주소가 더 필요하다.
  - 정보가 빠진 상품은 옛 값과 노출 상태를 유지하고, 사본에 없던 상품이면 만들지 않는다.
  - 할인 전 가격·할인율·한/영 설명·브랜드·분류·태그·사이즈 가이드는 Medusa의 부가 정보에 둔다.
  - 정기 갱신은 15분마다 Medusa가 potata를 부른다.
  - 결제 검토 화면은 메뉴에서만 빼므로 관리자가 주소를 직접 넣으면 열린다. 운영에서는 필요한 표가 없어 지금처럼 쓸 수 없다.
  - 도메인은 아직 없다고 보고 T022에서 이름과 비용을 함께 정한다. 고객 메일에도 같은 도메인을 쓴다.

## Implementation Log

- **Phase 2 (T008~T014, 2026-12-28)**: 이 PC의 시험 DB와 Medusa로 갱신 시험 11개 통과, 환경값이 없으면 11개 건너뜀(exit 0), DB 이름이 다르거나 값이 빠지면 첫 질의 전에 실패. 망가뜨리기 36개가 모두 시험에 잡혔다. 켠 서버에서 상품 가격을 어긋나게 한 뒤 한 번 부르니 약 0.4초에 돌아왔고 두 번째는 차이 0이었다. 설정이 없으면 503, 비밀값이 없으면 401.
- **T006 (2026-12-28)**: 사용자가 눌러 보기를 지휘 창에 맡겨 대신 했다. 결과는 전환 입력 문서 4절.
