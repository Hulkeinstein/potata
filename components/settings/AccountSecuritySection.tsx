"use client";
import { useAccountMessage } from "@/components/mypage/AccountText";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { AccountSecurityStatus } from "@/lib/account-security";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-constants";
import { authMessages } from "@/lib/i18n/auth-messages";
import { findPasswordProblem } from "@/lib/password-policy";
import { clearCartForSignOut } from "@/store/cart-store";
import type { ApiResponse } from "@/types";
import { signIn, signOut } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

const FIELD = "mt-2 h-12 w-full rounded-lg border border-white/10 bg-black px-3";
const SECONDARY = "min-h-12 w-full rounded-xl border border-white/20 px-4 py-3 text-sm font-bold text-white disabled:opacity-50";

type Notice = { readonly text: string; readonly login?: true };
type Refusal = { readonly success: boolean; readonly code?: string };

export function AccountSecuritySection() {
  const t = useAccountMessage();
  const { locale } = useLanguage();
  const auth = authMessages[locale];
  const router = useRouter();
  const [status, setStatus] = useState<AccountSecurityStatus | null>(null);
  const [notice, setNotice] = useState<Notice>({ text: "" });
  const [pending, setPending] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeated, setRepeated] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/users/me/security");
        const payload: ApiResponse<AccountSecurityStatus> = await response.json();
        if (!active) return;
        if (response.ok && payload.success && payload.data) setStatus(payload.data);
        else setNotice(response.status === 401 ? { text: "다시 로그인해 주세요.", login: true } : { text: "계정 보안 정보를 불러오지 못했습니다." });
      } catch {
        if (active) setNotice({ text: "계정 보안 정보를 불러오지 못했습니다." });
      }
    };
    void load();
    return () => { active = false; };
  }, []);

  const heading = <h2 className="text-lg font-bold">{t("계정 보안")}</h2>;
  const message = (
    <p role="status" className="min-h-5 text-sm text-zinc-300">
      {t(notice.text)} {notice.login && <Link href="/login?callbackUrl=/mypage/settings" className="underline">{auth.login}</Link>}
    </p>
  );
  if (!status) {
    return (
      <section id="account-security" className="mt-6 scroll-mt-24 space-y-3 rounded-2xl border border-white/10 bg-zinc-900/50 p-5">
        {heading}
        {notice.text ? message : <p role="status" className="text-sm text-zinc-400">{t("불러오는 중...")}</p>}
      </section>
    );
  }
  const { email, hasPassword, googleConfirmed, googleAvailable } = status;

  const showRefusal = (httpStatus: number, code: string | undefined) => {
    if (code === "GOOGLE_CONFIRM_REQUIRED") setStatus({ ...status, googleConfirmed: false });
    const texts: Record<string, string> = {
      PASSWORD_SHORT: auth.shortPassword.replace("{count}", String(MIN_PASSWORD_LENGTH)),
      PASSWORD_LONG: auth.longPassword,
      PASSWORD_SAME: "지금과 다른 비밀번호를 입력해 주세요.",
      WRONG_PASSWORD: "현재 비밀번호가 올바르지 않습니다.",
      GOOGLE_CONFIRM_REQUIRED: "Google로 다시 확인해 주세요.",
      CONFIRM_LIMIT: "비밀번호 확인 횟수를 넘었습니다. 다시 로그인한 뒤 시도해 주세요.",
      ACCOUNT_CHANGED: "계정 정보가 방금 바뀌었습니다. 다시 로그인해 주세요.",
      NOT_SIGNED_IN: "다시 로그인해 주세요.",
    };
    setNotice({ text: texts[code ?? ""] ?? "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.", ...(httpStatus === 401 || httpStatus === 409 ? { login: true } : {}) });
  };

  const send = async (path: string, body: object) => {
    if (pending) return;
    setPending(true);
    setNotice({ text: "처리 중입니다." });
    try {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, email }) });
      if (!response.ok) {
        const { code }: Refusal = await response.json();
        showRefusal(response.status, code);
        setPending(false);
        return;
      }
    } catch {
      setNotice({ text: "처리하지 못했습니다. 잠시 후 다시 시도해 주세요." });
      setPending(false);
      return;
    }
    // 서버에서는 이미 모든 로그인이 끝났다. 화면에 남은 것을 정리하고, 정리하지 못해도 로그인 화면으로 간다.
    clearCartForSignOut();
    await signOut({ redirect: false }).catch(() => {});
    router.replace("/login");
  };

  const submitPassword = (event: FormEvent) => {
    event.preventDefault();
    const problem = findPasswordProblem(newPassword);
    if (problem) return showRefusal(400, problem === "short" ? "PASSWORD_SHORT" : "PASSWORD_LONG");
    if (newPassword !== repeated) return setNotice({ text: auth.mismatch });
    // Google 확인을 마쳤으면 그것을 쓴다 — 브라우저가 현재 비밀번호 칸에 옛 비밀번호를 채워 두었을 수 있다.
    if (googleConfirmed) return void send("/api/users/me/password", { method: "google", newPassword });
    if (hasPassword && currentPassword) return void send("/api/users/me/password", { method: "password", currentPassword, newPassword });
    if (!hasPassword) return setNotice({ text: "먼저 Google로 확인해 주세요." });
    setNotice({ text: googleAvailable ? "현재 비밀번호를 입력하거나 Google로 확인해 주세요." : "현재 비밀번호를 입력해 주세요." });
  };

  const signOutEverywhere = () => {
    if (hasPassword && !currentPassword) return setNotice({ text: "현재 비밀번호를 입력해 주세요." });
    void send("/api/users/me/sessions/revoke", hasPassword ? { method: "password", currentPassword } : { method: "google" });
  };

  // 돌아온 뒤 저절로 실행하지 않는다. 회원이 다시 눌러야 한다.
  // 이메일은 요청 주소에 싣지 않는다.
  const confirmWithGoogle = () =>
    void signIn("google", { redirectTo: "/mypage/settings#account-security" }, { prompt: "login", max_age: "0" });

  return (
    <section id="account-security" className="mt-6 scroll-mt-24 space-y-5 break-keep rounded-2xl border border-white/10 bg-zinc-900/50 p-5">
      <div>
        {heading}
        <p className="mt-1 break-all text-sm text-zinc-400">{t("로그인된 이메일")}: {email}</p>
      </div>

      {hasPassword && (
        <label className="block text-sm font-medium">{t("현재 비밀번호")}
          <input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className={FIELD} />
        </label>
      )}
      {googleAvailable && (
        <div className="space-y-2">
          <p className="text-sm text-zinc-400">{t(hasPassword ? "비밀번호를 잊었다면 Google로 확인할 수 있습니다." : "비밀번호를 만들려면 먼저 Google로 확인해 주세요.")}</p>
          <button type="button" onClick={confirmWithGoogle} disabled={pending} className={SECONDARY}>{t("Google로 확인")}</button>
          {googleConfirmed && <p className="text-sm text-brand-neon">{t("Google 확인 완료")}</p>}
        </div>
      )}

      <p className="rounded-lg bg-white/5 p-3 text-sm text-zinc-300">{t("아래 버튼을 누르면 이 기기를 포함한 모든 기기에서 로그아웃됩니다. 다시 로그인해야 합니다.")}</p>

      {(hasPassword || googleAvailable) && (
        <form onSubmit={submitPassword} className="space-y-4">
          <label className="block text-sm font-medium">{t("새 비밀번호")}
            <input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className={FIELD} />
          </label>
          <label className="block text-sm font-medium">{t("새 비밀번호 확인")}
            <input type="password" autoComplete="new-password" value={repeated} onChange={(event) => setRepeated(event.target.value)} className={FIELD} />
          </label>
          <button type="submit" disabled={pending} className={SECONDARY}>{t(hasPassword ? "비밀번호 변경" : "비밀번호 만들기")}</button>
        </form>
      )}

      <div className="space-y-2 border-t border-white/10 pt-5">
        <p className="text-sm text-zinc-400">{t(hasPassword ? "현재 비밀번호가 필요합니다. 비밀번호는 바뀌지 않습니다." : "추가 확인 없이 바로 로그아웃됩니다.")}</p>
        {!hasPassword && !googleAvailable && <p className="text-sm text-amber-300">{t("Google로는 아직 로그인할 수 없는 계정입니다. 지금 로그아웃하면 이메일 재설정이나 가입이 열려 있을 때만 다시 로그인할 수 있습니다.")}</p>}
        <button type="button" onClick={signOutEverywhere} disabled={pending} className={SECONDARY}>{t("모든 기기에서 로그아웃")}</button>
      </div>

      {hasPassword && googleConfirmed && googleAvailable && (
        <div className="space-y-2 border-t border-white/10 pt-5">
          <p className="text-sm text-amber-300">{t("비밀번호 로그인이 꺼지고 다음부터 Google로 로그인합니다.")}</p>
          <button type="button" onClick={() => void send("/api/users/me/sessions/revoke", { method: "google" })} disabled={pending} className={SECONDARY}>{t("예전 비밀번호를 지우고 모든 기기에서 로그아웃")}</button>
        </div>
      )}
      {message}
    </section>
  );
}
