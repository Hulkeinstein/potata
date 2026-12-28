"use client";
import { useAccountMessage } from "@/components/mypage/AccountText";
import Link from "next/link";
import { AccountSecuritySection } from "@/components/settings/AccountSecuritySection";
import { UserSettingsForm } from "@/components/settings/UserSettingsForm";

export default function SettingsPage() {
  const t = useAccountMessage();
  return (
    <main className="min-h-screen bg-black pb-24 pt-20 text-white">
      <div className="mx-auto max-w-2xl px-4 sm:px-6">
        <Link href="/mypage" className="mb-4 inline-flex min-h-11 items-center text-sm text-zinc-400 hover:text-white">{t("← 마이페이지")}</Link>
        <h1 className="text-3xl font-bold">{t("Settings")}</h1>
        <p className="mb-8 mt-2 text-zinc-400">{t("Potata에서 실제로 사용하는 로컬 계정 설정입니다.")}</p>
        <UserSettingsForm />
        <AccountSecuritySection />
      </div>
    </main>
  );
}
