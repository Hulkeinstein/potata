# Prisma 7 전환·잔여 보안 수정 검증 — 2026-11-29

## 변경과 보안 결과

- 사용자 승인에 따라 prisma / @prisma/client / @prisma/adapter-pg를 7.10.1로 고정했다. 기존 Next 보안 업데이트·문서·테스트 변경은 보존했다.
- Prisma 6의 deepmerge-ts 7.x는 7.10.1에서 8.0.2로 교체됐다. 그러나 @prisma/config 7.10.1이 effect 3.20.0을 고정해 Effect advisory가 남았다. @prisma/config@7.10.1 경로에만 effect 3.22.5를 override했다. Effect 4로 올리거나 Prisma 6으로 다운그레이드하지 않았다.
- npm 공식 registry의 Prisma 7 최신 안정 버전을 확인했다. 8.0.0 rc는 사용하지 않았다. upstream Effect 수정 기준은 3.22.1이다.
- 최종 npm audit와 --omit=dev 모두 info/low/moderate/high/critical **0**, total **0**. 원본 audit-all.json/audit-production.json. 이는 감사 DB의 알려진 의존성 취약점 결과이며 앱 전체 보안 승인이나 향후 취약점 부재 보장이 아니다.

## 전환 영향과 대응

- 프로젝트를 ESM으로 명시하고 TS target ES2023으로 맞췄다. 기존 esnext/bundler 설정 유지.
- schema에서 URL/directUrl 설정만 제거했다. 29개 앱 모델·DB 객체·migration SQL은 변경하지 않았다. 기존 @prisma/client import를 유지하려고 Prisma 7에서 지원하는 prisma-client-js generator를 유지했다. 향후 이 generator의 제거 전에는 별도 전환이 필요하다.
- prisma.config.ts: dotenv로 .env.local→.env 로드, 셸/CI env 우선. CLI는 명시적 DIRECT_URL을 사용하고 앱 DATABASE_URL로 fallback하지 않는다. seed 경로도 이 config로 옮겼다.
- 런타임 lib/prisma.ts: DATABASE_URL의 pg adapter, 5초 connection timeout/5분 idle timeout/UTC 세션. 기존 singleton 재사용 유지. seed·상품 진단 스크립트도 adapter에 맞췄다.
- CI의 제거된 --from-url / --to-schema-datamodel 옵션을 --from-config-datasource / --to-schema로 교체했다. CI YAML을 수정했지만 원격 GitHub Actions를 실행한 것은 아니다.
- TLS 검증을 끄지 않았다. 운영 Supabase pooler·TLS CA·연결 수/timeout·서버리스 동시성은 실제 배포 환경에서 별도 확인해야 한다.

## 발견한 회귀와 해결

새 adapter로 첫 실DB 통합 32건 중 31건 PASS/1건 FAIL. Dubai timezone인 DB에서 raw SQL now()가 만드는 timestamp와 Date 바인딩 비교 차이로 만료 fixture 1500행이 삭제되지 않았다. pg 연결 세션을 UTC로 고정해 기존 만료 정리 테스트 3건 및 통합 전체 32건이 통과했다. DB 서버 전체 timezone 설정은 변경하지 않았다.

실패 시에도 자체 만료 fixture를 정리하도록 integration teardown을 보완했다. 첫 실패에서 남은 자신의 1500행만 식별 패턴으로 정리했고 기존 데이터와 섞지 않았다. 최종 전후 지문은 아래처럼 일치한다.

## 최종 검증

환경: macOS arm64, Node 26.13.0 / npm 11.20.0 / 기존 로컬 PostgreSQL 18.7. CI Node22/Linux/PostgreSQL16 결과는 아니다.

| 검사 | 결과 |
| --- | --- |
| Prisma generate / validate | PASS, Client 7.10.1 |
| 기존 로컬 migration status | 19개 up-to-date |
| 기존 DB schema diff | exit 0, No difference detected |
| TypeScript | PASS |
| 전체 Vitest | 165 files / 998 tests PASS, 10 files / 32 guarded skips |
| 추가 실DB 통합 전체 | 10 files / 32 tests PASS, skip 없음 |
| ESLint | 0 errors / 기존 warnings 3 |
| Production build | compile·타입·63/63 페이지 생성 PASS |
| Production localhost smoke | 7/7 PASS |
| 전체·production npm audit | 모두 0건 |

통합 범위: 장바구니·주문, 재고 동시성·조정 이력, 혜택 발급/원장, 관리자 일괄 상태·누락·이미지·재고 페이지 조회, 공유 rate-limit. 기존 전체 tests에서 guarded skip인 32건을 별도 순차 실행해 확인했다.

별도 빈 로컬 DB에 19개 migration 전체 deploy→status→schema diff와 db seed 명령 성공. 예시 상품 9개·옵션 0개(현재 seed의 계약)를 확인하고 자신이 만든 검증 DB만 정리했다. 기존 개발 DB에는 seed/reset/새 migration을 실행하지 않았다. empty-db-verification.json 참조.

기존 개발 DB의 public 30개 테이블에 대해 전후 행 수·정렬 JSON SHA256를 읽기 전용 snapshot으로 비교했다. 모든 테이블 동일, 상품 9/옵션 40 보존. data-preservation.json은 count/hash만 포함하며 원본 행·credential은 기록하지 않는다. 클라이언트 전환 전후 모델 schema 차이도 없다.

## 실행·제한

http://127.0.0.1:3000 에서 Prisma 7 production build 실행 유지. AUTH_TRUST_HOST=true는 이번 localhost 프로세스에만 지정했다. 이전 Next 보안 업데이트에서 확인한 설정으로, auth.ts나 운영 환경을 바꾸지 않았다.

운영 DB·외부 Storage·메일·유료 AI·실로그인/실기기 UI·배포는 수행하지 않았다. commit/push 없음. middleware convention·module.register deprecation 및 기존 lint warnings는 남아 있다.

## 근거

- [Prisma 공식 v7 전환 가이드](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7): adapter·config·ESM·CLI 옵션 요구사항.
- [Effect upstream advisory](https://github.com/Effect-TS/effect/security/advisories/GHSA-7589-6fvf-x4pw): <=3.22.0 영향, 3.22.1 수정. npm 감사의 severity 분류와 upstream 표시가 다를 수 있어 원본도 보존했다.
- [실행 계획](../../docs/work-plans/prisma7-upgrade-2026-11-29.md), 최종 tests/integration/build/lint/smoke/schema-parity 로그와 감사 JSON.
