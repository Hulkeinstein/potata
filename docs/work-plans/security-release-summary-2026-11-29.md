# 로컬 보안 업데이트 커밋 요약 — 2026-11-29

## 문제와 결과

기존 Next.js 16.3.6과 Prisma 6.19.3 및 전이 의존성의 알려진 취약점을 해소했다. 첫 갱신은 전체 감사 21건에서 Prisma 경로 high 4건까지 줄였고, 후속 Prisma 7 전환 후 전체·production 감사가 모두 0건이 됐다. 이 커밋은 로컬 검증 완료 상태를 저장하며 운영 배포를 의미하지 않는다.

## 포함 변경

- Next.js/eslint-config-next 16.4.6, 허용 semver 범위의 Vitest/Vite·전이 보안 수정과 lockfile.
- Prisma/Client/adapter-pg 7.10.1, config 경로 Effect 3.22.5 scoped override. 모델과 기존 migration SQL은 유지.
- prisma.config.ts에서 CLI DIRECT_URL·seed 설정, runtime DATABASE_URL pg adapter, 명시적 timeout·UTC 세션, ESM/TS 및 CI diff 명령 전환.
- 공백 경로 Vitest alias 수정, Node26/jsdom storage 분리, 기존 외부 동기화 effect의 국소 lint 예외. rate-limit 실패 fixture teardown 보완.
- 로드맵/README/세션 안내/인계/ADR 상태 최신화와 날짜별 검증 근거. 과거 기록을 현재 운영 실시간 확인으로 확대하지 않음.

## 최종 검증

| 검증 | 결과 |
| --- | --- |
| npm audit 전체 / --omit=dev | 각각 0건 |
| 기본 전체 tests | 165 files / 998 tests PASS, 10 files / 32 guarded skips |
| 별도 실제 DB 통합 전체 | 10 files / 32 tests PASS |
| typegen·TypeScript | PASS |
| lint | 0 errors / 기존 warnings 3 |
| production build | compile·타입·63/63 페이지 생성 PASS |
| production localhost HTTP smoke | 7/7 PASS |
| Prisma validate / status / parity | PASS / 19개 최신 / 차이 없음 |
| 빈 격리 로컬 DB migration·seed | 19개 deploy·parity·seed PASS, 자기 fixture DB 정리 |
| 기존 local DB 보존 | public 30개 테이블 count/hash 전후 동일, 9상품/40옵션 |

실행 환경은 macOS arm64 / Node26 / PostgreSQL18.7이다. 변경된 CI Node22/Linux/PostgreSQL16은 원격에서 아직 실행하지 않았다. 커밋 준비 시에는 최종 코드의 기존 검증 결과를 정리했으며 동일 검사를 불필요하게 재실행하지 않았다. 문서 링크·JSON 형식·git diff --check와 commit 대상 credential 패턴 검사를 수행했다.

## 남은 경계

운영 DB·실메일·Storage·유료 AI·실로그인·실기기 UI·운영 배포는 이번 범위 밖이다. 운영 TLS/pooler·서버리스 연결 수는 별도 검증이 필요하다. Prisma 7의 지원되는 prisma-client-js generator를 이번에는 유지했으며 향후 제거 전에 교체해야 한다. Effect override는 upstream Prisma config의 고정 버전이 수정되면 검토·제거한다.

.env.local·로컬 DB/백업·state 도구·패키지 캐시는 제외한다. evidence의 최종 검증 로그는 의도적으로 포함하되 개인 컴퓨터의 절대 프로젝트 경로는 <project-root>로 정규화했다. JSON package 변경 목록의 로컬 경로도 같은 방식으로 정규화했다. 로그의 진행 표시용 공백·빈 끝줄도 정리했다. 원본 DB 행·비밀값은 포함하지 않는다.

## 상세 근거

- [최종 Prisma 7 검증](../../evidence/prisma7-upgrade-2026-11-29/verification.md)
- [첫 Next 보안 갱신 검증](../../evidence/security-update-2026-11-29/verification.md)
- [Prisma 전환 계획](prisma7-upgrade-2026-11-29.md)
- [최신 로드맵](roadmap.md)

## 후속 원격 CI·운영 결과

PR #70은 main `f95c1db`로 병합됐고 원격 CI(Node22/Linux/PostgreSQL16)는 tests 1004 PASS·26 guarded skips 및 build 54페이지 생성으로 통과했다. 위 로컬 검증의 환경·수치와 구분한다.

운영에서 tenant/user not found 오류와 Supabase 복원 중 오프라인 상태를 확인했다. 코드·환경변수 변경 없이 복원 후 DB 연결이 회복됐다. 사용자 인증 후 최신 main을 Production에 재배포했고 새 배포 `dpl_A6ZHigva3dvc5ncyTtryL8RXGE3K`의 Ready / Current 및 운영 도메인 할당을 확인했다. 21:25 Asia/Dubai 배포 후 smoke 7/7·DB health 200이다. [복구·재배포 증빙](../../evidence/production-smoke-2026-11-29/recovery.md)을 따른다. 실로그인·주문·외부 연동 전체 QA는 미실행이다.

후속 PR #71 main `cf84aa6`의 운영 배포도 완료됐다. Vercel 상세에서 Ready / Latest / Production / Current와 `potata.vercel.app` 도메인 할당을 직접 대조했고 운영 smoke 7/7·DB health 200을 재확인했다. [최종 배포·도메인 증빙](../../evidence/production-main-cf84aa6-2026-11-29/verification.md)을 따른다.
