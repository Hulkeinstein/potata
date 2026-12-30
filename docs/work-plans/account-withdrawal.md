---
title: "회원 탈퇴와 계정 삭제 처리"
created: 2026-12-30
updated: 2026-12-30
status: approved
branch: feat/account-withdrawal
risk: 2
goal_source: "사용자 결정 — docs/work-plans/roadmap.md 「이어지는 일」의 「회원 탈퇴와 계정 삭제 처리」, docs/work-plans/sales-launch-checklist.md 1번 「고객 화면」(2026-12-23 승인)"
---

# Work Plan: 회원 탈퇴와 계정 삭제 처리

---

# 섹션 1 — 뭘, 왜 (What & Why)

## Overview
- **Objective**: 회원이 설정에서 본인 확인과 최종 확인을 마치면 개인정보와 게시물을 즉시 지우고 주문·결제·동의·혜택 기록만 분리해 보관한다.
- **Scope**:
  - **IN**: 한·영 시안과 설정 화면, 탈퇴 요청, 주문 정리, 동시 저장 차단, 세션 종료, 사진·브라우저 정리, 복원 절차와 로컬 검증.
  - **OUT**: 회원 행 삭제, 전용 표, 예약·만료 자동 삭제, 새 스위치·의존성, Medusa 고객 익명화·연동, 비밀번호 재설정, 설문·메일·관리자 화면, 약관 초안 본문 수정. 운영 반영·운영 DB 접근·실제 회원 조회와 삭제는 제외한다.

## 사용자가 할 일

| # | 무엇을 | 언제(어느 task 뒤 · 어떤 조건) | 금액 | 통과해야 할 조건 | 되돌리는 방법 | 승인 때의 답 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 글과 딸린 댓글·답변 삭제, 주문별 처리, 유예 없는 즉시 탈퇴 확인 | 최종 확인 자료를 본 뒤 운영 반영 전 | 없음 | 타인의 댓글도 사라짐을 포함해 세 기본값을 각각 확인 | 반영 전 결정과 계획 수정 | |
| 2 | 한·영 화면 시안 승인 | T001 뒤, Phase 3 전 | 없음 | 375px에서 안내·재확인·취소·거절·완료 상태 확인 | 시안 수정 후 다시 확인 | |
| 3 | 운영에 배포되는 main 병합 | 모든 검증과 1·2번 뒤 | 없음 | 최종 검증 통과, 운영 여유와 복원 자료 확보, 큰 결함 0건 | 직전 배포로 복귀. 이미 탈퇴한 회원 자료는 돌아오지 않음 | |

## 위험 등급 근거
2등급 — 회원 개인정보와 게시물, 해당 글에 달린 다른 사람의 댓글을 영구 삭제한다.

## 사전 조사

| 조사 | 한 일(누가 · 무엇으로) | 결과 | 계획에 반영한 곳 |
|---|---|---|---|
| 겹침 — 진행 중 계획 | 주 모델 · `docs/work-plans` 낱말 `탈퇴` 검색 | 같은 기능의 계획 0건. Medusa 연결 계획은 고객 익명화를 뒤 단계로 둠 — Scope OUT | Overview |
| 겹침 — 열린 PR·branch | 주 모델 · `gh pr list --state open` 6건 · 병합 안 된 branch 이름 33개 · 작업 폴더 4개 | PR 104가 계정 보안 파일 5개를 고침 — 순서: 어느 쪽이 먼저든 새 파일에 두고 겹치는 변경은 최소로 | Prerequisites · T003 · T013 |
| 겹침 — 기존 코드 | 주 모델 · 검색어 `deleteAccount` `withdraw` `anonymi` | 탈퇴 코드 0건. 재사용: lib/account-security.ts의 본인 확인, lib/order-service.ts의 releaseInTransaction, lib/reviews.ts, lib/supabase-storage.ts | T003 · T004 · T007 · T010 |
| 맥락·위치 | 주 모델 직접 · metis · 회원과 연결된 표와 저장 route 전체 | 아래 「Research Findings」와 「Metis Review」 | Approach · T002 · T005 · T006 · T009 |
| 외부 | 생략 — 새 기술을 고르지 않고 저장소의 기존 방식을 쓴다 | 바뀐 것 없음 | 기술 선택 |

### 기술 선택
해당 없음 — 이미 쓰는 Prisma, NextAuth, Supabase Storage만 쓴다

## Context

### Project Context (from docs/)
- **Product Goal**: 공개 가입 전에 고객이 직접 계정을 정리할 수 있게 한다(`docs/work-plans/sales-launch-checklist.md:48-52`).
- **ADR Constraints Applied**: `docs/work-plans/operations-runbook.md:134-150`의 백업·분리 보관 기준을 적용한다. 기간 만료 처리는 전문가 검토 뒤 별도 결정한다.
- **Aligned with Existing Plans**: `docs/work-plans/roadmap.md:21`의 후속 작업이다. `docs/work-plans/medusa-integration.md:148-158`에 따라 재가입과 과거 거래를 분리한다.
- **Design Constraints**: 기존 설정의 계정 보안 흐름과 언어 선택을 따른다. 시안 승인 뒤 화면을 구현한다.

### Interview Summary
사용자 답변 없음. 아래 세 기본값은 미승인 상태다.

### Research Findings
- `prisma/schema.prisma:82-93,182-189,239-247,294-297`의 관계를 유지해야 동의·혜택과 주문을 보존할 수 있다. 회원 행은 남겨 비식별화한다.
- `lib/session-stamp.ts:8-12`와 `lib/auth-providers.ts:143`에 맞춰 두 로그인 방식 모두 매번 새 잠금 값을 쓴다. `lib/rate-limit.ts:57-67`의 HMAC 키는 삭제 대상에서 뺀다.
- `auth.ts:40-60`, `lib/auth-providers.ts:178-192`에 따라 Google 이동 전 로그인 상태와 복귀 후 회원을 각각 확인한다.

### Metis Review
- 인증과 저장 사이의 경합은 양쪽 회원을 포함한 잠금과 순서 고정 시험으로 다룬다. 가입 대기·쿠폰 대상·기기 저장소도 삭제 범위에 넣는다.
- 주문 표의 두 형태를 분리 검증한다. 사진은 DB 확정 후 다시 찾을 수 있게 한다.

## Decisions
**2026-12-30 · 지휘 창이 정한 기본값, 운영 반영 전 사용자 확인**

1. 탈퇴자의 글·댓글·리뷰·상품 문의를 지운다. 해당 글에 달린 다른 회원의 댓글과 문의에 달린 답변도 사라진다. 최종 확인 자료에 명시한다.
2. 결제 시작 전 PENDING 주문은 자동 취소하고 잡아 둔 재고를 반환한다. 결제 중이거나 확인이 필요하면 탈퇴를 막고 이유를 알린다. 결제가 끝난 주문은 배송 정보까지 보관한다.
3. 복구할 수 없음을 고지하고 한 번 더 확인받아 즉시 처리한다. 유예 기간은 없다.

- 가정: 모든 회원에 같은 비식별화 방식을 쓴다. `lib/admin.ts:37`의 관리자 이메일은 권한이 연결돼 있어 거절 이유를 표시한다. 재가입으로 혜택과 AI 피팅 한도가 다시 생길 수 있으며 제한을 추가하지 않는다.
- 가정: 1·3의 실제 삭제 범위와 즉시 처리 순서는 `lib/withdrawal-policy.ts` 한 곳에서만 정한다. 쓰지 않는 선택지·분기는 두지 않는다. 주문은 기존 서비스가 처리한다.
- 기존 계정 모듈은 공통 확인 함수만 공유한다. 별도 파일에 탈퇴 절차·저장 보호·사진 재시도·화면과 번역을 두어 기존 로그아웃과 구분하고 PR 104와의 겹침을 줄인다. 각 시험 파일은 같은 이름의 기능 또는 여러 경로의 공통 조건을 검증한다.

---

# 섹션 2 — 어떻게 (How)

## Approach

### 판정과 본인 확인
- 탈퇴 여부는 **해당 회원의 `UserConsent.source = ACCOUNT_WITHDRAWAL` 행 존재**로만 판정한다. 공통 함수가 잠금 조회에 이 조건을 넣고 사진 재처리에서도 같은 조건을 쓴다. 이메일 모양·비밀번호·인증 여부로 추정하지 않는다.
- `prisma/schema.prisma:51-93`에 `WITHDRAW`, 문자열 `source`, 기본 시각 `occurredAt`이 있다. 해당 회원이 마지막으로 동의한 TERMS 버전을 우선 쓰고 없으면 `app/api/users/me/onboarding/route.ts:43-52`와 같은 정의·복합 키로 현재 TERMS 버전을 upsert한다. 기존 동의가 0건이어도 철회 사건 한 건만 추가한다. 마케팅 수신 대상에서 제외하고 과거 동의 이력은 유지한다. 탈퇴 시각은 이 사건의 `occurredAt`이다.
- `readAccountRequest`의 JSON 형식·크기·로그인·로그인 식별자 검사와 요청 Origin의 동일 출처 검사를 적용한다. Origin 누락·불일치, 화면을 열 때의 이메일·회원 id와 세션 불일치, 최종 확인 누락은 거부한다. 신원과 인증 시각은 서버에서만 가져온다.
- 비밀번호 또는 서버가 확인한 0~600초 이내 Google 인증만 허용한다. 비밀번호 없는 회원도 예외가 없다. 기존 비밀번호 한도와 같은 5회/10분·20회/일을 적용하고 Google 확인도 제한한다. 비밀번호 비교·횟수 차감은 잠금 전에 한 번, 잠금 뒤 회원·이메일·비밀번호 값·Google 확인의 유효 시간(해당 시)·관리자 여부를 다시 확인한다.
- 오래된 탭에서는 Google 이동 직전 동일 출처 POST로 현재 회원을 대조한다. 불일치·401이면 이동하지 않는다. 복귀 시 원래 회원과 다르면 중단하고 확인 상태를 초기화한다. Google 복귀만으로 탈퇴를 실행하지 않는다.

### 늦은 저장과 잠금 순서
- 새 `lib/member-write.ts`에서 모든 대상 저장의 첫 DB 문장으로 본인을 `FOR NO KEY UPDATE`로 잠그고, 상대가 있으면 이어서 id순으로 묶어 `FOR KEY SHARE`로 잠근다(상대의 다른 저장은 막지 않고 탈퇴만 막는다). 그 뒤 **이어지는 다른 문장**으로 탈퇴 기록을 조회한다(한 문장에 넣으면 기다리는 동안 확정된 탈퇴가 보이지 않는다). 탈퇴도 같은 진입점을 쓰되 `FOR UPDATE`로 잠근다. 본인이 사라졌거나 탈퇴했다면 401, 대상이면 404다. 같은 서버 안에서는 한 회원의 저장이 DB 연결을 잡기 전에 차례를 기다려 연결을 하나만 쓰고, 10초를 넘기면 저장하지 않고 409로 답한다. 주문·결제 시작은 자기 묶음에서 잠그므로 이 차례를 거치지 않는다(지금은 닫혀 있고, 열기 전에 다시 본다). 그 뒤 같은 transaction(한꺼번에 확정하거나 취소하는 DB 처리)의 `tx`로만 저장한다.
- 대상 식별에 필요한 글·문의 작성자는 먼저 찾되 잠금 뒤 원본 존재와 소유자를 다시 대조한다. 팔로우·알림·댓글·좋아요는 본인, 상대 순으로 둘 다 잠근다. 회원 → 주문 → 결제 → 상품 옵션 → 상품 순으로 같은 종류는 id순으로 잠근다. 여러 주문의 옵션은 합쳐 먼저 정렬한다. 뒤에서 다른 회원 잠금을 추가하지 않는다.
- 보호 대상 저장과 탈퇴는 ReadCommitted로 실행하고 필요한 값은 모두 잠근 뒤에 읽는다. Serializable은 잠금을 기다리기 전의 상태를 읽어 방금 저장된 글을 지우지 못한다(2026-12-30 폐기용 DB에서 확인). 결제 시작처럼 이미 Serializable인 처리는 그대로 두고 첫 문장에 잠금만 더한다. 저장 충돌(P2034와, 원인이 40001·40P01인 P2010)은 전체를 최대 4회 시도하고 소진 시 409를 반환한다. 삭제된 대상·중복·조건부 쓰기 0건은 재판정해 401/404/409로 끝낸다. 그 밖의 DB 오류는 전부 취소하고 실패로 반환한다.
- 요청당 연결 하나만 쓴다. 중첩 transaction·바깥 Prisma 호출을 금지한다. 업로드·암호 계산·외부 호출은 잠금 밖이다. 업로드 뒤 저장을 거절하면 해당 요청의 새 파일만 보상 삭제한다. 보상 실패도 상수 tag로 알리고 탈퇴 사건 기반 재처리로 회수한다. 이전 파일은 확정 전 지우지 않는다.
- 정적 시험을 둔다. 보호 대상이 여러 경로에 흩어져 새 경로 하나가 빠져도 자료가 되살아날 수 있다. 파일명 목록에만 의존하지 않고 쓰기 호출과 보호된 `tx`의 연결을 검사한다.

### 주문과 삭제 경계
| 조건 | 한 transaction에서 할 일 |
|---|---|
| `commerceSchemaReady()` 꺼짐 | `legacyOrderSelect` 열만 읽는다. PAID·CANCELLED와 주문 없음은 허용한다. PENDING은 결제 시작 여부를 판별할 수 없어 확인 필요로 막는다. 예약·결제 표와 새 열에 접근하지 않는다. |
| 켜짐, 결제 진행·검토 | CREATED·PENDING·REQUIRES_REVIEW, 미해결 검토 사유·이벤트, 주문과 결제 상태 불일치는 전체 거절한다. 검토 표시는 `lib/payment-review-service.ts:10` 기준을 쓴다. |
| 켜짐, PENDING | 시도 없는 ACTIVE만 `releaseInTransaction`으로 취소·반환한다. 시도 없는 NONE은 재고 변경 없이 조건부 취소한다. 시도가 남은 미결 주문은 확인을 안내한다. |
| 결제·취소 완료 | 검토할 문제가 없으면 원본 주문·배송·결제·이벤트를 그대로 둔다. |

- 모든 주문의 차단 사유를 먼저 검사한다. 허용된 경우에만 취소, 삭제, 평점 재계산, 회원 변경, 탈퇴 기록을 함께 확정한다. 차단·오류는 전체 취소한다. 새 회원 id에 과거 주문을 조회하거나 연결하는 이메일 기반 경로를 두지 않는다. 인증 시도 횟수는 별도 보안 기록이다.
- 확정 후 상품 상세와 목록 캐시를 비우고 사진 정리를 시도한다. 사진 삭제 오류는 탈퇴 완료와 분리해 `cleanupPending`으로 알린다. 새 서버 로그는 `lib/server-log.ts`와 상수 tag만 쓰며 이메일·사진 주소·회원 id를 남기지 않는다.

## Prerequisites
- [ ] Codex가 구현하고 Neon이 검증한다. 이 PC의 폐기용 DB와 합성 자료만 쓴다. 외부 인증·결제·Storage는 대역을 쓴다.
- [ ] PR 104와 겹치는 `lib/account-security.ts`, `lib/account-security-api.ts`, `components/settings/AccountSecuritySection.tsx`, `app/mypage/settings/page.tsx`, `lib/i18n/account-messages.ts` 변경은 최소화한다. **나중에 합치는 쪽이 재설정으로 탈퇴 행이 되살아나지 않는지 확인한다.**
- [ ] `prisma/schema.prisma`, migration, 환경 변수 설정, `auth.ts`, `middleware.ts`와 의존성을 유지한다. 변경이 필수라면 중단하고 보고한다.

## 운영 영향

| 항목 | 지금(출처) | 이 변경 뒤 | 한도(출처) | 여유 |
|---|---|---|---|---|
| DB 연결 수 | 프로세스당 최대 2(`lib/prisma.ts:18`) × 동시 서버 수 N(미수집 — Vercel에서 확인) | 최대 2N 유지 | DB 사용자별 session pooler 15 (`docs/work-plans/medusa-integration.md:289`, 2026-12-27 문서값) | 15 − 2N − 동일 사용자 기타 연결, 실측 미수집 — Vercel과 pooler에서 확인 |
| 요청당 조회·외부 호출 | 주문 생성 잠금 1회(`lib/order-service.ts:65`), 나머지 대상 경로 탈퇴 검사 0회 | 보호 대상 저장은 시도당 본인 잠금과 탈퇴 확인으로 +2회, 상대가 있으면 +3회, 댓글·답변은 원본 재대조까지 +4회. 프로필을 마치지 않은 회원은 +1회. 한 문장이던 저장은 묶음의 시작·격리 수준·확정 왕복이 더해진다. 주문 생성은 잠금 교체로 +1회. 읽기 화면·공통 로그인 +0회. 나머지 기존 확인은 잠금 안으로 이동한다(하트의 상품 확인은 잠금 밖이다). 신규 탈퇴 경로에서만 사진 세 버킷 페이지별 목록과 비어 있지 않은 묶음별 삭제 | 미수집 — Vercel·Storage 사용량에서 확인 | 미수집 — 요청별 실측과 대조 |
| 그 밖의 한도 | 함수 실행 시간 미수집 — Vercel 설정에서 확인 | DB 처리와 사진 정리 시간을 따로 측정 | 미수집 — Vercel 설정에서 확인 | 미수집 — 최대 소요와 비교 |

- **로그인과 기존 사용자**: 탈퇴한 회원만 모든 세션이 끝난다. 다른 회원은 다시 로그인할 필요가 없다.
- **시험 환경과 운영의 차이**: 서버 수·연결 경쟁·사진 수·주문량과 함수 한도가 다르다. 두 DB 형태에서 질의 수·잠금 대기·최장 실행을 재고 운영 한도 확인 전 여유를 확정하지 않는다.
- **지연 비교(2026-12-30, 버리는 DB 앞에 지연을 넣음, 이전 → 이 변경)**: 왕복 100ms에서 하트 한 번 저장 0.32 → 0.85초, 연타 20번 동안 다른 회원의 읽기 최대 0.21 → 0.17초, 500 응답 5 → 0건(3건은 409). 왕복 200ms에서 각각 0.64 → 1.69초, 1.59 → 0.97초, 8 → 0건(11건은 409). 단독 저장 가운데 가장 느린 온보딩은 200ms에서 3.4 → 3.8초로 한도 5초 안이다. 하트 단추는 요청을 한 번에 하나만 보내므로 화면에서 연타해도 줄이 쌓이지 않는다.
- **되돌리는 방법**: 오삭제·보존 불일치·연결 고갈·반복 오류가 보이면 담당자가 새 요청을 막고 직전 배포로 복귀한다. 삭제된 자료는 복귀하지 않는다.
- **배포 뒤 확인**: 담당자가 Vercel 함수 로그와 pooler 지표에서 탈퇴 실패·사진 미정리 상수 tag, 5xx와 연결 수를 확인한다. 미처리 실패 0건, 한도 미만이어야 한다. 실회원 탈퇴로 점검하지 않는다.

## Phase 분할 근거
- **Phase 1 (Foundational)**: 독립 시안을 먼저 제시한다. 삭제와 동시 저장 보호를 함께 끝내고 탈퇴 API는 열지 않아 기존 화면만 동작한다.
- **Phase 2**: 사진 정리와 복원 절차를 갖춘다. 시안 승인을 기다려도 서버 작업을 계속할 수 있다. 외부 진입점은 없다.
- **Phase 3**: 승인된 화면과 API를 함께 연결한다. 취소하거나 거절되면 기존 계정을 유지한다.

## Test Strategy
- [ ] 가정: 기존 Vitest 기반 tests-after로 각 작업 뒤 검증한다. 화면은 Testing Library, 저장 경합은 PostgreSQL 두 연결과 명시적 대기 지점으로 검증한다. 시간 지연으로 순서를 추측하지 않는다.
- [ ] `lib/account-security.integration.test.ts:16-28`의 차단 조건을 유지한다. 이 계획에서는 loopback 55439의 `potata_launch_test_final`과 `potata_review_test_final`만 쓴다. CI 전용 localhost:5432/test 예외를 로컬에서 쓰지 않는다. 주소·DB명·격리 여부 불일치 시 연결 전에 중단한다.
- [ ] 두 DB에 각각 전체 구조와 마지막 주문 예약·결제 원장·검토 migration 3개 직전 구조를 준비한다. 기존 `RUN_ORDER_LIFECYCLE_INTEGRATION=1` 조건을 충족한 격리 환경에서만 진행한다. 구형 DB에서는 구형 전용 사례만 실행한다. 대상 사례의 skip은 통과로 세지 않는다.
- [ ] Neon의 2등급 적대 검증은 1회, 큰 결함이 있으면 수정 뒤 2회차를 수행한다.

## Success Criteria
- [ ] S1. 한·영 화면에서 삭제·보관 범위(배송 정보 포함), 타인의 댓글·답변 소실, 과거 주문 재열람 불가, 백업 최대 약 100일, 복구 불가를 먼저 알린다. 본인 확인과 최종 확인을 모두 요구한다. 비밀번호 없는 회원도 동일하다. POST 본문·출처·횟수 검사와 관리자 거절 안내가 작동한다.
- [ ] S2. 원 이메일·이름·handle·사진 주소·비밀번호 값이 사라지고 인증이 꺼진다. 대체 주소는 수신할 수 없는 예약 도메인에서 회원별로 다르다. 옛 프로필은 404이고 handle은 재사용된다.
- [ ] S3. 신체 정보 포함 설정·찜·장바구니·최근 피팅·글·댓글·좋아요·양방향 팔로우와 알림·리뷰·문의·해당 이메일의 가입 대기가 각 0건이다. targetEmail에 원 주소가 없다.
- [ ] S4. 자동 취소와 새 탈퇴 기록, S3의 주소 제거 외에는 주문·배송·결제·동의·쿠폰·포인트의 건수와 내용이 같다. 무관한 관리자 답변·감사 기록을 보존하고 기존 동의가 없어도 탈퇴 시각이 한 번 남는다.
- [ ] S5. 두 인증 방식 모두 다른 탭·기기의 다음 보호 요청은 401이다. 같은 이메일로 재가입하면 새 id이며 과거 기록이 연결되지 않는다.
- [ ] S6. 중복 탈퇴·비밀번호 변경·주문 경합에 500과 이중 처리가 없다. 모든 늦은 저장과 대상 팔로우를 차단하고 새 업로드도 지운다. 실제 DB로 양쪽 순서를 증명한다. 보호를 빠뜨린 신규 저장 예제는 정적 검사에서 실패한다.
- [ ] S7. DB 중간 실패 시 업무 데이터 변경이 없다. 사진 오류는 탈퇴를 뒤집지 않으며 미정리로 표시되고 재실행이 안전하다.
- [ ] S8. 준비 표시가 꺼진 전체 DB와 migration 3개가 없는 DB에서 탈퇴된다. 켜진 상태에서 결제 전 주문의 예약 재고가 한 번만 돌아오며 결제 중·확인 필요 시 전부 거절된다.
- [ ] S9. 탈퇴한 브라우저의 장바구니와 피팅 목록이 비고 다른 기기의 로컬 값은 원격 삭제할 수 없다고 안내한다.
- [ ] S10. 백업 시점 뒤의 탈퇴를 복원 후 다시 적용하고 검증하는 절차가 운영 문서에 있다.

---

# 섹션 3 — 할 일 (Tasks)

## Phase 1: 시안과 탈퇴 처리 기반, 동시 저장 보호

- [x] T001 [P] 한·영 탈퇴 화면 시안을 먼저 만든다 — `docs/artifacts/account-withdrawal.html` `category:visual-engineering`
  **Goal**: `node -e "const s=require('fs').readFileSync('docs/artifacts/account-withdrawal.html','utf8');for(const l of ['ko','en'])for(const v of ['notice','verify','confirm','blocked','done','pending'])if(!s.includes(l+'-'+v))process.exit(1)"` 종료 0, 언어별 6상태가 보인다.
  **References**:
  - `components/settings/AccountSecuritySection.tsx:64-124` — 확인 방법과 Google 복귀 흐름.
  - `docs/work-plans/operations-runbook.md:134-150` — 보관 대상과 백업 안내.
  **Must DO**: 가정: 기본값 1~3으로 S1·S9와 관리자·결제 거절, 사진 미정리 상태를 그린다. 시안은 즉시 승인 자료로 제시한다.
  **Must NOT do**: 실제 요청, 화면 연결, 약관 본문 변경 금지.
  **QA Scenarios**:
  - Happy path: 375px에서 `#ko-notice`와 `#en-notice`부터 최종 확인까지 읽고 가로 넘침 0, 확인 전 취소 가능.
  - Edge case: 두 언어의 `blocked`와 `pending`에서 각각 탈퇴 거절과 탈퇴 후 사진 미정리를 구분한다.
  - Negative: 비밀번호 없는 상태에서도 확인 단계를 건너뛰는 버튼이 없다.

- [x] T002 [P] 공통 잠금과 탈퇴 판정을 만든다 — `lib/member-write.ts` `lib/member-write.test.ts` `lib/prisma-transaction.static.test.ts` `category:ultrabrain`
  **Goal**: `npm test -- lib/member-write.test.ts` 종료 0, 관계 회원 수와 무관하게 잠금과 탈퇴 확인은 시도당 각각 1회다.
  **References**:
  - `lib/order-service.ts:13-20,62-68` — 충돌 재시도와 회원 잠금.
  - `lib/prisma.ts:12-24`, `prisma/schema.prisma:82-93` — 연결 상한과 탈퇴 기록 조회 키.
  **Must DO**: Approach의 순서와 판정을 공통화한다. 기존 transaction에는 같은 `tx`로 첫 잠금을 적용한다. 재시도 중 외부 부작용은 0회다.
  **Must NOT do**: 경로별 탈퇴 판정, 회원마다 개별 조회, 잠금 전 상태만 믿고 저장하기 금지.
  **QA Scenarios**:
  - Happy path: 입력 B·A·B를 A·B로 잠그고 같은 client에서 저장 1회.
  - Edge case: P2034 또는 원인이 40001·40P01인 P2010 세 번 뒤 성공, 네 번이면 409. 그 밖의 오류는 재시도 0회.
  - Negative: 탈퇴 본인은 401, 탈퇴 대상은 404, 저장 함수 호출 0회. 일반 마케팅 WITHDRAW는 통과한다.

- [x] T003 [P] 탈퇴 전용 본인 확인을 분리한다 — `lib/withdrawal-confirmation.ts` `lib/withdrawal-confirmation.test.ts` `lib/account-security.ts` `category:ultrabrain`
  **Goal**: `npm test -- lib/withdrawal-confirmation.test.ts lib/account-security.test.ts` 종료 0, 확인 없는 성공 0건.
  **References**:
  - `lib/account-security.ts:9-11,64-91,112-113` — 인증 비교와 한도 재사용, 탈퇴는 항상 확인.
  - `lib/benefits/google-reauth.ts:15,37-44`, `lib/admin.ts:37` — 명시적 허용 시간과 관리자 판정.
  **Must DO**: 기존 확인 함수에 필요한 최소 인자만 열고 탈퇴 호출에서 Google 허용 시간 600000ms를 지정한다. Google 시도도 공유 제한기를 사용한다. 잠금 뒤 대조할 회원 상태를 서버 내부에만 전달한다. 확인 시작 때 검증한 세션의 비밀번호 표식과 다르면 진행하지 않는다.
  **Must NOT do**: 다른 기능의 기본 허용 시간 변경, 브라우저가 보낸 인증 시각 신뢰, 기존 비밀번호 한도 이중 차감 금지.
  **QA Scenarios**:
  - Happy path: 올바른 비밀번호와 600초 전 Google 확인이 각각 통과한다.
  - Edge case: 601초·미래·누락·틀린 비밀번호는 403, 같은 구간 6번째와 일일 21번째는 429다.
  - Negative: 비밀번호 없음·잠금 값만 있는 회원은 Google 확인 없이는 거절한다. 관리자는 이유가 있는 거절 결과를 받는다.

- [x] T004 주문과 결제 시작을 탈퇴 처리와 맞춘다 — `lib/withdrawal-orders.ts` `lib/withdrawal-orders.test.ts` `lib/order-service.ts` `lib/payment-service.ts` (depends on T002) `category:ultrabrain`
  **Goal**: `npm test -- lib/withdrawal-orders.test.ts` 종료 0, 주문 표의 모든 행과 경합 재시도 경로가 통과한다.
  **References**:
  - `lib/commerce-schema.ts:3-10`, `app/api/orders/route.ts:52` — 구형 열 선택.
  - `lib/order-service.ts:59-99,105-134` — 기존 잠금 교체와 예약 반환.
  - `lib/payment-service.ts:28-48`, `lib/payment-review-service.ts:10` — 결제 시작과 검토 대상.
  **Must DO**: 가정: 기본값 2와 주문 표를 적용한다. 주문 생성·결제 시작·회원 취소도 첫 잠금을 공유한다. 기존 요청 키 재조회도 탈퇴 판정을 우회하지 않게 한다. 차단 사유가 하나라도 있으면 409와 안내 코드로 끝낸다.
  **Must NOT do**: 꺼진 상태에서 새 열을 암묵적으로 반환하는 전체 행 조회, 예약 없는 재고 증가, 결제 원장 수정 금지.
  **QA Scenarios**:
  - Happy path: ACTIVE 수량 2와 NONE 하나를 취소하면 재고 3→5, 반복해도 5다. PAID 원본은 같다.
  - Edge case: 꺼짐에서 구형 주문만 선택한다. PENDING은 확인 필요, 완료 주문만 있으면 허용한다.
  - Negative: 취소 후보와 검토 대상이 섞이면 반환 호출 0회. 정상 결제의 기본 reviewStatus만으로 막지 않는다.

- [x] T005 개인 설정·쇼핑·가입과 혜택의 늦은 쓰기를 막는다 — `app/api/users/me/{avatar,onboarding,handle,settings}/route.ts` `app/api/{cart,wishlist,recents}/route.ts` `app/api/auth/{signup,verify}/route.ts` `lib/benefits/admin-service.ts` `lib/account-security.ts` `lib/withdrawal-personal.test.ts` (depends on T002, T003) `category:ultrabrain`
  **Goal**: `npm test -- lib/withdrawal-personal.test.ts app/api/users/me app/api/cart app/api/wishlist app/api/recents app/api/auth` 종료 0, 늦은 쓰기 0건.
  **References**:
  - `app/api/users/me/avatar/route.ts:106-127`, `app/api/cart/route.ts:113-116` — 업로드 보상과 일괄 저장 범위.
  - `app/api/auth/signup/route.ts:81-120`, `app/api/auth/verify/route.ts:98-111` — 대기 기록과 현재 회원의 일치 조건.
  - `lib/benefits/admin-service.ts:31-33,104-115,147-151` — 수신자 선택·발급 사이의 재확인.
  **Must DO**: 공통 잠금 안에 각 저장의 조회·결정을 넣는다. 비밀번호 변경·세션 종료의 기존 값 비교도 유지한다. 기존 회원을 다루는 가입·인증은 대상과 대기 행을 재검사한다. 쿠폰·포인트 지급은 잠근 대상이 유효하고 미리보기와 같을 때만 진행한다.
  **Must NOT do**: 새 회원에게 옛 인증·혜택 연결, 다른 회원의 가입 대기 삭제, 회원 잠금 중 업로드 금지.
  **QA Scenarios**:
  - Happy path: 활성 회원의 설정·찜·장바구니·피팅 저장과 정상 가입이 유지된다.
  - Edge case: 사진 업로드 뒤 거절되면 새 파일만 제거하고, 가입 대기 행이 바뀌면 인증을 취소한다.
  - Negative: 탈퇴된 대상에게 발급을 확정해도 원 주소와 신규 지급이 남지 않는다. 비밀번호 교체 요청도 거절된다.

- [x] T006 게시물·상호작용·리뷰·문의의 늦은 쓰기를 막는다 — `app/api/ootd/**/route.ts` `app/api/users/[id]/follow/route.ts` `app/api/notifications/read-all/route.ts` `app/api/products/[id]/reviews/route.ts` `app/api/products/[id]/questions/**/route.ts` `lib/withdrawal-community.test.ts` (depends on T002) `category:ultrabrain`
  **Goal**: `npm test -- lib/withdrawal-community.test.ts app/api/ootd app/api/users/ app/api/products app/api/notifications` 종료 0, 탈퇴자 관련 새 행 0건.
  **References**:
  - `app/api/ootd/[id]/comments/route.ts:118-135`, `app/api/ootd/[id]/like/route.ts:17-58`, `app/api/users/[id]/follow/route.ts:58-80` — 관계와 알림을 함께 처리한다.
  - `app/api/products/[id]/reviews/route.ts:250-311`, `app/api/ootd/route.ts:135-138` — 업로드와 저장을 나누는 위치.
  **Must DO**: 생성·수정·삭제와 재시도 모두 보호한다. 글·문의·댓글 원본을 다시 확인하고 알림 생성과 함께 확정한다. 리뷰 저장·삭제는 평점 갱신까지 묶는다.
  **Must NOT do**: 대상만 탈퇴한 경우 무시, 알림 단독 확정, 실패한 업로드의 남은 파일 방치 금지.
  **QA Scenarios**:
  - Happy path: 정상 댓글·좋아요·팔로우에 대상 알림이 각각 한 번 생긴다.
  - Edge case: 반대 방향 팔로우도 같은 순서로 잠근다. 먼저 사라진 글·문의에는 404다.
  - Negative: 탈퇴 직후 도착한 글·리뷰 사진은 새 파일만 보상 삭제한다. 답변·알림이 새로 남지 않는다.

- [x] T007 삭제·보존·로그인 종료를 한 번에 확정한다 — `lib/withdrawal-policy.ts` `lib/account-withdrawal.ts` `lib/account-withdrawal.test.ts` `lib/onboarding.ts` `app/api/users/me/onboarding/route.ts` (depends on T003, T004, T005, T006) `category:ultrabrain`
  **Goal**: `npm test -- lib/account-withdrawal.test.ts lib/profile.test.ts app/api/users/me/onboarding` 종료 0, S2~S5의 전후 대조와 실패 시 전체 취소가 통과한다.
  **References**:
  - `prisma/schema.prisma:9-19,62-93,160-175,425-437,555-674` — 필수 이름·동의 버전·주소 사본·연쇄 삭제 경계.
  - `app/api/users/me/onboarding/route.ts:43-59` — 문서 정의를 공유해 중복을 없앤다.
  - `lib/password.ts:6-14`, `lib/reviews.ts:10-28`, `app/profile/[handle]/page.tsx:20-27` — 잠금 값·평점·404 기준.
  **Must DO**: 가정: 기본값 1·3을 단일 정책 모듈에서 집행한다. S3 전체와 본인 인증 증표(AdminStepUpProof)를 지운다. 연락처 비교는 원 이메일을 정규화해 해당 VerificationCode만 삭제하고 일치하는 targetEmail만 null로 만든다. 연쇄 삭제는 해당 글·문의에 한정한다.
  영향 상품 id를 삭제 전에 모아 리뷰 삭제 뒤 같은 `tx`로 상품별 `recomputeProductRating`을 한 번 호출한다. 이름은 빈 문자열, handle·avatar·온보딩 시각은 null, emailVerified는 false, 이메일은 새 UUID와 `@account.invalid`, 비밀번호는 `createLockedPassword()`로 바꾼다. 탈퇴 사건을 마지막에 추가하고 확정 뒤에만 상품 경로·`products` 캐시를 비운다.
  **Must NOT do**: 회원 행·과거 동의·무관한 답변·감사 기록 삭제, 로그에 식별 정보 기록, 탈퇴 route 공개 금지.
  **QA Scenarios**:
  - Happy path: 별점 5와 3에서 5 작성자가 탈퇴하면 평균 3·건수 1이다. 옛 handle 조회 결과는 없다.
  - Edge case: 동의·문서 버전 모두 0건이면 버전 하나와 탈퇴 사건 하나가 생긴다. 기존 버전은 재사용한다.
  - Negative: 마지막 기록 삽입 실패 시 주문·재고·회원·글 모두 원복하고 캐시·사진 처리 0회다.

- [x] T008 보호 없는 새 저장 경로를 정적 시험으로 잡는다 — `lib/member-write.static.test.ts` `lib/prisma-transaction.static.test.ts` (depends on T004, T005, T006, T007) `category:ultrabrain`
  **Goal**: `npm test -- lib/member-write.static.test.ts lib/prisma-transaction.static.test.ts lib/server-log.static.test.ts` 종료 0, 고의 누락 예제가 모두 검출된다.
  **References**:
  - `lib/prisma-transaction.static.test.ts:1-49` — TypeScript 구문 트리 순회와 transaction 래퍼 검사.
  - `lib/server-log.static.test.ts` — 경로 전체 검사와 금지 예제 검증 관례.
  **Must DO**: app·lib의 대상 모델 쓰기를 경로와 무관하게 찾는다. 별칭·간접 호출·일괄 쓰기·중첩 쓰기·raw SQL도 검사하고 보호된 client 전달을 증명하지 못하면 실패시킨다. 신규 회원 생성·외부 결제 결과 반영처럼 회원 저장이 아닌 예외는 함수와 사유를 좁혀 명시한다.
  **Must NOT do**: import 유무만 검사하거나 폴더 전체를 면제하지 않는다.
  **QA Scenarios**:
  - Happy path: 보호된 저장과 같은 client를 전달받은 함수의 위반 0건.
  - Edge case: 새 이름의 route에서 보호 함수 밖으로 옮긴 upsert와 팔로우 대상 누락을 각각 검출한다.
  - Negative: 같은 파일에 보호 호출이 하나 있어도 별도 무방비 저장과 바깥 client 사용은 실패한다.

- [x] T009 실제 DB에서 저장 순서와 두 주문 구조를 검증한다 — `lib/account-withdrawal.integration.test.ts` `lib/withdrawal-races.integration.test.ts` (depends on T007, T008) `category:ultrabrain`
  **Goal**: `npm test -- lib/account-withdrawal.integration.test.ts lib/withdrawal-races.integration.test.ts --no-file-parallelism`을 지정 DB별로 실행해 대상 조합 누락·500·삭제 대상 잔여 0건, 종료 0을 확인한다.
  **References**:
  - `lib/account-security.integration.test.ts:16-28` — 연결 전 허용 목록과 실행 조건.
  - `prisma/migrations/20261201120000_order_reservations`, `prisma/migrations/20261201130000_payment_ledger`, `prisma/migrations/20261201140000_payment_reviews` — 구형 시험 경계.
  **Must DO**: 두 연결만으로 인증 직후·업로드 직후·첫 잠금 직후에 대기시킨다. A 잠금→B 요청→A 확정→B 재개와 반대를 강제한다. T004~T006 경로별로 실제 저장 함수를 호출하고 DB 전후를 별도 조회한다. 중간 오류는 시험 대역에서만 주입한다.
  **Must NOT do**: 운영·개발 DB, 실제 회원·외부 Storage, 임의 대기, 시험 건너뛰기로 통과 처리 금지.
  **QA Scenarios**:
  - Happy path: 비밀번호·Google 전용 각각 탈퇴 사건 1건, S3 항목별 0건, 보존 자료 필드별 일치. 동시 탈퇴는 성공 1회다.
  - Edge case: 비밀번호가 먼저 바뀌면 옛 확인은 409, 탈퇴가 먼저면 변경은 401이다. 주문이 먼저면 취소·재고 복구 1회, 탈퇴가 먼저면 생성 0건이다. 결제 시작이 먼저면 탈퇴를 차단한다.
  - Negative: 저장이 먼저 끝나면 탈퇴가 그 자료까지 지운다. 탈퇴 뒤 저장은 401/404이며 업로드 잔여 0건이다. 전체 DB 켜짐·꺼짐과 구형 DB 꺼짐을 대조하고 마지막 쓰기 실패 시 변경 0건을 확인한다.

**Checkpoint**: T001~T009 명령이 모두 통과하고 `Test-Path app/api/users/me/withdrawal/route.ts`가 False다. 시안과 서버 내부 처리가 준비되고 기존 기능은 유지된다.

## Phase 2: 사진 재처리와 백업 복원 절차

- [x] T010 [P] 사진 정리와 수동 재시도를 연결한다 — `lib/withdrawal-photos.ts` `lib/supabase-storage.ts` `lib/account-withdrawal.ts` `lib/withdrawal-photos.test.ts` `scripts/withdrawal.ts` (depends on T007, T009) `category:ultrabrain`
  **What to do**: 확정 직후 `cleanWithdrawnPhotos(userId)`를 부르고 결과를 `cleanupPending`으로 알린다. 탈퇴 사건이 DB에 있는 회원만 다루고 글·리뷰·프로필 버킷의 정확한 `회원 id/` 아래를 페이지별로 모은 뒤 지운다. 재시도는 `node scripts/withdrawal.ts photos`가 같은 함수를 부른다(기본은 인원수만 보이고 `--apply`가 있어야 바꾼다. 승인 뒤 추가).
  **Must DO**: 지운 뒤 다시 조회해 0건일 때만 완료다. 버킷 하나가 실패해도 나머지는 시도한다. 요청 3초, 전체 10초를 넘기면 미정리로 끝낸다. 프로필 버킷 설정이 없으면 미정리다.
  **Must NOT do**: 살아 있는 회원의 사진, 상품·외부 사진을 지우지 않는다. 로그에 회원 id·주소·Storage 응답 본문을 남기지 않는다. 별도 표와 상시 작업을 만들지 않는다.
  **References**: `lib/supabase-storage.ts`의 세 버킷과 삭제 함수, Supabase Storage의 목록·삭제 요청 형식(공식 저장소의 listObjects·deleteObjects route, 확인 2026-12-30).
  **QA**: `npm test -- lib/withdrawal-photos.test.ts lib/account-withdrawal.test.ts` 종료 0. 여러 페이지, 중간 실패, 늦은 업로드, 비슷한 id의 타인, 재실행, 살아 있는 회원, 이상한 파일 이름.

- [x] T011 백업 복원 후 탈퇴 재적용 절차를 쓴다 — `docs/work-plans/operations-runbook.md` `lib/withdrawal-replay.ts` `lib/withdrawal-replay.integration.test.ts` `scripts/withdrawal.ts` (depends on T007, T009, T010) `category:writing`
  **What to do**: 운영 문서에 접근 차단 → 탈퇴 사건 확보 → 누락 구간 확인 → 주문·결제 원장 대조 → 다시 적용 → 사진 정리 → 재개 순서를 적는다. 절차를 실행할 `export`·`replay` 명령을 만든다(승인 뒤 추가).
  **Must DO**: 사건 파일은 회원 내부 id와 원래 탈퇴 시각만 담는다. 문서 연결은 담지 않고 복원본에 있는 그 회원의 최신 동의 문서를 쓴다(백업 뒤에 생긴 문서는 복원본에 없어 연결할 수 없다. 승인 뒤 고침). 옛 회원 id에만 `applyWithdrawal`을 원래 시각으로 적용한다. 진행 중 주문이 있는 회원은 남기고 종료 코드 1로 알린다.
  **Must NOT do**: 이메일로 대신 찾지 않는다. 복원본에서 새로 뽑은 사건으로 대체하지 않는다. 문서에 실제 자료·식별자를 넣지 않는다. 운영에서 대표 승인 없이 실행하지 않는다.
  **References**: `docs/work-plans/operations-runbook.md` F절, `docs/work-plans/offsite-backup.md` T018, `lib/withdrawal-policy.ts`.
  **QA**: 버리는 DB에서 백업 → 탈퇴 → 복원 → 재적용 2회를 두 번 모의한다. 원본과 같은 상태, 재적용 2회째 변화 0건, 재고 반환 1회, 남은 탈퇴자 사진 0건, 타인 사진 유지. 백업 뒤 가입·탈퇴한 회원의 사진도 0건이다. 주문 기능 표시가 구조와 다르면 변경 없이 거절한다. `RUN_ORDER_LIFECYCLE_INTEGRATION=1`과 Test Strategy의 DB 주소로 `npm test -- lib/withdrawal-replay.integration.test.ts --no-file-parallelism`을 두 구조에서 각각 돌려 재가입자 영향 0건과 막힌 주문을 확인한다. 건너뛴 시험이 있으면 통과로 세지 않는다.

**Checkpoint**: 사진 실패와 탈퇴 성공을 구분하고 복원 모의 검증이 통과한다. 승인 대기 중에도 API와 설정 화면은 열리지 않는다.

## Phase 3: 승인된 설정 화면과 요청 연결

- [ ] T012 [P] 사용자가 할 일 2 뒤 탈퇴 POST를 연결한다 — `app/api/users/me/withdrawal/route.ts` `app/api/users/me/withdrawal/route.test.ts` (depends on T001, T010, T011) `category:ultrabrain`
  **Goal**: `lib/account-security-api.ts`의 `readAccountRequest`와 동일 출처 검사를 적용한다. `intent=reauth`는 본문·출처·로그인과 원래 회원 id·이메일만 대조한다. `intent=withdraw`와 `confirmed=true`가 함께 와야 본인 확인 뒤 탈퇴를 실행한다.
  **DoD 방향**: `npm test -- app/api/users/me/withdrawal`에서 GET 405, 타 출처·본문 초과·확인 누락은 삭제 0건, 거절 이유와 401/403/409/429, 성공과 사진 미정리 응답을 구별한다.
  **영향범위**: 새 route와 시험. 화면과 함께 공개한다.

- [ ] T013 [P] 사용자가 할 일 2 뒤 설정 화면과 기기 정리를 연결한다 — `components/settings/AccountWithdrawalSection.tsx` `components/settings/AccountWithdrawalSection.test.tsx` `app/mypage/settings/page.tsx` `lib/i18n/withdrawal-messages.ts` `store/cart-store.ts` `store/studio-store.ts` (depends on T001, T010, T011) `category:visual-engineering`
  **Goal**: 승인된 시안대로 두 언어의 안내를 표시한다. 성공 시 보류 장바구니까지 비우고 gallery·recents와 영속 저장값을 지운 뒤 로그아웃한다. 같은 브라우저의 다른 탭에 초기화를 알리고 늦은 동기화의 재저장도 막는다.
  **Must DO**: 가정: 기본값 1·3의 안내와 최종 확인을 별개 단계로 둔다.
  **DoD 방향**: `npm test -- components/settings app/mypage/settings store`에서 한·영 375px, 취소·연타·Google 복귀·계정 전환·오래된 탭·사진 미정리·새로고침을 검증한다. 거절 때는 기존 자료를 유지한다.
  **영향범위**: 설정과 해당 브라우저만 정리한다. 다른 기기의 로컬 자료는 직접 지워야 한다고 알린다.

**Checkpoint**: 승인된 화면으로 두 인증 방식 모두 탈퇴 가능하고 거절·재시도·완료가 구분된다. 전체 로컬 검증이 통과한다.

---

## Task Dependency Graph

| Task | Depends On | Reason |
|------|-----------|--------|
| T001 | None | 독립 시안 |
| T002 | None | 공통 잠금 |
| T003 | None | 본인 확인 |
| T004 | T002 | 주문 잠금 통일 |
| T005 | T002, T003 | 회원 저장 보호와 계정 변경 조율 |
| T006 | T002 | 관계 양쪽 보호 |
| T007 | T003, T004, T005, T006 | 확인·주문·모든 저장 보호 결합 |
| T008 | T004, T005, T006, T007 | 쓰기 경로와 보호 규칙 대조 |
| T009 | T007, T008 | 전체 경로의 경합 검증 |
| T010 | T007, T009 | 확정된 탈퇴 사건 재사용 |
| T011 | T007, T009, T010 | 검증한 보존·재적용 기준 |
| T012 | T001, T010, T011 | 승인 시안과 후처리 계약 |
| T013 | T001, T010, T011 | 같은 계약의 화면 구현 |

## Parallel Execution Graph

```text
Phase 1
├── T001 [P] 시안 (deps: None)
├── T002 [P] 잠금 (deps: None)
├── T003 [P] 본인 확인 (deps: None)
├── T004 주문 (deps: T002)
├── T005 개인 저장 (deps: T002, T003)
├── T006 관계 저장 (deps: T002)
├── T007 탈퇴 확정 (deps: T003, T004, T005, T006)
├── T008 정적 검사 (deps: T004, T005, T006, T007)
└── T009 실제 DB 검증 (deps: T007, T008)
Phase 2
├── T010 [P] 사진 (deps: T007, T009)
└── T011 복원 (deps: T007, T009, T010)
Phase 3
├── T012 [P] 요청 (deps: T001, T010, T011)
└── T013 [P] 화면 (deps: T001, T010, T011)

Critical Path: T002 → T005 → T007 → T008 → T009 → T010 → T012
```

## Category + Skills 추천

| Task | Category | Category Reason | Skills Included | Skills Omitted (Why) |
|------|----------|-----------------|-----------------|----------------------|
| T001 | visual-engineering | 한·영 시안 | - | 기존 설정 스타일 사용 |
| T002 | ultrabrain | 동시 저장 | - | 화면 없음 |
| T003 | ultrabrain | 인증 경계 | - | 화면 없음 |
| T004 | ultrabrain | 주문·재고 | - | 화면 없음 |
| T005 | ultrabrain | 개인 자료 경합 | - | 화면 없음 |
| T006 | ultrabrain | 관계 경합 | - | 화면 없음 |
| T007 | ultrabrain | 삭제 원자성 | - | 화면 없음 |
| T008 | ultrabrain | 호출 경로 검사 | - | 화면 없음 |
| T009 | ultrabrain | DB 순서 제어 | - | 화면 없음 |
| T010 | ultrabrain | 부분 실패 복구 | - | 화면 없음 |
| T011 | writing | 복원 절차 | - | 화면 없음 |
| T012 | ultrabrain | 요청 검증 | - | 화면 없음 |
| T013 | visual-engineering | 설정과 기기 정리 | - | 기존 설정 컴포넌트 사용 |

## Final Verification

- [ ] F1. S1·S9 — Neon이 T012·T013 시험과 375px 한·영 시안을 대조한다. 필수 안내 누락 0건, 본인·최종 확인 전 삭제 0건, 다른 출처와 관리자 거절, 재로딩 후 장바구니·피팅 0건이다. 최종 확인 자료에 **탈퇴자의 글에 달린 다른 회원의 댓글과 문의 답변도 사라진다**고 적는다.
- [ ] F2. S2~S4 — T009로 회원 두 명의 대체 주소 차이, 원본 값 제거, 옛 프로필 404와 handle 재사용, 삭제 대상별 0건을 확인한다. 보존 자료와 타인 답변·감사 기록을 필드별로 대조한다. 평점·캐시와 동의 유무별 탈퇴 시각 한 건을 확인한다.
- [ ] F3. S5 — 비밀번호·Google 전용 회원별로 두 세션을 만들고 탈퇴 뒤 각각 다음 보호 요청 401을 확인한다. 옛 탭은 Google 이동 0회, 같은 이메일 신규 가입은 다른 id와 과거 주문·혜택 0건이다. 재가입한 계정으로 예전 탭에서 최종 요청을 보내도 새 계정은 유지된다.
- [ ] F4. S6·S8 — T008·T009를 다시 실행한다. 중복 탈퇴·비밀번호·주문·결제 시작·모든 저장 경합을 양방향으로 고정해 500과 자료 재생성 0건, 재고 반환 1회, 차단 시 변경 0건을 확인한다. 꺼진 두 DB의 주문 질의에서 새 열·예약·결제 표 접근 0건이다.
- [ ] F5. S7·S10 — DB 마지막 쓰기 실패 전후가 일치한다. 사진 삭제 중단 뒤 완료와 미정리를 구분하고 T010·T011 재실행 뒤 잔여 사진과 중복 처리가 없다. 최신 탈퇴 자료가 없으면 서비스 재개를 막는다.
- [ ] F6. `npx next typegen`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm test`가 격리 환경에서 모두 종료 0이다. 변경 파일과 로그를 대조해 금지 파일 변경·식별 정보 노출이 없고 적대 검증의 큰 결함이 0건이다.

