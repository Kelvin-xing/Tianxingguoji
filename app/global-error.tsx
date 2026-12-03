"use client";

import "./globals.css";

/**
 * Last-resort page when the root layout itself fails, so the i18n provider and shell are
 * unavailable. It is self-contained and shows both languages.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="zh-TW">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#F1F5F4", color: "#1F2937", fontFamily: "'Noto Sans TC', system-ui, sans-serif", padding: 16 }}>
        <main style={{ background: "#FFFFFF", borderRadius: 16, padding: 28, maxWidth: 480, width: "100%", boxShadow: "0 2px 8px rgba(0,0,0,.06)" }}>
          <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>系統出錯了 · Something went wrong</h1>
          <p style={{ color: "#4B5563", margin: "0 0 16px" }}>請重試；如果問題持續，請把下面的編號告訴系統管理員。<br />Please try again. If it keeps happening, give the reference below to the administrator.</p>
          {error.digest ? <p style={{ color: "#4B5563", fontSize: 14 }}>編號 Reference: {error.digest}</p> : null}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 20px", borderRadius: 999, border: 0, background: "#0F766E", color: "#FFFFFF", fontSize: 16, cursor: "pointer" }}>重試 · Try again</button>
            <a href="/" style={{ minHeight: 44, padding: "0 20px", borderRadius: 999, border: "2px solid #0F766E", color: "#0F766E", display: "inline-flex", alignItems: "center", textDecoration: "none" }}>返回首頁 · Home</a>
          </div>
        </main>
      </body>
    </html>
  );
}
