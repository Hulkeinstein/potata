"use client";

import { reloadPage } from "@/lib/reload-page";

export default function AdminError({ error }: { readonly error: Error & { readonly digest?: string }; readonly reset: () => void }) {
  return <section role="alert" className="mx-auto my-10 max-w-xl rounded-lg border border-zinc-800 bg-zinc-950 p-6 text-white">
    <h1 className="text-xl font-bold">관리자 데이터를 불러오지 못했습니다.</h1>
    <p className="mt-2 text-sm leading-6 text-zinc-400">일시적으로 조회할 수 없습니다. 잠시 후 다시 시도해 주세요. 실제 현황을 확인하기 전까지 수치를 표시하지 않습니다.</p>
    {/* digest는 서버 로그(onRequestError)와 대조하는 값이다. 오류 문장은 보여 주지 않는다. */}
    {error.digest && <p className="mt-3 break-all font-mono text-xs text-zinc-500">오류 번호: {error.digest} — 서버 로그에서 같은 번호를 찾으면 원인 위치를 알 수 있습니다.</p>}
    {/* reset은 서버에 다시 묻지 않는다 — 새로고침해야 서버 화면과 로그인 상태를 다시 읽는다. */}
    <button type="button" onClick={reloadPage} className="mt-5 rounded bg-brand-neon px-4 py-2.5 font-bold text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-neon">다시 시도</button>
  </section>;
}
