# 배송주소·주문 재시도·재고 예약 검증 — 2026-12-01

main8ed2a6d 위 기존 미커밋 출시 gate + 이번 로컬 변경. 운영 데이터·재고·설정·배포는 변경하지 않았다. 커밋/푸시 전이다.

## 구현 범위

- UAE 배송주소 정규화·입력·주문 snapshot·본인 주문내역 표시.
- 사용자별 필수 멱등성 key와 정규화 요청 hash. 동일요청 replay, 다른payload409, 동시 충돌 유한 재시도.
- 브라우저 계정별·정규화 요청별 digest/key 보존, 원문 주소 저장 없음. 새로고침 후 주소 재입력 필요. 성공 확인 후 해당 기록 제거, 손상/불가 저장소는 제출 차단.
- 신규 PENDING/ACTIVE 주문·옵션별 예약 원장·차감의 원자성. 본인 취소·보호된 만료 작업의 정확히1회 반환.
- 기존 NONE/PAID 주문은 추정 반환 금지. 기본 주문 gate 유지. TTL을 명시하지 않으면 신규 주문503.
- 새 예약 테이블 RLS, 양수수량 check, FK/unique/index. 관리자는 판매 가능 재고임을 표시한다.

## 결과

| 검사 | 결과 |
| --- | --- |
| 전체 vitest | 173 files /1099 tests PASS, guarded11files/47 tests SKIP. tests.log |
| 실제 PostgreSQL 통합 | 2files /18 tests PASS: lifecycle12 +기존 주문/배송비6. integration.log |
| migration | 새 빈 격리 DB에 전체 migration 정상 적용. migration.log |
| schema parity | migrate diff exit0, No difference detected. schema-parity.log |
| RLS coverage | 전체 테스트 포함 PASS. OrderReservation의 공개 Data API 접근은 정책 없는 RLS로 차단 |
| TypeScript | next typegen + tsc --noEmit PASS; build에서도 검사 |
| 전체 lint | 오류0/기존경고3. lint.log |
| production build | npm run build -- --webpack PASS. build-webpack.log. 기본 Turbopack은 앞 작업에서 확인한 로컬 port EPERM 제한 때문에 이번 성공 기준으로 사용하지 않음 |
| diff | git diff --check PASS |

실제 DB는 임시 도구 embedded-postgres18.7.0-beta.19/PostgreSQL18.7, loopback127.0.0.1:55439의 **potata_launch_test_final**이다. 이전 개발 potata_dev 및 Supabase와 분리했다. 프로젝트 의존성/lockfile은 바꾸지 않았다. CI PostgreSQL16/Node22에서 실행한 결과가 아니다.

동시 동일key는 주문1개/차감1번, 다른payload 같은key는 승자1개, 계정별key격리, 마지막재고 과판매0, 중간line실패 전체rollback, 중복취소·중복만료·취소/만료경합 반환1회, 타사용자404·legacy/paid차단을 실DB로 검증했다. fixture 정리는 해당 임시 테스트 데이터만 수행했다.

최초 draft migration의 새 테이블 RLS 누락은 coverage 검사로 발견·수정했다. 초기에 만든 임시 DB를 reset하려던 명령은 Prisma 에이전트 보호 장치가 사용자 명시 동의를 요구하여 실행되지 않았다. reset/보호 장치 우회는 하지 않았고 그 DB를 보존했다. 별도 빈 final DB를 추가 생성해 최종 migration을 처음부터 검증했다.

## 남은 조건

- 운영 migration·backup/drift/복원·배포·smoke는 아직 수행하지 않았다. 새 컬럼을 쓰는 앱의 선배포 금지.
- 운영 TTL/작업secret 결정·설정, authenticated POST 주기 실행 scheduler·실패/backlog 알림은 미등록이다. 시각 도달만으로 자동 실행되는 것은 아니다.
- 결제 확정/실패·지연성공·환불/출고/청구서는 아직 미구현이다. 이 변경만으로 판매 출시 준비 완료가 아니다.
- 실제 iOS/Android 브라우저·실결제 QA는 이번 검사에 포함하지 않았다. UI는 component tests와 production build로 확인했다.
- 상세한 제한·운영 절차는 [운영 계약](../../docs/work-plans/order-reservation-operations.md), 다음 단계는 [판매 구현 계약](../../docs/work-plans/commerce-launch-contract.md).
