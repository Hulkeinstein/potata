"use client";

// 루트 layout 자체가 실패할 때의 마지막 오류 화면. layout을 대신하므로 자체 <html><body>를 갖고,
// Provider(언어 설정 등)에 기대지 않도록 영·한 문구를 함께 적는다.
export default function GlobalError({ error, reset }: { readonly error: Error & { readonly digest?: string }; readonly reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, sans-serif", background: "#fff", color: "#111" }}>
        <main role="alert" style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>Something went wrong · 문제가 발생했습니다</h1>
          <p style={{ color: "#666", fontSize: 14, lineHeight: 1.6 }}>Please try again. · 잠시 후 다시 시도해 주세요.</p>
          {error.digest && (
            <p style={{ color: "#999", fontSize: 12, fontFamily: "monospace", wordBreak: "break-all" }}>
              Error code · 오류 번호: {error.digest}
            </p>
          )}
          <button type="button" onClick={reset} style={{ marginTop: 16, padding: "10px 22px", borderRadius: 999, border: "none", background: "#000", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
            Try again · 다시 시도
          </button>
        </main>
      </body>
    </html>
  );
}
