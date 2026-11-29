# 최신 main 운영 배포 확인 — 2026-11-29

- 대상 main: `cf84aa69c5fbad650e8b7f4638c2eb411d77c3af` (PR #71).
- GitHub deployment `8148788475`: 위 SHA, environment Production.
- 최신 deployment status: success / Deployment has completed, 2026-11-29 17:35:10 UTC (21:35:10 Asia/Dubai).
- Vercel commit status: success. [배포 상세](https://vercel.com/jangkamwoo-5912s-projects/potata/GYW8fGhUchS3k6PZBuvy2PfBArfT).
- 배포 고유 주소: `https://potata-bpkvsnxex-jangkamwoo-5912s-projects.vercel.app`.
- 배포 완료 후 `npm run smoke -- https://potata.vercel.app`: **7/7 PASS** (`smoke.log`). 홈 보안 헤더·Shop·DB health·로그인 공급자·비로그인 cart 차단·admin/mypage 리다이렉트 확인.
- 별도 no-cache health: HTTP 200 / ok true / db ok. 시각은 `health.json`을 따른다.

후속 직접 대조 완료: Vercel 배포 상세 화면에서 `dpl_GYW8fGhUchS3k6PZBuvy2PfBArfT`의 소스 main `cf84aa69c5fbad650e8b7f4638c2eb411d77c3af`, Ready / Latest / Production / Current를 확인했다. 같은 화면 Domains에 `potata.vercel.app`, `potata-git-main-jangkamwoo-5912s-projects.vercel.app`, 고유 배포 주소가 함께 표시돼 운영 도메인이 최신 main 배포에 연결된 것을 직접 확인했다. 이전 화면 로딩 지연으로 남았던 확인은 해소됐다. 실제 로그인·주문·외부 연동 쓰기 검증은 미실행이다. 이 증빙은 문서 갱신 커밋에 포함한다.
