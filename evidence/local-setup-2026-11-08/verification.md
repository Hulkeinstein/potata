# 새 컴퓨터 로컬 실행·검증 — 2026-11-08

## 기준과 환경

- main `5318ca5` 체크아웃과 아래 Vitest alias 수정 상태에서 실행했다. 이후 문서 최신화는 별도이며 commit/push/deploy를 수행하지 않았다.
- Node.js 24.22.1(앱 번들), 임시 npm 11.6.2로 `npm ci` 실행. package.json·lockfile 버전은 변경하지 않았다. CI 기준은 Node 22/PostgreSQL 16으로 로컬과 동일하지 않다.
- `embedded-postgres` 도구를 프로젝트 의존성 대신 `/private/tmp/potata-tools`에 설치했다. PostgreSQL 18.6, loopback `127.0.0.1:55432/potata_dev`, Git 제외 `state/local-db`를 사용한다.
- 신규 개발 DB에 기존 migration 19개 적용 성공. 저장소 seed의 상품 9개를 생성한 뒤 개발용 옵션 40개·각 재고 5를 별도 준비했다. seed 자체는 옵션을 생성하지 않는다.
- 기존 개발 DB 복원이나 운영 데이터 복제가 아니다. 운영 DB·Storage·외부 서비스 설정을 변경하지 않았다. 과거 운영 9상품/40옵션 기록과 같은 수치여도 데이터 동일성을 뜻하지 않는다.
- `.env.local`에 로컬 DB·생성한 인증 secret·메일 preview 설정을 준비했다. 비밀값·계정 credential은 이 문서에 기록하지 않는다. Google/실메일/Storage/Replicate 키는 미설정이다.

## 실행과 결과

| 검사 | 결과 | 범위 |
| --- | --- | --- |
| 설치·Prisma generate | PASS | lockfile 기준 548 packages 추가, Prisma Client 6.19.3 생성 |
| Next typegen / tsc --noEmit | PASS | 새 checkout의 route type 생성 후 타입 검사 |
| 전체 Vitest | 165 files / 998 tests PASS | 10 files / 32 tests skipped; guarded 통합테스트 전체 실행은 아님 |
| ESLint | 0 errors / 3 warnings | `_req`, ProductTagPicker의 unused disable, NextAuth unused import |
| Production build | PASS / 63 of 63 생성 | 로컬 DB 사용, 기존 middleware convention 안내 |
| HTTP smoke | 7/7 PASS | 홈·보안 헤더, Shop, DB health, provider 조회, cart 401, admin/mypage 307 |
| 빌드 후 재확인 | PASS | health `{ok:true,db:"ok"}`, Home 200 |

개발 서버는 `http://127.0.0.1:3000`에서 실행했고 브라우저 열기 명령을 수행했다. 실제 화면을 시각 검사한 결과는 아니다. 로그인 E2E·실메일·업로드·게시/주문 mutation·유료 AI·물리 Safari/Android 검증은 이번에 하지 않았다. provider 조회 성공은 Google callback 검증을 뜻하지 않는다. 기존 기능별 실DB·브라우저 검증은 각 과거 evidence 문서의 날짜·범위를 따른다.

## 공백 경로 회귀 수정

첫 전체 Vitest는 163 files/990 tests PASS, 4 suites fail, 8 files/25 tests skip이었다. `vitest.config.mts`에서 `new URL(...).pathname`이 `Wonjin Dev`의 공백을 `%20`으로 반환해 `server-only` stub 경로를 찾지 못했다. `fileURLToPath(new URL(...))`로 변경하고 전체 재실행해 위 998 tests PASS를 확인했다. 이는 현재 미커밋 변경이며 제품 로직·의존성 버전은 바꾸지 않았다.

## 추가 발견 사항

- npm ci 감사: 25건(low 4/moderate 11/high 9/critical 1). 설치 시점의 요약이며 개별 advisory·런타임 도달성·실제 악용 가능성은 분석하지 않았다. 자동 audit fix나 dependency 갱신은 하지 않았다.
- 주문 API·checkout·cart는 배송비 AED 3,000, 무료 배송 기준 AED 50,000 초과를 사용한다. formatPrice는 AED 원값을 표시하며 번역 문구도 같은 기준이다. 판매 정책·의도 확인이 필요하고 임의 정정은 하지 않았다.
- README·세션 안내의 baseline/배포 대기와 오래된 테스트 수치, 로드맵의 이미지 교체 보류·누락 관리자 개선을 발견했다. 후속 문서 최신화에서 현재/과거 상태를 구분해 정리한다.

## 재시작과 보존

이 컴퓨터의 Git 제외 도구:

```bash
# 프로젝트 루트, 각각 별도 터미널; 이미 실행 중이면 중복 실행하지 않음
./state/start-local-db.sh
./state/start-local-app.sh
```

DB 파일은 `state/local-db`, DB 실행 도구는 `/private/tmp/potata-tools`, Node는 이 컴퓨터의 앱 번들 경로를 참조한다. 임시 도구 폴더가 정리되거나 다른 컴퓨터로 옮기면 재설치·경로 조정이 필요하다. 이 스크립트와 `.env.local`·DB는 Git으로 전달되지 않는다. 일반 설치 절차는 README를 따른다. 운영 DB seed·baseline 재등록·11월 3일 삭제 재실행의 근거로 사용하지 않는다.
