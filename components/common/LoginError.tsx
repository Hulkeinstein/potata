"use client";

import { CircleAlert, Home, LogIn } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { authMessages } from "@/lib/i18n/auth-messages";

export function LoginError() {
  const { locale } = useLanguage();
  const t = authMessages[locale];

  return (
    <div role="status" className="min-h-screen bg-white flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center">
        <div className="mb-8 flex justify-center">
          <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center">
            <CircleAlert className="w-10 h-10 text-gray-500" />
          </div>
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">{t.loginErrorTitle}</h1>
        <p className="text-gray-600 mb-8">{t.loginErrorHint}</p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/login"
            className="inline-flex items-center justify-center gap-2 px-4 py-3 bg-black text-white font-bold rounded-full hover:bg-gray-800 transition-colors"
          >
            <LogIn className="w-4 h-4 shrink-0" />
            {t.backToLogin}
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 px-4 py-3 border border-gray-200 text-gray-700 font-bold rounded-full hover:bg-gray-50 transition-colors"
          >
            <Home className="w-4 h-4 shrink-0" />
            {t.guest}
          </Link>
        </div>
      </div>
    </div>
  );
}
