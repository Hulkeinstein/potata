# 로컬 보안 업데이트 — 2026-11-29

## 결과

사용자가 최신 보안 상태 확인·로컬 갱신·테스트/빌드 검증을 승인했다. 기존 문서 변경과 Vitest 공백 경로 수정은 보존했다. commit/push/운영 배포는 수행하지 않았다.

| 항목 | 이전 | 적용 후 |
| --- | --- | --- |
| next | 16.3.6 | 16.4.6 (정확 버전 고정) |
| eslint-config-next | 16.3.1 | 16.4.6 (정확 버전 고정) |
| vitest / mocker 계열 | 4.1.9 | 4.1.12 (기존 허용 범위) |
| vite | 8.0.16 | 8.4.0 (기존 허용 범위) |
| npm audit 전체 | 21: moderate 10 / high 10 / critical 1 | 4 high, critical 0 |
| npm audit --omit=dev | 이번 변경 전 별도 실행하지 않음 | 4 high |

11월 8일 25건은 당시 감사 결과이며 이번 갱신 전 21건과 직접 동일한 수치가 아니다. advisory 철회·수정 및 registry 변화가 있을 수 있어 날짜별 원본을 구분한다.

## 최신 상태 대조·변경 범위

- 공식 [11월 보안 공지](https://nextjs.org/blog/november-2026-security-release)는 16.4.5를 수정 버전으로 안내한다. cache 경계·Edge cookie·image 최적화 등의 문제를 포함한다.
- [공식 16.4.6 릴리스](https://github.com/vercel/next.js/releases/tag/v16.4.6)는 이후 유지보수 수정이다. 11월 29일 npm registry에서 next/eslint-config-next latest=16.4.6과 React 19·ESLint 9 호환 범위를 재확인했다.
- 설치된 Next의 업그레이드 가이드를 읽은 뒤 두 직접 의존성을 고정했다. 이후 audit fix dry-run의 변경 목록을 확인하고 force 없이 기존 semver 범위 내 보안 수정을 적용했다. undici 7.30.2, source-map-js 1.2.4, js-yaml 4.3.2, brace-expansion 1.1.22 등 전이 의존성이 포함된다. 세부 변경은 package-changes.json·lockfile diff를 따른다.
- React/React DOM 19.2.3, Prisma/@prisma/client 6.19.3, Sharp 0.35.5는 유지했다. schema/migration/auth.ts/API 구조 변경 없음.

## 검증 환경·최종 결과

Node 26.13.0 / npm 11.20.0 / macOS arm64. CI Node 22/Linux에서 실행한 결과는 아니다.

- 기존 state/local-db PostgreSQL 18 데이터 디렉터리를 유지하고 삭제된 임시 실행 도구를 PostgreSQL 18.7 버전으로 복구했다. loopback 55432/potata_dev만 사용했다. 새 migration·seed·데이터 초기화는 하지 않았다.
- Next typegen 및 tsc --noEmit PASS.
- 전체 tests: 165 files / 998 tests PASS, 10 files / 32 tests guarded skip.
- 로컬 DB 통합: 관리자 재고·일괄 상태·설명 누락·사진 저장·rate-limit 5 files / 21 tests PASS. 순차 실행, 자체 fixture 정리와 기존 상품/옵션 지문 보존 assertion 통과.
- ESLint: 0 errors / 기존 warnings 3.
- Production build: Next 16.4.6 compile·TypeScript·63/63 페이지 생성 PASS.
- production 서버로 HTTP smoke 7/7 PASS: 홈 보안 헤더, Shop, DB health, auth providers, cart 401, admin/mypage 307.
- 로그인 E2E·실메일·외부 업로드·유료 AI·실기기 UI는 이번 범위 밖이다. 기존 middleware→proxy 및 Node module.register deprecation 안내는 남아 있다.

## 발견한 호환성 문제와 처리

1. Node 26 내장 localStorage가 Vitest의 window alias에 남아 첫 전체 테스트 45건이 실패했다. Vitest가 제공하는 실제 jsdom 인스턴스에서 local/sessionStorage를 test/setup.ts로 명시적으로 연결한 뒤 전체 998건을 재통과했다. node 환경 통합 suite는 해당 setup을 건너뛰며 최종 21건도 재확인했다.
2. 새 ESLint의 set-state-in-effect 분석이 기존 API 로딩·object URL 동기화·OAuth callback UI 반영 7곳을 오류로 보고했다. 동작 변경 없이 해당 위치에 용도를 설명하는 좁은 예외 주석을 추가했다. 전역 rule을 끄거나 경고로 낮추지 않았다. 이 작업은 기존 effect 설계의 성능 개선을 수행한 것이 아니다.
3. 로컬 next start의 첫 smoke는 Auth.js UntrustedHost로 provider 500(6/7)이었다. 앱 인증 코드 대신 이번 localhost 실행 프로세스에만 AUTH_TRUST_HOST=true를 지정하고 재시작해 최종 7/7을 확인했다. 운영 설정을 변경한 것이 아니다.

## 남은 보안 작업

현재 4 high는 prisma → @prisma/config → deepmerge-ts / effect 경로의 전파 집계다. 실제 근본 advisory는 재귀 객체 병합 stack exhaustion과 Effect TemplateLiteral regex ReDoS다. production audit에도 optional peer/설치 그래프 때문에 포함되므로 dev-only라고 단정하지 않는다. 앱 요청에서 해당 CLI 경로까지의 악용 재현은 수행하지 않았다.

npm은 Prisma 7.10.1 major 전환을 수정 경로로 제안한다. 이번에는 기존 계획대로 Prisma 6을 유지하며 force/임의 major override를 사용하지 않았다. 별도 Prisma 7 호환성 계획에서 generator·config·클라이언트·DB 접근·배포 절차를 함께 검증해야 한다. 따라서 취약점 0건 또는 운영 안전 완료를 주장하지 않는다.

## 실행 상태

로컬 production 앱: http://127.0.0.1:3000 (AUTH_TRUST_HOST=true를 이 프로세스에만 설정).
기존 로컬 DB도 실행 중이다. 재실행 시 포트를 먼저 확인하고 이미 실행 중이면 중복 실행하지 않는다. 임시 DB 도구는 여전히 /private/tmp/potata-tools에 있어 정리 시 복구가 필요하다.
