# 재고 DB 페이지 조회 구현 증거

## 범위

- 기존 목록 함수에서 활성 상품·검색·재고 필터를 Prisma where로 이동했다.
- 같은 where의 findMany(skip/take 25)와 count를 RepeatableRead 읽기 transaction으로 실행한다.
- 기존 stock/updatedAt 정렬 뒤 id 오름차순으로 동률을 고정했다.
- 화면 입력·요약·페이지 링크는 공통 parser 결과를 사용한다.
- 조정 패널, 이력, write API/service, schema, dependencies는 변경하지 않았다.

## TDD / 자동 검증

- RED: 집중 테스트 9 failed / 8 passed. DB 필터·count·페이지 조회와 엄격한 page parsing 및 화면 정규화 요구가 실패했다.
- GREEN: 5 files / 23 tests PASS. 기존 panel/history 및 page 계약 회귀 포함.
- 초기 sandbox 임시 파일 rename EPERM은 테스트가 시작되기 전 발생했고 동일 명령 승인 실행으로 해결했다.
- `npx tsc --noEmit`: exit 0.
- 변경한 재고 관련 7개 파일 ESLint: exit 0, 출력 없음.
- `git diff --check`: exit 0. 기존 ADR 및 수정 파일의 CRLF 안내만 있음.

## 실제 로컬 DB

- `RUN_INTEGRATION=1` + `.env.local`로 localhost/127.0.0.1의 potata_dev만 허용.
- 7/7 PASS. 30개 동률 옵션의 두 페이지, 0/1/3/4 재고와 수동 품절 조합, 비활성 상품 제외, 브랜드/이름 대소문자 검색, 범위 밖 페이지를 검증했다.
- 임의 고유 브랜드의 자체 fixture 3개 상품만 생성·삭제했다. 기존 상품·옵션·조정 원장에는 쓰지 않았다.
- before/after 원본 전체 Product/Variant fingerprint 일치 assertion 통과.
- 최종 읽기: Product 9 / ProductVariant 40.
- 전체 SHA256: `d46ee65aa1204ca25a17c58d5f48c17f4681f774120298f5c3a1ae26a68b5694` — 부모 baseline과 동일.
- 리뷰 반영: 초기 URL guard 거부 시 baseline이 없으면 teardown fingerprint 조회도 건너뛴다.
- 가짜 `nonlocal.invalid` URL guard 확인: 예상된 local-only 오류 하나로 즉시 거부, 7개 test skipped, DB 연결 오류나 teardown 조회 오류 없음. 이 명령의 exit 1은 의도된 거부 증거다.

## 크기 / 경계

공백 및 단일 행 주석 제외 pure LOC: 목록 source 28, page source 26, parser test 18, read test 28, integration test 77, render test 29. 모두 250 미만.

부모가 실제 관리자 desktop/mobile 브라우저, 전체 회귀 및 production build를 담당한다. 이 문서는 구현 담당자의 실행 결과이며 해당 부모 검증을 대신 주장하지 않는다. 기존 dev server를 중단하지 않았다. commit/push/deploy 및 운영 DB 변경 없음.
