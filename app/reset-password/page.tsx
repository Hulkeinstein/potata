"use client";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-constants";
import { authMessages, type AuthMessageKey } from "@/lib/i18n/auth-messages";
import { findPasswordProblem } from "@/lib/password-policy";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

const PREFIX = "#token=";
const FIELD = "mt-2 h-12 w-full rounded-lg border border-white/10 bg-black px-3";
const LINK = "inline-flex min-h-11 items-center text-sm underline hover:text-white";
/** 값을 가진 채 다시 시도할 수 있는 오류. */
const RETRY: Record<string, AuthMessageKey> = { PASSWORD_SHORT: "shortPassword", PASSWORD_LONG: "longPassword", PASSWORD_SAME: "samePassword", RESET_LIMIT: "rateLimited", RESET_UNAVAILABLE: "forgotEmailSoon" };

type View = { readonly step: "loading" | "missing" | "expired" | "done" } | { readonly step: "form"; readonly token: string };

export default function ResetPasswordPage() {
  const { locale } = useLanguage();
  const t = authMessages[locale];
  const [view, setView] = useState<View>({ step: "loading" });
  const [newPassword, setNewPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<AuthMessageKey | null>(null);

  useEffect(() => {
    const path = window.location.pathname;
    const readLink = () => {
      const { hash } = window.location;
      if (!hash.startsWith(PREFIX)) return setView((current) => (current.step === "loading" ? { step: "missing" } : current));
      // 읽은 값은 주소와 방문 기록에 남기지 않는다. 먼저 주소창에서 지우고,
      window.history.replaceState(window.history.state, "", path);
      // router가 준비된 다음 한 번 더 지워 router가 기억하는 주소도 맞춘다.
      setTimeout(() => { if (window.location.pathname === path) window.history.replaceState(null, "", path); });
      setView({ step: "form", token: hash.slice(PREFIX.length) });
      setNotice(null);
    };
    readLink();
    // 이미 열린 화면에서 다른 링크를 열면 # 뒤만 바뀐다.
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || view.step !== "form") return;
    const problem = findPasswordProblem(newPassword);
    if (problem) return setNotice(problem === "short" ? "shortPassword" : "longPassword");
    if (newPassword !== repeated) return setNotice("mismatch");
    setPending(true);
    setNotice("processing");
    try {
      const response = await fetch("/api/auth/password-reset/confirm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: view.token, newPassword }) });
      const { code = "" }: { readonly code?: string } = response.ok ? {} : await response.json();
      if (response.ok || code === "RESET_LINK_INVALID") {
        setView({ step: response.ok ? "done" : "expired" });
        setNewPassword("");
        setRepeated("");
      } else setNotice(RETRY[code] ?? "tryAgain");
    } catch {
      setNotice("connection");
    }
    setPending(false);
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-4 text-white">
      <div className="w-full max-w-md space-y-5 break-keep rounded-2xl border border-white/10 bg-zinc-900/50 p-6">
        <h1 className="text-2xl font-bold">{t.resetTitle}</h1>
        {view.step === "form" ? (
          <form onSubmit={save} className="space-y-4">
            <label className="block text-sm font-medium">{t.newPassword}
              <input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className={FIELD} />
            </label>
            <label className="block text-sm font-medium">{t.repeatPassword}
              <input type="password" autoComplete="new-password" value={repeated} onChange={(event) => setRepeated(event.target.value)} className={FIELD} />
            </label>
            <button type="submit" disabled={pending} className="h-12 w-full rounded-lg bg-brand-neon font-bold text-black disabled:opacity-50">{t.resetSave}</button>
            <p role="status" className="min-h-5 text-sm text-zinc-300">{notice && t[notice].replace("{count}", String(MIN_PASSWORD_LENGTH))}</p>
            {notice === "forgotEmailSoon" && <Link href="/forgot-password" className={LINK}>{t.forgotPassword}</Link>}
          </form>
        ) : (
          <>
            <p role="status" className="text-sm text-zinc-300">{t[({ loading: "loading", missing: "resetOpenLink", expired: "resetExpired", done: "resetDone" } as const)[view.step]]}</p>
            {view.step === "done" && <Link href="/login" className={LINK}>{t.login}</Link>}
            {(view.step === "missing" || view.step === "expired") && <Link href="/forgot-password" className={LINK}>{t.resetAgain}</Link>}
          </>
        )}
      </div>
    </main>
  );
}
