"use client";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { authMessages, type AuthMessageKey } from "@/lib/i18n/auth-messages";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

const NOTICES: Partial<Record<number, AuthMessageKey>> = { 200: "resetSent", 400: "invalidEmail", 429: "resetLimited" };

export function ForgotPasswordForm({ emailOpen }: { readonly emailOpen: boolean }) {
  const { locale } = useLanguage();
  const t = authMessages[locale];
  const [open, setOpen] = useState(emailOpen);
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<AuthMessageKey | null>(null);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setNotice("processing");
    try {
      const { status } = await fetch("/api/auth/password-reset/request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      if (status === 503) setOpen(false);
      else setNotice(NOTICES[status] ?? "tryAgain");
    } catch {
      setNotice("connection");
    }
    setPending(false);
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-4 text-white">
      <div className="w-full max-w-md space-y-5 break-keep rounded-2xl border border-white/10 bg-zinc-900/50 p-6">
        <h1 className="text-2xl font-bold">{t.forgotPassword}</h1>
        {open && (
          <form onSubmit={send} className="space-y-4 border-b border-white/10 pb-5">
            <p className="text-sm text-zinc-300">{t.resetHint}</p>
            <label className="block text-sm font-medium">{t.email}
              <input type="email" required maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 h-12 w-full rounded-lg border border-white/10 bg-black px-3" />
            </label>
            <button type="submit" disabled={pending} className="h-12 w-full rounded-lg bg-brand-neon font-bold text-black disabled:opacity-50">{t.resetSend}</button>
            <p role="status" className="min-h-5 text-sm text-zinc-300">{notice && t[notice]}</p>
          </form>
        )}
        <p className="text-sm text-zinc-300">{t.forgotGoogle}</p>
        <button
          type="button"
          onClick={() => void signIn("google", { redirectTo: "/mypage/settings#account-security" }, { prompt: "select_account" })}
          className="h-12 w-full rounded-lg bg-white font-bold text-black"
        >
          {t.google}
        </button>
        {!open && <p role="status" className="text-sm text-zinc-400">{t.forgotEmailSoon}</p>}
        <Link href="/login" className="inline-flex min-h-11 items-center text-sm text-zinc-400 underline hover:text-white">{t.backToLogin}</Link>
      </div>
    </main>
  );
}
