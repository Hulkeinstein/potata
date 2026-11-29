# 구매 흐름 수정 운영 릴리스 — 2026-11-29

- 커밋 `af3714b70d74dbe8de8d1483773a8413ddc74b50`을 푸시하고 PR #72를 생성했다.
- CI run `46292601306` 전체 success: 타입·lint·migration 적용/상태/schema parity·production build·tests 통과. Vercel PR 검사도 success.
- PR #72를 squash merge, main `0117ed80b35c3b0d2434abfed724764918853138`. 로컬 main도 동기화했다.
- 위 main SHA의 GitHub deployment `8149120006`, Production, success / Deployment has completed (18:02:31 UTC / 22:02:31 Asia/Dubai)를 확인했다.
- Vercel 배포 `dpl_EHXhNwsSAdVDdzqwkGwDrCmMfjEz`: [상세](https://vercel.com/jangkamwoo-5912s-projects/potata/EHXhNwsSAdVDdzqwkGwDrCmMfjEz). 식별·완료 정보는 deployment.json 참조.
- 배포 완료 후 `https://potata.vercel.app` smoke **7/7 PASS**. 별도 no-cache health도 **200 / ok true / db ok**, 18:04:16 UTC / 22:04:16 Asia/Dubai.
- 후속 UI 직접 대조 완료: 위 배포 상세에서 소스 main `0117ed80b35c3b0d2434abfed724764918853138`, Ready / Latest / Production / Current를 확인했다. 같은 Domains 목록에 `potata.vercel.app`, `potata-git-main-jangkamwoo-5912s-projects.vercel.app`, 고유 배포 주소가 함께 표시됐다. 이전 본문 로딩 지연으로 남았던 운영 도메인 직접 확인은 해소됐다.

운영에서 계정/주문/실결제 쓰기 검증은 수행하지 않았다. 수정 기능의 실제 로그인·주문 QA는 [로컬 검증](../catalog-qa-2026-11-29/verification.md)을 따른다. 이 배포 후 증빙은 최종 도메인 대조 문서 커밋에 포함한다.
