# 배송비 정책 운영 릴리스 — 2026-11-30

- be5466d를 푸시하고 PR #74 생성. CI run 46485651014 전체 success 및 Vercel PR 검사 success 후 squash merge.
- main `767b0d8f828c6e12db27f87daab78427d98bb667`, 로컬 동기화 완료.
- GitHub deployment 8174886532의 SHA/Production과 Vercel status success 확인.
- Vercel 상세에서 `dpl_Gnn4nhKDSfcFZvSQfmEvGhzEMLGS`의 위 main SHA, Ready / Latest / Production / Current와 potata.vercel.app, main 도메인 할당을 직접 대조했다. 완료 표시 22:37:14 Asia/Dubai, 소요 34초.
- 배포 후 운영 도메인 smoke 7/7 PASS. 별도 no-cache health도 HTTP200 / ok true / db ok, 18:38:12 UTC / 22:38:12 Asia/Dubai. 원문 smoke.log·health.json 참조.
- 새 배송 정책은 AED30 / 합계AED500 이상 무료. 499/500/501 계산·화면·서버 및 실제 DB 저장 검증은 [병합된 로컬 증빙](../shipping-policy-2026-11-30/verification.md)를 따른다.
- 운영 상품9 페이지는 조회됐으나 Black/White 옵션이 품절 상태여서 이번에는 해당 상품을 운영 장바구니에 담아 배송비를 표시하는 검증을 수행하지 않았다. 운영 주문·계정·재고 쓰기는 실행하지 않았다.

도메인 연결과 운영 HTTP smoke 확인은 완료다. 배포 후 증빙을 이번 문서 커밋에 포함한다. 이 문서 갱신은 새 기능·새 운영 배포 검증을 의미하지 않는다.
