"use client";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { onboardingMessages, onboardingErrorKey, type OnboardingMessageKey } from "@/lib/i18n/onboarding-messages";
import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { LegalModal } from "@/components/legal/LegalModal";
import { ProfilePhotoField } from "@/components/onboarding/ProfilePhotoField";
import { validateHandle } from "@/lib/handle";
import type { LegalDocumentKey } from "@/lib/legal-documents";
import { LEGAL_VERSION, parseSafeReturnTo } from "@/lib/onboarding";
import { PREFERRED_SIZES } from "@/lib/user-settings";

type ProfileData = { readonly name: string; readonly avatar: string | null; readonly handle: string | null; readonly onboardingCompletedAt: string | null; readonly settings: { readonly preferredSize: string | null; readonly aiCoordinatorEnabled: boolean; readonly heightCm: number | null; readonly weightKg: number | null } };
type ConsentProps = { readonly checked: boolean; readonly onChange: (value: boolean) => void; readonly label: string; readonly documentKey: LegalDocumentKey; readonly onOpen: (key: LegalDocumentKey, trigger: HTMLElement) => void; readonly required?: boolean };

export function ProfileOnboardingForm({ returnTo }: { readonly returnTo: string }) {
  const router = useRouter();
  const { update: updateSession } = useSession();
  const mounted = useRef(true);
  // saving은 다음 렌더부터 보이므로 연속 제출은 ref로 막는다.
  const saveLock = useRef(false);
  const refreshTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(refreshTimer.current);
    };
  }, []);
  const { locale } = useLanguage(); const t = onboardingMessages[locale];
  const [loaded, setLoaded] = useState(false); const [name, setName] = useState(""); const [avatar, setAvatar] = useState<string | null>(null); const [handle, setHandle] = useState(""); const [handleFeedback, setHandleFeedback] = useState<OnboardingMessageKey | null>(null); const [preferredSize, setPreferredSize] = useState(""); const [heightCm, setHeightCm] = useState(""); const [weightKg, setWeightKg] = useState(""); const [aiEnabled, setAiEnabled] = useState(true); const [terms, setTerms] = useState(false); const [privacy, setPrivacy] = useState(false); const [marketing, setMarketing] = useState(false); const [error, setError] = useState<OnboardingMessageKey | null>(null); const [saving, setSaving] = useState(false); const [legalKey, setLegalKey] = useState<LegalDocumentKey | null>(null); const [legalTrigger, setLegalTrigger] = useState<HTMLElement | null>(null);
  useEffect(() => { void fetch("/api/users/me/onboarding").then(async (response) => { if (response.status === 401) return router.replace(`/login?callbackUrl=${encodeURIComponent(`/onboarding/profile?returnTo=${returnTo}`)}`); const result = (await response.json()) as { success: boolean; data?: ProfileData; error?: string }; if (!result.success || !result.data) return setError(onboardingErrorKey(result.error, "loadError")); if (result.data.onboardingCompletedAt) return router.replace(parseSafeReturnTo(returnTo)); setName(result.data.name); setAvatar(result.data.avatar); setHandle(result.data.handle ?? ""); setPreferredSize(result.data.settings.preferredSize ?? ""); setHeightCm(result.data.settings.heightCm?.toString() ?? ""); setWeightKg(result.data.settings.weightKg?.toString() ?? ""); setAiEnabled(result.data.settings.aiCoordinatorEnabled); setLoaded(true); }).catch((caught: unknown) => { if (caught instanceof SyntaxError) setError("loadResponse"); else if (caught instanceof TypeError) setError("network"); else throw caught; }); }, [returnTo, router]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saveLock.current) return;
    const checked = validateHandle(handle);
    if (!checked.ok) return setHandleFeedback(onboardingErrorKey(checked.error, "handleCheckError"));
    saveLock.current = true;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/users/me/onboarding", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, handle, preferredSize: preferredSize || null, heightCm: heightCm === "" ? null : Number(heightCm), weightKg: weightKg === "" ? null : Number(weightKg), aiCoordinatorEnabled: aiEnabled, termsVersion: LEGAL_VERSION, privacyVersion: LEGAL_VERSION, termsAccepted: terms, privacyAccepted: privacy, marketingAccepted: marketing }) });
      const result = (await response.json()) as { success: boolean; error?: string };
      if (!mounted.current) return;
      if (!response.ok || !result.success) return setError(onboardingErrorKey(result.error, "saveError"));

      // 이름은 이미 저장됐으므로 로그인 정보 갱신이 실패하거나 늦어져도 이동한다.
      await Promise.race([
        updateSession({ refreshProfile: true }),
        new Promise<void>((resolve) => { refreshTimer.current = window.setTimeout(resolve, 5000); }),
      ]).catch(() => undefined);
      if (!mounted.current) return;
      router.replace(parseSafeReturnTo(returnTo));
      router.refresh();
    } catch (caught) {
      if (caught instanceof SyntaxError) setError("saveResponse");
      else if (caught instanceof TypeError) setError("network");
      else throw caught;
    } finally {
      window.clearTimeout(refreshTimer.current);
      saveLock.current = false;
      if (mounted.current) setSaving(false);
    }
  }
  async function checkHandle() { const checked = validateHandle(handle); if (!checked.ok) return setHandleFeedback(onboardingErrorKey(checked.error, "handleCheckError")); try { const response = await fetch(`/api/auth/handle/check?handle=${encodeURIComponent(handle)}`); const result = (await response.json()) as { readonly available: boolean }; setHandleFeedback(result.available ? "handleAvailable" : "handleTaken"); } catch (caught) { if (!(caught instanceof TypeError)) throw caught; setHandleFeedback("handleCheckError"); } }
  function openLegal(key: LegalDocumentKey, trigger: HTMLElement) { setLegalTrigger(trigger); setLegalKey(key); }
  if (!loaded && !error) return <p className="text-center text-zinc-400">{t.loading}</p>;
  return <form onSubmit={submit} className="space-y-6">
    <ProfilePhotoField avatar={avatar} onAvatarChange={setAvatar} />
    <section><p className="text-xs font-semibold uppercase tracking-widest text-brand-neon">{t.required}</p><div className="mt-3 grid gap-4 sm:grid-cols-2"><label className="text-sm text-zinc-300">{t.name}<input value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={50} className="mt-1 h-12 w-full rounded-xl border border-white/10 bg-black px-4 text-white" /></label><label className="text-sm text-zinc-300">{t.handle}<div className="mt-1 flex h-12 items-center rounded-xl border border-white/10 bg-black"><span aria-hidden="true" className="pl-4 text-zinc-500">@</span><input aria-label={t.handle} value={handle} onChange={(event) => { setHandle(event.target.value); setHandleFeedback(null); }} onBlur={() => void checkHandle()} required pattern="[a-z0-9_]{3,20}" className="h-full min-w-0 flex-1 bg-transparent px-1 pr-4 text-white outline-none" /></div><span className="mt-1 block text-xs text-zinc-500">{t.handleHint}</span>{handleFeedback && <span role="status" className="mt-1 block text-xs text-zinc-300">{t[handleFeedback]}</span>}</label></div></section>
    <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4"><p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">{t.optional}</p><label className="mt-3 block text-sm text-zinc-300">{t.size}<select value={preferredSize} onChange={(event) => setPreferredSize(event.target.value)} className="mt-1 h-12 w-full rounded-xl border border-white/10 bg-black px-4"><option value="">{t.later}</option>{PREFERRED_SIZES.map((size) => <option key={size}>{size}</option>)}</select></label><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm text-zinc-300">{t.height}<input type="number" min="100" max="250" step="0.1" value={heightCm} onChange={(event) => setHeightCm(event.target.value)} className="mt-1 h-12 w-full rounded-xl border border-white/10 bg-black px-4" /></label><label className="text-sm text-zinc-300">{t.weight}<input type="number" min="25" max="300" step="0.1" value={weightKg} onChange={(event) => setWeightKg(event.target.value)} className="mt-1 h-12 w-full rounded-xl border border-white/10 bg-black px-4" /></label></div><p className="mt-2 text-xs text-zinc-500">{t.fitNote}</p><label className="mt-4 flex gap-3 text-sm text-zinc-300"><input type="checkbox" checked={aiEnabled} onChange={(event) => setAiEnabled(event.target.checked)} />{t.ai}</label></section>
    <section className="space-y-3"><p className="text-xs font-semibold uppercase tracking-widest text-brand-neon">{t.consent} · {LEGAL_VERSION}</p><Consent checked={terms} onChange={setTerms} required label={t.terms} documentKey="terms" onOpen={openLegal} /><Consent checked={privacy} onChange={setPrivacy} required label={t.privacy} documentKey="privacy" onOpen={openLegal} /><Consent checked={marketing} onChange={setMarketing} label={t.marketing} documentKey="marketing" onOpen={openLegal} /><p className="text-xs text-zinc-500">{t.consentNote}</p></section>
    {error && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{t[error]}</p>}<button disabled={saving || !terms || !privacy} className="h-12 w-full rounded-xl bg-brand-neon font-bold text-black disabled:opacity-50">{saving ? t.saving : t.complete}</button>{legalKey && <LegalModal documentKey={legalKey} onClose={() => setLegalKey(null)} returnFocus={legalTrigger} />}
  </form>;
}

function Consent({ checked, onChange, label, documentKey, onOpen, required = false }: ConsentProps) { const { locale } = useLanguage(); const t = onboardingMessages[locale]; return <div className="flex min-h-11 items-center gap-3 rounded-xl border border-white/10 px-4"><input type="checkbox" checked={checked} aria-label={label} required={required} onChange={(event) => onChange(event.target.checked)} /><span className="flex-1 text-sm text-zinc-200">{label}</span><button type="button" aria-label={`${label.replace(/ 동의(?: \(.+\))?$/, "")}${t.fullSuffix}`} onClick={(event) => onOpen(documentKey, event.currentTarget)} className="text-xs text-zinc-400 underline">{t.full}</button></div>; }
