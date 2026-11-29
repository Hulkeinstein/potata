# 로드맵 후속 실행 — 2026-11-08

## 완료한 준비·검증

- 새 로컬 seed 9상품의 콘텐츠 누락·옵션 현황을 읽기 전용으로 조사했다. 전 상품 descriptionKo/descriptionEn 미입력, legacy 설명 존재, 대표 URL 존재, 실측 sizeGuide 없음. 8상품은 외부 이미지 URL이고 사용 권한·접근성은 확인하지 않았다. 로컬 옵션 40개/재고 200은 시연 데이터이며 실제 재고가 아니다.
- 새 상품 입력에 필요한 원본·사용 권한·가격·실재고 자료 위치를 사용자에게 요청했다. 기존 seed를 실제 판매 사실로 인정하거나 임의 상품 복제로 수량을 늘리지 않는다.
- 관리자 재고 조회 7건, 일괄 상태 4건, 콘텐츠 누락 5건, 사진 저장 2건, 공유 rate-limit 3건: 실제 localhost DB 통합테스트 총 5 files/21 tests PASS. `--maxWorkers=1 --no-file-parallelism`으로 순차 실행했다. fixture 정리와 기존 상품/옵션 지문 비교는 해당 suite의 teardown assertion으로 통과했다.
- npm audit 전체/production 구분 분석 및 Next 공식 advisory 대조 완료. 아래 보안 유지보수 계획으로 연결한다.

## 콘텐츠 입력에 필요한 자료

상품별로 다음 사실을 받아 기존 관리자에서 입력한다.

| 항목 | 필요한 자료 | 현재 대기 |
| --- | --- | --- |
| 식별·분류 | 상품명, 브랜드, 실제 모델/품번, 카테고리 | 새 상품 원본 |
| 사진 | 원본 위치·사용 허가 근거·대표/상세 순서 | 권한 확인 |
| 설명 | 사실 확인된 소재·구성·핏·관리법과 한/영 문안 | 권위 있는 원문 |
| 가격 | 확정 AED 판매가, 실제 원가/할인 정책 | 판매 정책 |
| 옵션·재고 | 색상/사이즈별 실제 판매 가능 수량 | 실재고 |
| 실측 | 상품별 cm 치수와 측정 기준 | 없으면 Size Guide 숨김 유지 |

기존 로컬 상품 조사: [local-catalog.json](../../evidence/roadmap-followup-2026-11-08/local-catalog.json). 운영 카탈로그와 동일하다고 단정하지 않는다. 자료 수신 후 1상품 등록·상세/검색/For You·언어/옵션 검증 → 확인된 나머지 상품 입력 순서로 진행한다. 운영 쓰기·외부 업로드 대상은 별도로 확정한다.

## 남은 QA 실행표

| 시나리오 | 현재 근거 | 남은 조건·완료 기준 |
| --- | --- | --- |
| 관리자 조회·상태·누락·사진 DB | 이번 통합 18건 PASS | 실제 업로드/UI 전체를 대체하지 않음 |
| 공유 요청 제한 | 이번 실제 DB 3건 PASS | 운영 env·여러 운영 인스턴스 검증은 별도 |
| 로그인 상태 찜 | 기존 자동/Chromium 일부 | 개발 계정으로 토글·새로고침·상세/For You 왕복·다른 계정 격리 |
| OOTD 초안 | 기존 갱신 보호 자동테스트 | 개발 계정·업로드 설정 후 작성 도중 갱신·왕복·완료/취소 확인 |
| 실기기 Safari/Android | 기존 Chromium 증거만 있음 | 실제 기기에서 탐색·옵션·Footer·몰입 보기·입력 유지 확인 |
| 메일/OAuth/Storage/AI | 이번 키 미설정 | 대상·키 확보 후 각 흐름 검증, 유료 AI는 비용 범위 확정 |

## 11월 29일 승인 후 실행

사용자 승인으로 최신 안정 Next/eslint-config-next 16.4.6과 기존 범위 내 보안 수정을 적용하고 전체 테스트·통합·lint·빌드·production smoke를 통과했다. 이전 16.4.5 제안은 아래에 당시 계획으로 보존한다. 잔여 Prisma 경로 high 4건과 환경별 제한은 [최신 검증](../../evidence/security-update-2026-11-29/verification.md)을 따른다. 이 로컬 갱신에 대한 승인 대기는 해소됐으며 운영 배포와 Prisma major 전환은 포함하지 않았다.

## 보안 유지보수 제안 — 11월 8일 당시 계획

[CLAUDE.md](../../CLAUDE.md)는 `package.json 의존성 추가/버전 변경`을 Ask First로 지정한다. 이번 지시로 자료 조사·검증은 진행했으며 의존성 변경 전에는 다음 구체적 범위를 확인한다.

1. Next.js 16.3.6 → 16.4.5, eslint-config-next 16.3.1 → 16.4.5를 함께 갱신한다. npm 공식 registry에서 두 16.4.5 배포를 확인했다. 공식 critical advisory 수정 기준은 16.4.1이며 최신 동일 major를 제안한다.
2. 같은 작업에서 Prisma major 전환·React 변경·schema/migration/auth/API 구조 변경은 포함하지 않는다. npm audit fix --force나 ESLint 15 계열로의 자동 다운그레이드를 사용하지 않는다.
3. 승인 후 설치된 Next 로컬 가이드를 읽고 diff 확인, typegen·TypeScript·lint·전체 tests·필요한 위 통합 21건·DB build·local smoke를 검증한다. 실패하면 원인과 변경 범위를 재평가한다.
4. production audit를 다시 비교하고 잔여 transitive·개발 의존성은 별도 변경 묶음으로 계획한다. 이번 계획이 모든 25건 해소를 보장하지 않는다.
5. 로컬 변경·검증까지이며 운영 DB·push·배포는 포함하지 않는다.

분석 근거와 적용 조건: [검증·감사 기록](../../evidence/roadmap-followup-2026-11-08/verification.md).

## Prisma 7 후속 상태 — 2026-11-29

별도 사용자 승인으로 Prisma 7.10.1 전환과 Effect 수정 override를 완료해 남은 감사 4건을 해소했다. 전체/production 감사 0건, 전체 tests/DB 통합/빌드/smoke PASS. 최신 기준은 [전환 검증](../../evidence/prisma7-upgrade-2026-11-29/verification.md)을 따른다. 위 Prisma major 보류 설명은 이전 작업 당시 경계이며 현재 미완료 상태가 아니다.
