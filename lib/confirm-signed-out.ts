/**
 * 화면이 로그인 화면으로 보내기 직전에 서버에 한 번 직접 묻는다.
 * 200과 null일 때만 로그인이 끝난 것이다. 그 밖(확인하지 못함·연결 실패·로그인 유지)은 끝난 것으로 보지 않는다 —
 * 화면의 session은 조회가 실패해도 비어 보이므로 그것만으로는 구분할 수 없다.
 */
export function confirmSignedOut(): Promise<boolean> {
  return fetch("/api/auth/session", { cache: "no-store" })
    .then(async (response) => response.status === 200 && (await response.json()) === null)
    .catch(() => false);
}
