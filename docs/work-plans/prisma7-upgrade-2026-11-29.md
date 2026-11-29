# Prisma 7 보안 전환 계획 — 2026-11-29

사용자 승인: 잔여 취약점 해결, Prisma 7 영향 확인·로컬 업데이트·테스트/빌드. 기존 미커밋 변경 보존, 운영 접속·push·배포 제외.

1. prisma/client/adapter-pg를 동일한 최신 안정 7.10.1로 고정하고 npm audit 확인.
2. 모델·migration SQL은 보존. prisma.config.ts로 DIRECT_URL·seed를 이동하고 런타임은 DATABASE_URL을 사용하는 pg adapter 연결. 기존 @prisma/client import를 유지할 수 있는 지원되는 prisma-client-js generator를 이번 전환에서는 유지한다(향후 generator 교체는 별도).
3. ESM·TS 설정과 seed/진단 스크립트, 제거된 migrate diff CLI 옵션을 맞춘다. 기존 CI도 같은 CLI를 사용하도록 수정한다.
4. local DB 전체 public 테이블 지문 전후 비교. CLI validate/generate/status/schema diff, 빈 격리 DB에 기존 19개 migration 적용·parity 확인. 기존 개발 DB에는 seed/reset/migration 재적용 없음.
5. 전체 tests·DB 통합·typecheck/lint·build·실제 production localhost smoke. 현재 Node26/macOS 검증과 CI Node22/Linux 미실행은 구분한다.
6. 감사 원본·검증 결과와 남은 제약을 evidence에 기록하고 로드맵/README 최신화.

참고: https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7

## 완료

계획 1~6 완료. 추가 발견한 config의 Effect 3.20.0 고정은 동일 major 수정 3.22.5 scoped override로 해결했다. UTC 어댑터 세션 회귀 수정과 실패 fixture 정리 보완 포함. 감사 0건, 전체 998·통합32 tests, 빌드·smoke PASS, 기존30테이블 지문 보존. [최종 결과](../../evidence/prisma7-upgrade-2026-11-29/verification.md).
