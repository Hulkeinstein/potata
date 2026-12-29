"use client";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { authMessages } from "@/lib/i18n/auth-messages";
import { signIn } from "next-auth/react";
import Link from "next/link";

export default function ForgotPasswordPage() {
  const { locale } = useLanguage();
  const t = authMessages[locale];
  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-4 text-white">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-white/10 bg-zinc-900/50 p-6">
        <h1 className="text-2xl font-bold">{t.forgotPassword}</h1>
        <p className="text-sm text-zinc-300">{t.forgotGoogle}</p>
        <button
          type="button"
          onClick={() => void signIn("google", { redirectTo: "/mypage/settings#account-security" }, { prompt: "select_account" })}
          className="h-12 w-full rounded-lg bg-white font-bold text-black"
        >
          {t.google}
        </button>
        <p className="text-sm text-zinc-400">{t.forgotEmailSoon}</p>
        <Link href="/login" className="inline-flex min-h-11 items-center text-sm text-zinc-400 underline hover:text-white">{t.backToLogin}</Link>
      </div>
    </main>
  );
}
