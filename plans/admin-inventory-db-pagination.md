# 재고 목록 DB 필터와 페이지 조회

## 목표 / 범위

2026-10-20 사용자 승인: DB에서 필요한 재고목록만 조회하도록 개선, 기존 저재고/품절 필터와 조정 이력 유지, 실제 수량과 기존 데이터 보존 및 테스트. 예상5~9파일, 난이도 중간, 복잡도 medium. 계획과 실행 함께 승인. TDD/Vitest, 기존 Next/Prisma/npm/ESLint 유지.

## 탐색 / Metis

- lib/admin-inventory.ts는 현재 활성상품 옵션 전체findMany→JSfilter→slice. parser/DTO/화면/조정패널은 이미 존재하므로 새API/목록페이지/이력기능을 만들지 않는다.
- Metis: 저재고는 수동품절도 포함, 일반품절은 수동품절 제외라는 기존의도 유지. UIrawquery와 실제파싱값 불일치를 같이 바로잡는다.
- 설치된 Prisma6 타입의 array transaction RepeatableRead 지원 확인. 목록/전체수를 같은where+snapshot에서 조회한다.

## 확정 계약

- 활성 상품만. 검색은 상품명 OR 브랜드 contains insensitive. 기존 product select{id,name,brand,imageUrl}와 variant반환shape 유지.
- filter all:{}; low-stock:{stock:{gte:1,lte:3}}(manual무관); sold-out:{stock:0,isManuallySoldOut:false}; manual-sold-out:{isManuallySoldOut:true}(수량무관). typed exhaustive mapping으로where조합.
- DB findMany skip=(page-1)*25, take25, count는 정확히동일where. 기존 stockasc/updatedAtdesc 뒤 idasc로동률순서고정. 반환옵션에 대한JSfilter/slice나전체재고읽기 금지. N+1/history eager조회 금지.
- 두read를 RepeatableRead transaction에서 실행하고 query오류는 기존관리자오류경계로전파. 실패를0건으로숨기지 않는다. 읽기transaction만, write없음.
- page는 trim후10진정수숫자문자열과 safeinteger양수만허용, 유효값10000상한(clamp), invalid1. 큰/소수/NaN/Infinity/숫자뒤문자/지수표기에서 overflow없는skip. pageSize기존25고정. 유효하지만 결과밖인page는 기존처럼빈목록, count유지. 새clamp-to-last/redirect없음.
- 검색trim/max100, invalidfilterall 기존계약유지. 화면default/summary/pageHref는 동일parsed결과 사용해 실제조건과일치. 검색form조건적용은첫page, 페이지이동은q/filter유지. 기존navigation/썸네일/조정패널연결유지.
- AdminInventoryAdjustmentPanel, 조정API/service, history lazy/cursor/더보기, 멱등성·권한·write경로 변경금지. 기존재고·수동품절·가격·상품상태·설명·사진·원장 변경금지.
- schema/migration/index/dependencies/운영DB/외부Storage/commit/push/배포 제외. DB정렬/count의전체scan제거·상수시간·정량성능향상은주장하지않음. 이개선은반환량/서버메모리/페이지조회범위를제한한다.

## TODOs

- [x] 1. 기존 조회/parser DB페이지화 + 실패우선 테스트
  - 참조: lib/admin-inventory.ts/test, lib/admin-product-catalog.ts의DB페이지패턴, Prisma생성타입.
  - QA: 필터4종where/검색AND/동일count/skip-take25/idtiebreak/RepeatableRead/오류전파. 페이지2,경계값,malformedpage,긴검색·invalidfilter 테스트.
- [x] 2. 화면에 파싱결과 일관연결 + 페이지/패널 회귀
  - 참조: app/admin/inventory/page.tsx/test, AdminInventoryAdjustmentPanel.test.tsx.
  - QA: 입력·요약·link검색100자/필터정규화일치, 다음/이전qfilter유지, thumbnail/serializableprops 유지, 이력조회lazy/더보기/실패안내 기존tests통과. 기존수량조정 submit 변경없음.
- [x] 3. 실제 DB/브라우저 및 전체검증·기록
  - localhost/potata_dev guard 실DB테스트: disposable상품+26개이상 동률옵션, stock0/1/3/4/manualtruefalse/inactive/namebrandsearch, page1/2중복누락없음, count/결과필터일치, 원본상품/옵션SHA전후동일. fixture만정리, 기존원장쓰기없음.
  - 실제관리자UI 전체40옵션 page1/2,검색/필터 빈상태, 이력보기→빈/실제결과확인; 절대 조정기록버튼실행금지. desktop/mobile390x844 overflow검증.
  - focused/fulltests,tsc,sourceeslint,productionbuild,diffcheck. source250pureLOC이하. evidence/admin-inventory-db-pagination/verification.md에 실제/미실행 구분. 기존dev43418유지(Next16 .next/dev 분리지원), 서버내리지않음.

## 실행 전략 / 경계

1→2→3 단일구현소유자(공유파일충돌방지). 부모는계획·실제UI·최종검토. programming/start-work/review스킬사용. 기존dirtyADR/roadmap/temp보존. 작업량소규모 DBread개선으로새도메인분리/광범위refactor제외.

## Final Verification Wave

- [x] F1. Goal/제약검토
- [x] F2. Code검토
- [x] F3. Security검토
- [x] F4. 실제QA
- [x] F5. 기존맥락검토

완료증거: evidence/admin-inventory-db-pagination/verification.md. 실제DB7/7·전체998tests·63pagebuild PASS, 실제관리자40옵션25+15/필터/검색/이력조회/mobile검증. 기존9상품40옵션지문동일,fixture정리완료. 조회성능정량benchmark/index변경없음.

## 완료 기준

옵션목록이 DB에서25개씩조회되고 기존필터/shape/이력동작유지. 실제기존데이터지문불변, 실패·실DB·UI·자동회귀증거기록. commit/push/deploy는후속승인전제외.
