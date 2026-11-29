# 운영 배포·HTTP smoke 확인 — 2026-11-29

> 최초 실패 이력이다. 이후 DB 복구·운영 재배포와 배포 후 smoke 7/7·health 200이 확인됐다. 현재 결론은 [후속 복구 기록](recovery.md)을 따른다.


## 결론

최신 main f95c1dbf4682f7bc9385774c7d0e52fd3df99994의 Production 배포 완료를 GitHub/Vercel 배포 메타데이터로 확인했다. 그러나 운영 사이트 smoke는 **6/7 PASS, DB health 503 FAIL**이다. 배포 성공과 서비스 정상 상태는 구분하며 정상 운영 판정을 보류한다.

## 배포 식별

- PR #70 squash merge main: f95c1dbf4682f7bc9385774c7d0e52fd3df99994.
- GitHub deployment ID 8147837972, environment Production, ref/sha 모두 위 main.
- Vercel commit status success. [배포 상세](https://vercel.com/jangkamwoo-5912s-projects/potata/8Bth1dkDd2gCcqnzDnqg9XNwnY5E).
- GitHub deployment status success / Deployment has completed, 2026-11-29 16:18:50 UTC (20:18:50 Asia/Dubai).
- 배포 environment URL: https://potata-mgmytt5y9-jangkamwoo-5912s-projects.vercel.app.
- 별도 운영 도메인 https://potata.vercel.app 을 직접 smoke했다. canonical alias를 Vercel dashboard에서 재대조하지는 못했다. GitHub 메타데이터와 현재 도메인 응답이 이번 근거다.

## 읽기 전용 HTTP 결과

| 검사 | 결과 |
| --- | --- |
| 홈 200 + 5개 보안 헤더 | PASS |
| Shop 200 | PASS |
| /api/health | FAIL: HTTP 503, {ok:false,db:"error"} |
| Google/Credentials provider 목록 | PASS 200 |
| 비로그인 cart API | PASS 401 |
| 비로그인 admin | PASS 307 → login |
| 비로그인 mypage | PASS 307 → login |

홈·For You를 추가 no-cache 요청해 200을 확인했다. 이 응답만으로 DB 전체 기능이나 새 조회가 정상이라고 판단하지 않는다. health를 no-cache로 반복 요청해도 503이 지속됐다. 마지막 요청 UTC 시각은 health.json을 따른다.

## 제한과 후속 조치

Vercel in-app dashboard는 로그인 세션이 없어 배포 설정·alias·runtime error 로그를 직접 확인하지 못했다. Vercel CLI 저장 인증도 없다. 공개 health는 내부 원인을 숨기도록 설계돼 있어 원인을 확정하지 않았다. Prisma 7 배포와 같은 시점이라는 사실만으로 특정 SSL/pooler/timezone 설정을 원인으로 단정하지 않는다.

다음은 이 배포의 /api/health 런타임 로그에서 DB 오류 종류를 확인하고, 대상 운영 DATABASE_URL의 TLS/CA·pooler·startup options 지원·연결 제한을 비밀값 노출 없이 대조하는 일이다. 필요 시 승인된 설정 수정 또는 롤백을 별도 수행한다.

이번에는 읽기 전용 상태 조회와 GET만 실행했다. 운영 env·데이터·권한·배포 상태를 변경하거나 롤백하지 않았다. 실제 가입/로그인·주문·업로드·유료 AI 검증도 수행하지 않았다. 기록은 로컬 저장이며 commit/push하지 않았다.
