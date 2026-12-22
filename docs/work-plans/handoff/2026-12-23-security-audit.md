# Handoff — 취약점 찾기(수정 없이)

> 기준 날짜: 2026-12-23. 실행: 새 세션, 모델은 Fable(사용자 결정). 이번 작업은 **찾기만** 하고 코드를 고치지 않는다. 고칠 것은 사용자가 목록을 보고 고른 뒤 별도 plan으로 한다.

## 1. 직전 완료

- 외부 백업 [plan](../offsite-backup.md)의 Phase 1(합성 데이터로 백업·암호화·복원 흐름)을 비공개 저장소에서 완성했다. 상세와 검증은 plan의 Implementation Log.
- 실제 백업은 아직 없다. Phase 2는 대표의 Backblaze(EU Central)·Healthchecks.io 가입 뒤 시작한다. 순서는 취약점 찾기가 먼저다(2026-12-23 사용자 결정 — 가입이 늦어질 수 있어서).

## 2. 다음 작업: 취약점 찾기

- **Goal**: 사고가 났을 때 피해가 큰 곳부터 실제로 악용할 수 있는 약점을 찾아, 대표가 고칠 것을 고를 수 있는 목록을 만든다.
- **DoD**
  - 아래 네 영역을 모두 봤고, 보지 못한 곳은 이유와 함께 적혀 있다.
  - 지적마다 위치(파일:줄), 공격 순서, 피해, 심각도, 고치는 방향이 있다.
  - 심각·높음 지적은 다른 agent가 반박을 시도한 뒤에도 남은 것이다.
  - 제품 코드 변경 0줄(`git status`로 확인).

| 순서 | 영역 | 시작 위치 |
| --- | --- | --- |
| 1 | 로그인·가입·관리자 권한 | `auth.ts`, `middleware.ts`, `lib/auth*.ts`, `lib/admin.ts`, `lib/benefits/admin-*.ts`, `app/api/auth`, `app/api/admin`, `app/api/users` |
| 2 | 주문·결제·재고 | `lib/order-service.ts`, `lib/payment-*.ts`, `lib/commerce-schema.ts`, `lib/admin-inventory.ts`, `app/api/orders`, `app/api/cart` |
| 3 | 사진 업로드·요청 횟수 제한·외부 입력 | `lib/supabase-storage*.ts`, `lib/admin-product-image.ts`, `lib/rate-limit.ts`, `app/api/try-on`, `app/api/ootd`, `app/api/products` |
| 4 | 알려진 패키지 취약점 | `npm audit` — 2026-12-23 기준 11건(critical 1·high 8·moderate 1·low 1). 직접 의존성은 `prisma`, `@react-email/components`, `@react-email/render`. 실제로 도달할 수 있는지 판단하고 설치·변경은 하지 않는다 |

백업 저장소는 적대검증을 따로 받으므로 제외한다.

### 지킬 것

- 🔴 **이 저장소는 public이다.** 고치기 전의 취약점 내용을 commit·PR·Issue에 쓰지 않는다. 결과는 Git에서 제외되는 `state/security-audit/`에만 둔다.
- 운영 사이트·운영 DB·외부 서비스에 공격이나 시험 요청을 보내지 않는다. 코드 읽기와 로컬 테스트로 판단한다.
- 로컬 서버와 DB는 사용자 승인 없이 켜지 않는다.
- 이미 알고 있는 결정은 지적이 아니다: 공개 가입 닫힘(법률 gate), 주문·결제 기본 닫힘, 실결제 미연동. 열렸을 때 드러날 약점은 "켜기 전 필수"로 따로 표시한다.

## 3. 시작 절차

1. `app/api` route 49개와 위 파일을 읽고 route마다 로그인·권한·입력 검증·횟수 제한 여부를 표로 만든다.
2. 영역 1~4를 나눠 취약점을 찾고, 심각·높음은 반박 검증한다.
3. `state/security-audit/2026-12-findings.md`에 정리하고, 사용자에게 쉬운 말로 요약해 고칠 것을 고르게 한다.
4. 고르면 `/plan`으로 수정 plan을 만든다(인증·결제 수정은 위험 작업).

## 4. 남은 결정·보류(다음 작업 아님)

- 대표가 할 일: GitHub 2단계 인증 확인, Backblaze·Healthchecks·UptimeRobot·Sentry 가입, 12월 1일 백업이 있는 컴퓨터 확인(삭제하지 말 것).
- 백업 plan Phase 4의 사진 백업 코드는 2회차 적대검증 대상이다(1회차에서 실제 코드가 바뀌어 조건 충족).
- 이전부터 남은 것: branch `docs/archive-commerce-production-evidence-20261202` 병합 여부, 로컬 branch `fix/audit-remediation-local`, `marketing/` 캐시 ignore 여부, public 저장소 유지 여부.
