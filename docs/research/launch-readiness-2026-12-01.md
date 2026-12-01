# Potata 출시 준비 딥리서치 — 2026-12-01

## 1. 결론과 조사 범위

**실제 판매 출시는 아직 불가하다. 운영 배포가 정상이라는 것과 판매 준비 완료는 다르다.** 재고만 입력해도 끝나지 않는다. 현재 주문은 결제 전 PENDING 생성과 재고 차감까지만 구현되어 있다. 배송주소, 결제 확정, 예약 만료/취소 반환, 출고·환불, 판매 법무·세무 계약이 남아 있다.

조사 기준은 main `8ed2a6d`, 저장소 코드·로드맵·2026-11-29~30 검증 증빙과 2026-12-01 열람한 공식 외부 자료다. 이번 조사는 운영 설정/비밀값을 새로 조회하지 않았다. 재고·플랜·외부 계정 상태는 마지막 확인 시점을 표시하며 법률 적용은 사업자 관할·거래 구조에 따라 별도 확인한다. 코드·운영 데이터·설정 변경, 유료 서비스 구매, 메일 발송, 실제 주문은 하지 않았다. 이 문서는 조사 결과이며 출시 승인이나 법률·세무 적합성 판정이 아니다.

### 출시를 먼저 두 가지로 정의해야 한다

| 범위 | 허용 기능 | 출시 전 조건 |
| --- | --- | --- |
| A. 비거래 베타 | 탐색·계정·선택한 소셜 기능, 판매/실결제 없음 | 법률/개인정보·가입/메일·서비스 플랜·업로드 안전·운영 대응 확인. 주문 POST/재고 차감을 닫거나 격리해야 한다. 비상업적 베타라고 이름 붙이는 것만으로 Hobby 이용이 허용되는 것은 아니다 |
| B. 최소 판매 MVP | 제한된 실제 SKU, 주문·결제·배송·고객 대응 | A의 조건 + 실재고/상품 권리 + 배송주소 + 결제/주문 상태 + 미결제/취소/환불 재고 + 청구서/세금 + 출고/반품 운영 + 실거래 검증 |

AI·포인트·쿠폰·소셜 전체가 있어야 판매 가능한 것은 아니다. 검증되지 않은 기능을 실제로 비활성화하거나 숨기고 최소 범위를 출시할 수 있다. 현재 자동 비활성화가 되어 있다는 뜻은 아니다.

### 조사 후 착수한 로컬 작업

같은 날 주문 POST 기본 차단(`COMMERCE_ORDERS_ENABLED` opt-in), 한/영 안내·장바구니 보존을 구현하고 [판매 구현 계약](../work-plans/commerce-launch-contract.md)을 작성했다. 후속으로 주소·멱등성·예약/반환의 [로컬 구현](../work-plans/order-reservation-operations.md)을 진행했다. 아래 표는 조사 시점 상태이며 주소/예약 항목은 후속 로컬 결과를 함께 따른다. 결제의 [공통 원장·내부 상태 전이](../work-plans/payment-foundation.md)도 후속 로컬 구현했다. 실제 PSP·webhook·환불은 여전히 미구현이고 운영 미반영이다. [검증 증빙](../../evidence/commerce-launch-gate-2026-12-01/verification.md).

## 2. 이미 완료된 것과 재사용할 증거

| 항목 | 완료 범위 | 근거/제한 |
| --- | --- | --- |
| 보안/Prisma7 전환 | 당시 전체·production audit0, 로컬/원격 CI·빌드 검증 | `evidence/prisma7-upgrade-2026-11-29/verification.md`; 12/1 최신 취약점 재감사는 하지 않음 |
| DB 복구 | Supabase 복원 오프라인 상태 관찰, 복원 후 health 회복 | `evidence/production-smoke-2026-11-29/recovery.md`; 중단 근본 원인/상시 가용성 보장은 별도 |
| 비회원 cart | 소유권·중복합산/재시도·계정 격리, 운영 반영 | PR73, `evidence/guest-cart-release-2026-11-29/verification.md`; 다중 탭 최종저장 우선 한계 |
| 배송비 | AED30 / 합계AED500 이상 무료, 공통 계산·한/영 안내 | PR74, `lib/shipping.ts`, 실제 DB6개 경계 포함 |
| 배포/도메인 | 당시 main767b0d8 Ready/Current, 도메인 직접대조·smoke7/7 | `evidence/shipping-release-2026-11-30/verification.md`; 후속 문서 main8ed2a6d의 새 운영 배포를 이번에 재검증한 것은 아님 |
| 운영 카탈로그 | 11/30 읽기전용 점검: 활성9상품, 옵션40개 전부stock0, 수동품절0·조정이력0 | `evidence/production-inventory-2026-11-30/`; 오늘 실시간 재조회 아님 |
| 로컬 구매 QA | 로그인·주문PENDING 생성·재고차감·정리 | `evidence/catalog-qa-2026-11-29/verification.md`; 실제 결제나 운영 거래 QA가 아님 |

## 3. 이번에 확인한 중요한 차이

1. **운영은 모든 옵션 재고0**이다. migration이 의도적으로 초기 재고를0으로 만들었고 실재고 입력 이력이 없다. 초기값을5로 일괄 바꾸면 안 된다.
2. **주문 생성 즉시 stock 차감, 미결제 만료/해제 없음.** 재고를 넣으면 결제하지 않은 주문으로 재고를 잠글 수 있다. 현재 orders POST에는 commerce gate/주문 rate limit이 없다.
3. **실물 배송 정보 없음.** Order에 수령인·전화·주소·배송 방식/추적 snapshot이 없다. 배송비 구현과 배송 운영 구현은 다르다.
4. **결제 미구현.** PAID enum이 있지만 PSP 거래/세션·webhook·결제 검증/정산 연결은 찾지 못했다. 수동 결제를 택해도 증거·운영 계약이 필요하다.
5. **Hobby 상업 이용 문제.** 마지막 Vercel 화면은 Hobby였다. 현 약관은 개인/비상업 용도만 허용한다. 상업 출시 전에 플랜/호스팅을 결정해야 한다. [S1]
6. **아랍어는 단순 선택 번역 문제가 아니다.** UAE 소비자 안내는 사업자·상품/계약/결제/보증 정보의 아랍어 제공과 청구서 요건을 명시한다. 현재 EN/KO UI와 draft 법률만으로 충족됐다고 볼 수 없다. 전체 UI 아랍어 번역이 모두 법적 필수라고 확대하지는 않는다. [S2][S3]
7. **공개 가입 gate는 유지해야 한다.** `LEGAL_DOCS_PRODUCTION_READY`와 entity/contact가 있다고 문안 검토가 자동 완료되는 것은 아니다.
8. **DB 백업만으로 사진을 복구할 수 없다.** Supabase DB 백업에는 Storage 파일 본문이 포함되지 않는다. 별도 파일 백업·복원 필요. [S5]
9. **B2C라 전자청구 검토 불필요라는 가정은 위험하다.** FTA FAQ는 B2C 판매만 하더라도 B2B 공급을 받는 사업자에 ASP/전자청구 의무가 생길 수 있음을 설명한다. 구체적 단계/적용일은 사업자 매출·거래 구조로 확인한다. [S10]

## 4. 남은 작업 전체 목록

P0=선택한 출시 범위에서 오픈 차단, P1=해당 기능 공개 전/출시 품질 필수, P2=최초 범위에서 제외 가능. ‘미확인’은 미구현 확정과 다르다.

| ID | 우선/범위 | 현재 근거와 남은 일 | 완료 증거 / 담당 |
| --- | --- | --- | --- |
| L01 | P0 공통 | 비거래 베타/실판매, 국가·고객·품목·판매자/중개자 모델 미확정 | 1장 출시 범위·제외기능·합격기준 승인 / 대표·개발 |
| L02 | P0 공통 | 사업자 법적 명칭·설립관할·라이선스·주소·지원연락처 미확정 | 관할에 맞는 전자상거래/해당 품목 권한 확인, 사이트 공개 정보 / 사업자·법무 [S2] |
| L03 | P0 공통 | legal draft-2026-09-01, Arabic/entity/contact/retention 미정 | 법무 검토한 Terms/Privacy·해당 판매정책·버전·동의 증거, 공개 gate 승인 / 법무·대표·개발 |
| L04 | P0 판매 | 재고0/실재고 근거 없음 | 40옵션 양식에서 실제 판매SKU만 확인·입력 승인, 관리자 전후대조 / 재고 담당 |
| L05 | P0 판매 | 사진8개 외부 URL, 사양·진품/수입·판매 권리 미확인 | 공급처 증빙·판매/이미지 사용권, 정확한 소재/구성/가격/사이즈/배송정보 / 상품 담당 |
| L06 | P0 판매 | 배송주소/전화/수령인 snapshot 없음 | 국가·에미리트·지역·건물/상세주소·연락처 검증, 주문 당시 snapshot·수정정책 / 개발·물류 |
| L07 | P0 판매 | PSP·결제 session/webhook 없음 | 사업자 KYC/정산계좌, 결제방식 선정; 서버 금액·통화·서명·이벤트 중복/역전·최종승인 대조 / 대표·개발 |
| L08 | P0 판매·베타보호 | PENDING 즉시차감, 만료/반환 없음 | 예약/차감 시점 계약, 미결제TTL·취소·실패·반품별 재고 반환과 정확히1회 처리; 베타는 주문 차단 / 개발 |
| L09 | P0 판매 | 출고/추적/취소·환불 운영 경로 없음 | 누가 어떻게 처리할지 확정, 허용 상태전이·권한·감사·처리기한·고객안내; 초기 수동 운영도 가능하나 기록 필요 / 물류·CS·개발 |
| L10 | P0 판매 | 세금/청구서 정보·통화 field 없음 | VAT 등록/포함가/세액·반올림·invoice 번호/사업자 정보/아랍어 제공; 세무 검토 후 구현 / 회계·개발 [S3][S9] |
| L11 | P0 상업이용 | 최근 Vercel Hobby; 현 플랜 미재조회 | 상업 이용 허용 호스팅/플랜·결제주체·비용한도 승인. 베타도 실제 이용 성격으로 판단 / 대표 [S1] |
| L12 | P0 공개계정 | Resend sandbox 과거검증뿐, 현재 발신설정 미확인 | 소유 도메인 DNS 인증·EMAIL_FROM·전달/반송·수신함 검증, 인증코드 만료/재발송/중복/제한 E2E / DNS·개발 [S6] |
| L13 | P0 해당로그인 | Google callback/공개설정 최신 E2E 미확인 | 소유 도메인·정책URL·redirect·audience/scopes·필요한 검증, 신규/기존계정·온보딩·로그아웃 / 계정 소유자·개발 [S7] |
| L14 | P0 개인정보 | 보관/삭제/문의 및 국외처리 조건 미확정 | 데이터 목록·처리근거·보관기간·권리접수/삭제/export 처리 절차·processor DPA/국외이전 검토. 자동 UI만이 유일한 해결은 아님 / 개인정보 담당 [S4] |
| L15 | P0 서비스운영 | Supabase Free 마지막관찰, 복원장애 경험 | 자동pause 위험을 수용할 수 있는 플랜·가용성 목표·용량/연결수·비용알림 결정 / 운영 [S5] |
| L16 | P0 중요데이터 | 과거 DB restore만으로 현재 DR 입증불가 | DB+Storage 파일 백업, 오프사이트/암호화/접근제한·RPO/RTO·격리복원 연습과 담당자 / 운영 [S5] |
| L17 | P1 공개전 | RATE_LIMIT_STORE 기본memory, 실제 운영env 미확인 | db 공유모드/비밀값 존재·여러 인스턴스 한도·cleanup·장애시 동작 확인. 계정/주문/비용 API별 정책 / 개발·운영 |
| L18 | P1 거래전 | idempotency key optional, payload 불일치 replay·동시충돌 generic500 | 사용자+요청해시·samekey conflict·동시 replay·응답유실 후 재시도·DB충돌 재처리 / 개발 |
| L19 | P1 공개전 | uptime/error/비용 모니터·담당 미확정 | health/오류율/지연/DB연결/메일/결제/AI 비용 알림·연락처·장애/롤백 runbook / 운영 |
| L20 | P1 업로드공개전 | OOTD rate limit 없음, 일부 multipart length선검사 | 본문 실측 크기 제한·사용자 quota·MIME/signature·소유권/삭제·악성/동시요청 QA / 개발 |
| L21 | P1 관리자 | allowlist/step-up 구현 있으나 운영 모든 역할 QA 미완 | MFA·최소권한·키scope/회전·비인가403·재인증만료·관리 조정 이력·계정 복구 / 운영·개발 |
| L22 | P1 소셜공개전 | OOTD/댓글 등 사용자 콘텐츠 존재 | 신고/삭제/권리침해/악성사용 대응·담당·처리기한, 초반 인력 없으면 범위 축소 / CS·개발 |
| L23 | P1 리뷰공개전 | 주문상태 무관 구매자로 인정 | 구매인증을 결제/배송 기준과 일치시키고 취소주문 권한 처리 / 개발 |
| L24 | P1 출시전 | 실기기 Safari/Android 미완, Chromium증거만 존재 | 로그인/쿠키·새로고침·cart이관·입력보존·고정바/키보드·옵션·배송비·오류·뒤로가기 / QA |
| L25 | P1 출시전 | 사용자 중심 접근성·성능 정량검증 미확인 | 키보드/focus/modal/오류라벨/대비·모바일LCP/INP/CLS 예산·이미지 최적화·느린망 / QA·개발 |
| L26 | P1 모객전 | custom domain/검색공개 정책 미확정, metadata helper 존재 | 도메인 소유·canonical/OG·robots/sitemap·staging noindex·상품 품절/검색 0건·정책/지원링크 / 개발·마케팅 |
| L27 | P1 출시전 | 최신 audit은11/29 기록 | 출시직전 취약점 재감사/도달성 검토·secret 스캔·cookie/headers/CSP 검토·핵심계정격리 tests / 개발 |
| L28 | P1 물류해당 | 한국→UAE 수입/로컬풀필먼트 구조 미확인 | 수입자·세관등록·HS분류·관세/수입VAT·브랜드/상품표시·재고위치·배송지역/기간/반품주소·원가 / 물류·회계 [S11] |
| L29 | P1 판매운영 | 주문확인/출고/취소 고객통지 없음 | 트랜잭션 메일/메시지와 고객문의 채널·답변SLA·반송처리·개인정보 마스킹 / CS·개발 |
| L30 | P1 세무해당 | 법인/수입/공급구조·전자청구범위 미확인 | VAT/Corporate Tax 등 사업자별 의무 확인; B2C 외 구매거래 포함 eInvoicing 적용범위·단계 확인 / 회계 [S9][S10] |
| L31 | P2 선택기능 | AI API·모델/개인사진 전송, 운영 유료E2E 미완 | 켤 경우 모델 상업 라이선스·사진동의/보관·공개URL·공급처 삭제·실패/비용상한·금지콘텐츠 QA. 아니면 비활성화 / 제품·개발 [S8] |
| L32 | P2 이후 | coupon/points checkout 미연동·매출분석 미완 | 최초 혜택 사용 미지원 명시 또는 관련 UI숨김. 환불/회계 구조 이후 할인/적립 / 제품 |
| L33 | P2 이후 | 30~50상품·개인화추천·다국가확장 | 최초 SKU 수 자체는 출시 gate 아님. 판매 가능한 소수 상품과 정확한 정보가 우선 / 상품·제품 |

## 5. 외부 공식 자료에서 도출한 적용 판단

### 사업자·소비자·언어

UAE 정부는 mainland 온라인 판매에 해당 전자상거래 활동을 포함한 상업 라이선스와 거래별 디지털 invoice를 안내한다. 상품·계약·결제·보증·사업자 정보의 아랍어 제공도 확인된다. 관할이 free zone/DIFC/ADGM 또는 해외 판매주체라면 동일 적용으로 단정하지 말고 실제 구조로 확인한다. [S2][S3]

따라서 영어/한국어 UI 완료는 UAE 판매 준비 완료를 뜻하지 않는다. 법무 승인 대상은 법인/주소/라이선스/민원채널, 상품 필수정보, 결제·배송·반품·환불·보증, 개인정보 처리와 판매 대상이다. 법률 번역을 기계번역만으로 승인 처리하지 않는다. 임의로 환불기한을14일 등으로 설정하지 않는다.

### 세금·청구

FTA는 UAE 거주 사업자의 VAT 의무등록에 과거12개월/향후30일 AED375,000 기준을 안내하고 비거주자는 조건이 다르다. 매출이 작다는 이유만으로 모든 세무의무가 없다고 볼 수 없다. 현재 가격이 세금포함인지, 배송비 과세 처리·할인/환불·fils 반올림은 회계 담당자가 계약을 정해야 한다. [S9]

2026-11-27 갱신 FTA 전자청구 FAQ는 B2C만 판매하더라도 B2B 공급을 받으면 전자청구 적용 검토가 필요함을 설명한다. 런칭 전에 법인/매출구간/대상거래·적용시점을 확인하되 무조건 전면 ASP 개발을 P0로 단정하지 않는다. [S10]

### 인프라·인증·개인사진

Vercel 약관은 Hobby를 개인/비상업 용도로 제한한다. 마지막 플랜 관찰은 Hobby이므로 상업 이용 전 허용 플랜/계약을 확인한다. 공급업체 데이터 이용·학습 관련 계정 설정과 DPA도 개인정보 흐름 검토에 포함한다. [S1]

Supabase Free는 저활동7일에 pause될 수 있다. DB 백업은 Storage 파일 본문을 포함하지 않으므로 별도 파일 복원 증거가 필요하다. 현재 Mumbai 호스팅은 과거 확인 사실이며 모든 데이터를 UAE에 둬야 한다는 일반 결론을 내리지 않는다. 국외 처리/이전의 적법한 조건과 고지는 법무 검토한다. [S4][S5]

Resend 테스트 발신 성공은 일반 고객 전달 성공이 아니다. 소유 도메인 검증·발신주소와 실수신 검증이 필요하다. Google은 실제 scopes/audience에 따라 검증 범위가 달라지며 모든 기본 로그인에 민감범위 심사가 필요하다고 단정하지 않는다. [S6][S7]

Replicate API 입력/출력은 기본1시간 후 제거되지만 Potata 자체 Storage/local cache 및 공개URL 보존은 별개다. 사용자사진의 권리·동의·저장/삭제·공개범위와 모델의 상업조건을 별도로 확인한다. [S8]

### 결제

특정 PSP를 선정한 것은 아니다. Stripe 문서는 판매 흐름 설계 참고이며 리다이렉트 성공페이지만 신뢰하지 않고 webhook/서버상태 대조·정확히1회 fulfillment를 구현해야 함을 보여준다. 수동 출고도 가능하지만 결제상태/재고/취소 기록을 생략할 수 있다는 뜻은 아니다. [S12]

## 6. 코드 근거 색인

- `prisma/schema.prisma:280-299`: PENDING/PAID/CANCELLED 및 Order snapshot; 주소·결제거래·출고 필드 없음.
- `app/api/orders/route.ts:19-26,73-118`: 로그인 gate, key replay, 서버가격·조건부재고차감·Serializable PENDING 저장. 상태변경/취소/환불 API는 검색에서 찾지 못함.
- `app/checkout/page.tsx:30,57`: 메모리 idempotency key와 items/key payload. 주소입력 없음.
- `lib/reviews.ts:34-40`: 결제 미연동 상태에서 PENDING 포함 주문으로 구매인증.
- `lib/onboarding.ts:5-6,49-51`: draft 버전, production 준비 gate.
- `app/api/users/me/onboarding/route.ts:42`: contentHash가 실제 문안의 암호학적 해시가 아닌 draft 식별 문자열. 최종 문안·버전·동의 기록의 동일성을 입증하는 방식 확정 필요.
- `lib/legal-documents.ts:6,11,21-22`: 판매·법률·processor 국가 미확정 명시.
- `lib/email.ts:27-50`: production EMAIL_FROM 요구 및 테스트발신 주의.
- `lib/rate-limit.ts:109-117`: 미설정은 인스턴스 memory, 운영 실설정 미확인.
- `lib/supabase-storage.ts:41-63`: 업로드와 public URL. 프로필/사용자 사진 종류별 공개범위를 별도 확인해야 함.
- `app/api/ootd/route.ts:27-40`, `lib/request-body.ts:34-44`: 공개 업로드 제한·실측 크기 보완 후보.
- `next.config.ts:3-15`: 보안헤더5개와 CSP 별도작업. CSP 미구현 하나만으로 전체 보안이 없다고 판단하지 않음.
- `lib/metadata.ts:31-55`: OG/Twitter/canonical helper 존재. robots/sitemap 전용 route는 파일검색에서 발견하지 못함.

## 7. 권장 실행 순서와 의사결정

### 단계0 — 대표/운영자가 먼저 결정

출시 A/B, 판매 법인·관할, 판매국/배송지역, 직접판매/중개/수입 방식, 첫 SKU와 재고 근거, 결제수단, 출고/CS 담당, 호스팅/메일/AI 비용한도. 이 정보가 없으면 출시일·비용을 신뢰성 있게 산정할 수 없다.

### 단계1 — 지금 할 개발

1. 비거래 베타에서 주문 재고가 소진되지 않게 commerce gate/테스트환경 분리를 설계한다.
2. 주문·결제·재고 예약/취소·출고·청구 데이터 계약을 작성한다. schema 변경은 별도 검토한다.
3. 병행해서 도메인/발신메일·OAuth·Storage·공유rate-limit·플랜/복원 준비를 읽기전용 확인한다.
4. 상품 담당자가 [40옵션 실재고 양식](../work-plans/production-stock-input-2026-11-30.md)을 채우고 법무·회계 자료를 수집한다.

### 단계2 — 판매 MVP 구현·운영 리허설

배송주소 → 결제/상태전이 → 예약해제·취소/환불·출고 → invoice/통지 → 실제상품/승인재고 → sandbox 통합 → 소액운영/사후정리 승인 순서다. 쿠폰·포인트·자동추천을 끼워 넣어 출시 범위를 늘리지 않는다.

### 단계3 — 오픈 승인

소유자/법무·회계/운영/개발·QA별 책임자가 아래 gate에 증빙 링크를 남긴다. 실패 gate가 하나라도 있으면 해당 기능 또는 출시범위를 닫는다. 법무/PSP심사/공급처 일정이 미확정이므로 날짜·완료율을 임의로 제시하지 않는다.

## 8. 출시 gate 합격표

| Gate | 베타 | 판매 | 합격 증거 |
| --- | --- | --- | --- |
| 범위·사업자·플랜 | 필수 | 필수 | 책임자 승인·적용 라이선스/허용 서비스플랜 |
| 법률·개인정보·계정 | 필수 | 필수 | 최종문서/동의·가입/탈퇴요청·메일/로그인E2E |
| 주문 차단 또는 안전한 거래 | 필수 | 필수 | beta 주문503/닫힘 또는 완성된 거래상태/재고예약 |
| 상품·재고·권리·배송정보 | 선택한 노출자료 정확성 | 필수 | 실사·입력승인·사진권리·주소/요금/기간 |
| 결제·취소·환불·청구 | 거래제외 | 필수 | sandbox 성공/실패/중복/역전·재고복원·invoice |
| 백업/관찰/장애대응 | 필수 | 필수 | 실제 복원연습·알림수신·롤백/연락체계 |
| 실기기/권한/회귀 | 필수 | 필수 | iOS/Android·계정교차·최신감사·부하/핵심E2E |
| AI/UGC/혜택 | 켤때필수 | 켤때필수 | 해당 안전/비용/권리 QA 또는 실제 비활성화 |

권장 상한없는 반복 QA가 아니라 출시버전 하나를 고정해 증빙을 묶는다. 운영 GET smoke7/7은 회귀확인일 뿐 이 gate 전체를 대신하지 않는다. 문서 PR마다 운영 검증을 반복하는 것을 다음 기능 작업으로 삼지 않는다.

## 9. 공식 외부 자료 (열람 2026-12-01)

- [S1 Vercel Terms — Hobby/데이터/PCI](https://vercel.com/legal/terms)
- [S2 UAE Government — eCommerce](https://u.ae/en/information-and-services/business/ecommerce)
- [S3 UAE Consumer Protection 및 법문](https://u.ae/en/information-and-services/justice-safety-and-the-law/consumer-protection), [Federal Law15/2020 Article25](https://uaelegislation.gov.ae/en/legislations/1455/download)
- [S4 UAE 개인정보보호 안내](https://u.ae/en/about-the-uae/digital-uae/data/data-protection-laws)
- [S5 Supabase production checklist](https://supabase.com/docs/guides/deployment/going-into-prod), [pause](https://supabase.com/docs/guides/platform/free-project-pausing), [backups](https://supabase.com/docs/guides/platform/backups)
- [S6 Resend 검증도메인](https://resend.com/docs/dashboard/domains/introduction), [testing 발신 오류](https://resend.com/docs/api-reference/errors)
- [S7 Google OAuth production compliance](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance), [brand verification](https://developers.google.com/identity/verification/authentication-verification)
- [S8 Replicate retention](https://replicate.com/docs/topics/predictions/data-retention)
- [S9 FTA VAT registration](https://www.tax.gov.ae/en/services/vat.registration.aspx)
- [S10 FTA eInvoicing FAQ](https://tax.gov.ae/en/content/uae.einvoicing.aspx)
- [S11 Dubai Customs business-code FAQ](https://www.dubaicustoms.gov.ae/en/mobile/pages/faq.aspx)
- [S12 Stripe fulfillment reference](https://docs.stripe.com/checkout/fulfillment.md?ui=full-page)

정부포털 일부 본문은 검색 인덱스 발췌로 확인했고 원문 열람은 제한됐다. 적용 법문과 최신 시행규정·관할 차이는 법무/회계 검토에서 재확인한다. 커뮤니티 글·유튜브는 결론의 근거로 사용하지 않았다.
