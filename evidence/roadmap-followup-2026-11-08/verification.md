# 로드맵 후속 조사·실DB 검증 — 2026-11-08

## 실행 범위

main 5318ca5 + 기존 공백 경로 Vitest 수정·문서 변경 상태. 새 localhost potata_dev만 사용했다. 상품별 설명 유무·URL 등록·실측·옵션 수를 SELECT로 조회해 local-catalog.json에 저장했다. 개인 정보·secret은 포함하지 않는다. 운영 조회·쓰기, 실제 상품 수정·외부 업로드·유료 호출은 하지 않았다.

## 실제 DB 통합테스트

RUN_INTEGRATION=1, localhost:55432/potata_dev, 로컬 전용 테스트 secret을 사용했다. 다섯 suite는 순차 실행했다.

- lib/admin-inventory.integration.test.ts: 7/7 PASS.
- lib/admin-product-status.integration.test.ts: 4/4 PASS.
- lib/admin-product-catalog.quality.integration.test.ts: 5/5 PASS.
- lib/admin-product-image.integration.test.ts: 2/2 PASS.
- lib/rate-limit.integration.test.ts: 3/3 PASS.
- 합계 5 files/21 tests PASS, skip 없음. 상품 suite의 기존 데이터 지문 비교·자체 fixture 정리 assertion 통과. 이후 조회 9상품/40옵션 확인.

사진 테스트는 DB 저장 계약 검증이며 외부 Storage 업로드가 아니다. 실기기·인증 브라우저 QA를 수행한 것으로 해석하지 않는다. 전체 998 unit tests와 build는 앞선 로컬 검증 기록이며 이번에는 위 추가 통합검증을 실행했다.

## npm 감사 결과

- 전체: 25 package nodes (low 4/moderate 11/high 9/critical 1).
- --omit=dev: 9 package nodes (low 4/high 4/critical 1).
- audit-all.json, audit-production.json을 원본으로 저장했다. advisory 수와 package node 수는 다르며 상위 패키지까지 전파 집계된다.
- production 결과에 prisma CLI가 남는 것은 @prisma/client의 optional peer 경로도 있기 때문이다. production audit 목록 자체가 앱 요청에서 실행된다는 증거는 아니다.

| 경로 | 코드·설정 대조 | 판단과 다음 조치 |
| --- | --- | --- |
| next 16.3.6 / critical | Next Image remotePatterns 사용. Cache Components 설정·use cache/use server directive는 앱/컴포넌트/lib/config 검색에서 미발견 | 버전상 대상. 아래 두 critical 조건은 구분하고 Next 16.4.5 변경을 우선 제안 |
| Image Optimization SVG RCE | Next 컨텍스트 createRequire로 해석한 sharp는 0.35.5 | 공식 workaround의 sharp>=0.35.5에 부합하는 로컬 상태. glibc Linux 조건·배포 artifact는 별도. 운영도 완화됐다고 단정하지 않음 |
| typed arrays use cache RCE | 해당 directive/Cache Components 설정 미발견, 기존 unstable_cache는 별도 API | 해당 앱 조건이 소스에서 확인되지 않음. 전체 배포 취약점 부재 증명은 아니며 공식 안내는 업그레이드 권고 |
| prisma→@prisma/config→deepmerge-ts 7.1.5 / high | CLI config 경로, 앱은 @prisma/client 사용; 직접 deepmerge-ts import 미발견 | 원격 요청이 재귀 객체를 CLI에 전달하는 경로는 확인되지 않음. audit 제안 Prisma 7.10.1은 major이므로 별도 migration/호환 계획 |
| source-map-js 1.2.1 / high | npm explain상 css-tree·postcss·@tailwindcss/node 경로. 앱 직접 import 없음 | 빌드·CSS/메일 의존성 경로 추가 분석, 임의 source map 입력 도달성 미입증 |
| React Email→html-to-text→deepmerge 4.3.1 / low | 고정 VerificationEmail 템플릿에 name/code 전달; render 설정으로 사용자 객체를 직접 전달하지 않음 | 라이브러리 전체 흐름을 증명한 것은 아님. audit상 fixAvailable=false, upstream 수정·호환성 별도 검토 |
| Vite/Vitest·ESLint·undici·zod 등 | 개발 의존성 트리 포함, --omit=dev에는 위 9개만 남음 | 서버가 외부에 열리는 조건과 도구 입력 경로를 따로 검토. dev라고 무해 판정하지 않음 |

## 공식 자료 대조

- [Next upstream SVG advisory](https://github.com/vercel/next.js/security/advisories/GHSA-2464-fhr4-w9xw): glibc Linux의 이미지 최적화 조건, sharp>=0.35.5 완화, Next 16.4.1 수정.
- [Next upstream use cache advisory](https://github.com/vercel/next.js/security/advisories/GHSA-673q-mjm6-r5xr): Cache Components에서 여러 typed arrays를 반환하는 use cache 함수 조건, Next 16.4.1 수정 및 업데이트 권고.
- [DeepmergeTS advisory](https://github.com/advisories/GHSA-ggr8-5vv4-36mx): 재귀 객체 병합의 stack exhaustion, 8.0.0 수정.
- npm 공식 registry 응답에서 Next/eslint-config-next latest 16.4.5를 확인했다. 현재 React 19는 확인한 Next 16.4.1 peer range에 포함되며 16.4.5의 실제 설치·회귀 검증은 아직 수행하지 않았다.

이 기록은 영향 분류와 수정 계획이며 취약점 악용 재현·침해 진단·운영 안전 승인이 아니다. package.json/lockfile은 변경하지 않았다. 변경 범위와 승인 조건은 [실행 계획](../../docs/work-plans/launch-readiness-followup-2026-11-08.md)에 있다.
