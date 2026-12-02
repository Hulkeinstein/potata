# main3cb5aa4 운영 배포·도메인·smoke — 2026-12-01

## 배포/도메인 직접 대조

로그인된 Vercel 대시보드의 프로젝트 Overview → Production Deployment 상세 → Domains 설정을 직접 읽어 대조했다.

- project potata / jangkamwoo-5912s-projects.
- 소스 main **3cb5aa4167cd44f609b5260e0ca484ccc04d5a6f** — PR77 병합 SHA와 일치.
- deployment **dpl_BLyRjyjD33g7bz6EsQYvceRosH9g**, Ready / Latest / Production / Current.
- 배포 상세 Domains: potata.vercel.app, potata-git-main-jangkamwoo-5912s-projects.vercel.app, potata-gvddioh1a-jangkamwoo-5912s-projects.vercel.app.
- Domains 설정에서 potata.vercel.app **Valid Configuration / Production** 확인. 프로젝트 Overview에서도 같은 Production Deployment·도메인·소스를 확인했다.
- 대시보드 완료 표시2026-12-01 20:24:07 GMT+4, duration1m3s.

[배포 상세](https://vercel.com/jangkamwoo-5912s-projects/potata/BLyRjyjD33g7bz6EsQYvceRosH9g). 관찰 메타데이터는 deployment.json이다. URL별 HTTP응답만으로 소스SHA를 추정한 것이 아니라 Vercel의 소스/현재배포/alias 할당을 직접 확인했다.

## 운영 HTTP smoke

https://potata.vercel.app 대상 기존 smoke **7/7 PASS**.

- 홈200·보안헤더5개, shop200.
- DB 포함 health200/ok, Google·credentials provider200.
- 비로그인 cart401, admin/mypage307→login.

추가 GET **6/6 PASS**: no-cache DBhealth200 {ok:true,db:"ok"}, orders401, payment status401, admin reviewAPI401, admin/payments307→login, mypage/orders307→login. 마지막 HTTP 확인은 **2026-12-01 16:31:58.612 UTC / 20:31:58.612 Asia/Dubai**. health는 cacheMISS이며 응답 request ID도 http-checks.json에 보존했다.

## 범위

운영 DB·상품·재고·주문·계정·설정 변경, 실제 로그인·결제/환불·메일 발송 없이 GET만 사용했다. 이 결과는 배포/도메인 연결과 비로그인 읽기 경로의 정상 동작을 증명하며, 실제 거래·인증된 신규 기능·세 migration 적용·COMMERCE_SCHEMA_READY/판매 활성화의 검증을 대신하지 않는다. 운영 migration과 기능 활성화는 별도 작업이다.

이 기록은 2026-12-01 당시 main `3cb5aa4`의 관찰 결과다. 이후 main `0c0a85e`의 운영 반영 여부나 현재 배포 상태를 검증한 기록이 아니다. 2026-12-02 보관을 위해 커밋 대상으로 정리했으며 운영 환경 변경이나 재배포는 수행하지 않았다.
