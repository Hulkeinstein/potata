# 운영 DB 복구·재배포 완료 — 2026-11-29

최종 상태: Production 재배포 완료, 배포 후 smoke 7/7 PASS·DB health 200. 최종 검증 2026-11-29 17:25:15 UTC / 21:25:15 Asia/Dubai.

재배포 전 DB 복구 검증: 17:10:26 UTC / 21:10:26 Asia/Dubai.

## 관찰과 원인 판단

- Vercel 운영 런타임 로그에서 `XX000`, `tenant/user ... not found` 및 Prisma P2010/P2039 오류를 확인했다.
- 로그인된 Supabase 프로젝트에서 `Restoration in progress`와 복원 중 프로젝트가 오프라인이라는 안내를 직접 확인했다. 이후 `Coming up...`을 거쳐 Connect 메뉴와 DB 메뉴가 활성화됐다.
- 공식 Connect > Direct > Transaction pooler에서 호스트 `aws-1-ap-south-1.pooler.supabase.com`, 포트 `6543`, DB `postgres` 및 해당 프로젝트의 pooler 사용자를 확인했다. 비밀번호는 수집하거나 변경하지 않았다.
- 코드·Vercel 환경변수를 변경하지 않은 상태에서 운영 health가 503에서 200으로 회복됐다. 따라서 관찰된 장애는 Supabase 복원 중 오프라인 상태와 관련된 것으로 판단한다. 기존 Vercel Secret 변수는 읽기 불가하므로 저장된 문자열 전체와 공식 문자열의 일치를 확인했다고 주장하지 않는다.

## 검증

- `npm run smoke -- https://potata.vercel.app`: 7/7 PASS. 원문은 `recovery-smoke.log`.
- `/api/health`: HTTP 200, `{ "ok": true, "db": "ok" }`. 원문은 `recovery-health.json`.
- 홈/Shop, 인증 공급자, 비로그인 cart 차단 및 admin/mypage 로그인 리다이렉트를 검증했다. 실제 로그인·주문 등 쓰기 작업은 포함하지 않았다.
- Vercel 배포 상세에서 Production / Current / Ready, 운영 도메인 `potata.vercel.app`, main 커밋 `f95c1dbf4682f7bc9385774c7d0e52fd3df99994`를 직접 확인했다. 기존 배포 ID는 `dpl_8Bth1dkDd2gCcqnzDnqg9XNwnY5E`다.

## 재배포 전 상태

당시 운영 재배포는 미완료였다. Vercel Deployment Actions 메뉴는 열렸으나 Redeploy 선택이 대화상자나 새 배포 생성으로 이어지지 않았다. 새 배포 ID·완료 상태를 확인하지 못했으므로 이 단계의 smoke는 재배포 후 검증으로 표시하지 않았다. 연결된 Vercel 플러그인의 실행 도구도 현재 세션에 노출되지 않았다.

## 운영 재배포 완료 및 후속 검증

사용자 본인 인증 완료 후 새 운영 재배포가 완료됐다. 위 미완료 기록은 재배포 전 이력이며 현재 상태는 완료다.

- 새 배포: `dpl_A6ZHigva3dvc5ncyTtryL8RXGE3K`.
- [Vercel 배포 상세](https://vercel.com/jangkamwoo-5912s-projects/potata/A6ZHigva3dvc5ncyTtryL8RXGE3K).
- Vercel UI에서 Ready / Latest / Production / Current를 확인했다. 소스는 main의 `f95c1dbf4682f7bc9385774c7d0e52fd3df99994`다.
- 완료 시각: 2026-11-29 21:23:18 Asia/Dubai. 배포 소요 1분 13초.
- 운영 도메인 `potata.vercel.app` 및 main 도메인이 새 배포에 할당된 것을 확인했다. 고유 주소는 `potata-9jm8vkoyp-jangkamwoo-5912s-projects.vercel.app`이다.
- 배포 후 운영 도메인 smoke: **7/7 PASS** (`redeploy-smoke.log`). 홈·Shop·DB health·인증 공급자·비로그인 cart 차단·admin/mypage 리다이렉트를 검증했다.
- 별도 no-cache health 재확인: 2026-11-29 21:25:15 Asia/Dubai, HTTP 200 / `{ "ok": true, "db": "ok" }` (`redeploy-health.json`).
- 실제 로그인·주문 등 쓰기 기능은 이번 읽기 전용 smoke 범위에 포함하지 않았다.

이 문서는 앞선 실패 기록 `verification.md` 이후의 복구 결과다. 원래 실패 증빙은 보존했다. 운영 env·비밀번호·데이터·코드는 수정하지 않았다.
