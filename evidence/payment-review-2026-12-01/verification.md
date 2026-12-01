# 관리자 결제 검토 큐·대조 이력 검증 — 2026-12-01

main8ed2a6d 위 기존 미커밋 주문/예약/결제 기반에 추가한 로컬 변경. 운영 migration·설정·데이터·배포, 실제 PSP 호출·환불·메일 발송은 수행하지 않았다. 커밋/푸시 전이다.

## 구현

- /admin/payments와 관리자 메뉴, 검토 큐·상태/검색/페이지, 이벤트·대조 이력 상세 및 scoped cursor.
- 관리자 allowlist, 읽기 private/no-store, 전용 scoped Google proof/비밀번호 step-up 저장 권한.
- 당시 담당자 이름·메모·참조·금융 상태 snapshot append-only 이력. 수정/삭제 API 없음.
- 사용자별 멱등성·stale revision409, 새 예외 이벤트/주문 해제 시 재개방, duplicate event 비재개방.
- 대조 기록은 review metadata/새 이력만 저장. 결제/주문/재고·PSP를 변경하지 않음.
- PaymentReviewRecord RLS·FK·unique·indices, 기존 benefits 재인증 scope 호환 유지.

## 전체 테스트

183 files / **1202 tests PASS**, opt-in13 files/71 tests SKIP. tests.log. 관리자 API/권한·재인증 scope·쿠키·본문크기 공통 처리, UI의 빈목록/실패/검색·상세경합·중복재시도·입력보존·추가조회·동일항목 재선택 회귀를 포함한다. UI component tests6개 PASS.

## 실제 PostgreSQL 통합 테스트

격리 PostgreSQL18.7(macOS arm64), loopback127.0.0.1:55439/potata_review_test_final에서 새 migration을 적용했다. 기존 임시 DB·개발potata_dev·Supabase와 분리했고 fixture만 생성/정리했다. provider는 내부 합성 이벤트 식별자일 뿐 외부 결제 호출은 없다.

4files / **42 tests PASS**: 검토11 + 결제13 + 주문예약12 + 기존 주문/배송비6, --no-file-parallelism으로 순차 실행. integration.log.

- 미처리/완료 필터·개인정보 미노출, 이력 저장 전후 Order/재고/금융 상태 동일.
- 동시 동일key 기록1개·다른payload충돌, 동시 서로 다른 검토 승자1개.
- 새 예외 이벤트 재개방·stale409, 정확한 이벤트 replay 비재개방.
- actor 이름/이전메모 보존·원장 삭제FK 차단, 27개 이력25+2 pagination, 다른cursor 거절.
- 취소/만료가 화면 snapshot을 무효화, SUCCEEDED+reviewReason도 큐 포함, 정상 ignored 이벤트는 revision만 변경.
- 기존 결제 성공/실패/지연/중복/순서·취소/만료/재고경합·배송비 경계 회귀.

## migration·타입·lint

- 새 빈검증 DB에 전체 migration 적용 PASS. migration.log.
- migrate diff exit0 / No difference detected. schema-parity.log.
- next typegen + tsc --noEmit PASS. 최종 build에서도 타입 검사.
- 전체 lint 오류0·기존경고3. lint.log.
- git diff --check PASS.

## 빌드

npm run build -- --webpack PASS. build-webpack.log. Google Fonts 다운로드를 허용한 로컬 production build다. 기존 Turbopack 로컬 port EPERM 제약이 해결됐다고 주장하지 않는다.

## 제한·운영 대기

원격 CI Node22/Linux/PostgreSQL16 검증·운영 migration·배포/smoke·실제 Google OAuth step-up E2E·실기기 브라우저 QA·PSP 실제 원장 대조는 포함하지 않았다. 비밀번호 재인증의 기존 인스턴스 메모리 시도 제한은 공유 제한이 아니다.

대조 기록 완료는 실제 환불/결제 문제 해결/출고 승인이 아니다. 금융 상태 해결·refund·provider 조회·알림/담당배정·SLA는 미구현이다. DB owner까지 이력을 수정 불가능하게 하는 저장소는 아니며 애플리케이션 append-only 계약이다.

[운영 절차와 권한·데이터 계약](../../docs/work-plans/payment-review-operations.md). 세 개 신규 migration(주문예약→결제원장→결제검토)을 schema 검토·백업/복원 준비 후 앱보다 먼저 적용해야 한다. 이번에는 운영에 적용하지 않았다.
