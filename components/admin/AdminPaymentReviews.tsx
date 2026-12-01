'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { signIn } from 'next-auth/react';
import type { PaymentReviewDetail, PaymentReviewList, PaymentReviewStatus } from '@/lib/payment-review-contract';

type Reauth = 'PASSWORD' | 'GOOGLE';
type List = PaymentReviewList & { reauthMethod: Reauth };
type Detail = PaymentReviewDetail & { reauthMethod: Reauth };
const INPUT = 'mt-1 block w-full rounded-lg border border-white/20 bg-zinc-950 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-brand-neon';
const BUTTON = 'rounded-lg border border-white/20 px-3 py-2 text-sm font-semibold disabled:opacity-40';
const REVIEW_LABELS: Record<PaymentReviewStatus, string> = { OPEN: '확인 필요', IN_PROGRESS: '대조 중', REVIEWED: '대조 기록 완료' };
function money(amount: number, currency: string) { return new Intl.NumberFormat('en-AE', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount / 100); }
function date(value: string) { return `${new Date(value).toLocaleString('ko-KR', { timeZone: 'UTC' })} UTC`; }
class RequestError extends Error { constructor(readonly status: number) { super('Request failed'); } }
async function data<T>(response: Response): Promise<T> {
  const value: unknown = await response.json();
  if (!response.ok || !value || typeof value !== 'object' || !('success' in value) || value.success !== true || !('data' in value) || !value.data) throw new RequestError(response.status);
  return value.data as T;
}

export function AdminPaymentReviews() {
  const [filter, setFilter] = useState('OPEN');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailRefresh, setDetailRefresh] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [moreLoading, setMoreLoading] = useState(false);
  const [disposition, setDisposition] = useState<PaymentReviewStatus>('IN_PROGRESS');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [googleReady, setGoogleReady] = useState(false);
  const [reauthBusy, setReauthBusy] = useState(false);
  const lock = useRef(false);
  const currentId = useRef(selected);
  const retry = useRef<{ signature: string; key: string } | null>(null);

  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    const params = new URLSearchParams({ status: filter, q: search, page: String(page) });
    fetch(`/api/admin/payment-reviews?${params}`, { signal: abort.signal, cache: 'no-store' })
      .then(response => data<List>(response)).then(result => {
        if (!Array.isArray(result.items)) throw new Error('Invalid list');
        if (active) { setList(result); setListError(false); setLoading(false); }
      }).catch(() => { if (active) { setListError(true); setLoading(false); } });
    return () => { active = false; abort.abort(); };
  }, [filter, search, page, refresh]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    const abort = new AbortController();
    fetch(`/api/admin/payment-reviews/${encodeURIComponent(selected)}`, { signal: abort.signal, cache: 'no-store' })
      .then(response => data<Detail>(response)).then(result => {
        if (!result.attempt || !result.events || !result.history) throw new Error('Invalid detail');
        if (active) { setDetail(result); setDetailError(false); setDetailLoading(false); }
      }).catch(() => { if (active) { setDetailError(true); setDetailLoading(false); } });
    return () => { active = false; abort.abort(); };
  }, [selected, detailRefresh]);

  function reloadList() { setLoading(true); setRefresh(value => value + 1); }
  function reloadDetail() { setDetailLoading(true); setDetailRefresh(value => value + 1); }
  function select(id: string) {
    if (saving) return;
    if (currentId.current === id) { reloadDetail(); return; }
    currentId.current = id; setMoreLoading(false);
    setSelected(id); setDetail(null); setDetailLoading(true); setDetailError(false);
    setNote(''); setReference(''); setPassword(''); setDisposition('IN_PROGRESS'); setMessage(''); retry.current = null;
  }
  async function more(kind: 'events' | 'history') {
    if (!detail || moreLoading) return;
    const cursor = detail[kind].nextCursor;
    if (!cursor) return;
    const id = detail.attempt.id;
    setMoreLoading(true); setMessage('');
    try {
      const params = new URLSearchParams({ [kind === 'events' ? 'eventCursor' : 'historyCursor']: cursor });
      const next = await data<Detail>(await fetch(`/api/admin/payment-reviews/${encodeURIComponent(id)}?${params}`, { cache: 'no-store' }));
      if (currentId.current === id) setDetail(previous => previous ? { ...previous, [kind]: { items: [...previous[kind].items, ...next[kind].items.filter(item => !previous[kind].items.some(old => old.id === item.id))], nextCursor: next[kind].nextCursor } } : previous);
    } catch { if (currentId.current === id) setMessage('추가 이력을 불러오지 못했습니다. 다시 시도해 주세요.'); }
    finally { if (currentId.current === id) setMoreLoading(false); }
  }
  async function beginGoogle() {
    setReauthBusy(true); setMessage('');
    try {
      const response = await fetch('/api/admin/payment-reviews/reauth/google/start', { method: 'POST' });
      if (!response.ok) throw new Error('Reauthentication failed');
      await signIn('google', { redirectTo: `${window.location.origin}/api/admin/payment-reviews/reauth/google/complete` }, { prompt: 'login', max_age: '0' });
    } catch { setMessage('Google 재인증을 시작하지 못했습니다. 다시 시도해 주세요.'); }
    finally { setReauthBusy(false); }
  }
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('stepUp');
    // URL is only feedback. The server consumes its scoped HttpOnly proof.
    Promise.resolve().then(() => {
      if (result === 'done') setGoogleReady(true);
      if (result === 'failed') setMessage('Google 재인증에 실패했습니다. 다시 시도해 주세요.');
    });
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || detailLoading || lock.current) return;
    if (detail.reauthMethod === 'GOOGLE' && !googleReady) { setMessage('먼저 Google 재인증을 완료해 주세요.'); return; }
    lock.current = true; setSaving(true); setMessage('');
    const id = detail.attempt.id;
    const command = { disposition, note: note.trim(), ...(reference.trim() ? { reference: reference.trim() } : {}), expectedRevision: detail.attempt.reviewRevision };
    const signature = JSON.stringify({ id, ...command });
    if (retry.current?.signature !== signature) retry.current = { signature, key: crypto.randomUUID() };
    try {
      const response = await fetch(`/api/admin/payment-reviews/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...command, idempotencyKey: retry.current.key, ...(detail.reauthMethod === 'PASSWORD' ? { reauthPassword: password } : {}) }) });
      await data<unknown>(response);
      if (currentId.current === id) {
        setNote(''); setReference(''); retry.current = null; setMessage('대조 기록을 저장했습니다. 결제·주문·재고 상태는 변경하지 않았습니다.');
        reloadDetail(); reloadList();
      }
    } catch (error) {
      if (currentId.current === id) setMessage(error instanceof RequestError && error.status === 409 ? '다른 검토나 새 결제 이벤트가 반영됐습니다. 최신 상세를 확인한 뒤 다시 기록하세요. 입력 내용은 유지됩니다.' : error instanceof RequestError && error.status === 403 ? '관리자 재인증이 필요합니다. 다시 인증한 뒤 저장해 주세요.' : error instanceof RequestError && error.status === 429 ? '재인증 시도가 제한되었습니다. 잠시 후 다시 시도해 주세요.' : '기록을 저장하지 못했습니다. 입력 내용은 유지됩니다. 다시 시도해 주세요.');
    } finally { lock.current = false; setSaving(false); setPassword(''); setGoogleReady(false); }
  }

  return <div className="space-y-6">
    <form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); setLoading(true); setPage(1); setSearch(query); setRefresh(value => value + 1); }}>
      <label className="text-sm">검토 상태<select className={INPUT} value={filter} disabled={saving} onChange={event => { setLoading(true); setPage(1); setFilter(event.target.value); }}><option value="OPEN">확인 필요·대조 중</option><option value="IN_PROGRESS">대조 중</option><option value="REVIEWED">대조 기록 완료</option><option value="ALL">전체 검토 대상</option></select></label>
      <label className="min-w-60 flex-1 text-sm">주문·결제 ID 검색<input className={INPUT} value={query} maxLength={100} onChange={event => setQuery(event.target.value)} /></label>
      <button className={BUTTON} disabled={saving}>검색</button><button className={BUTTON} type="button" disabled={saving} onClick={reloadList}>목록 새로고침</button>
    </form>
    {loading ? <p role="status">검토 목록을 불러오는 중입니다.</p> : listError ? <div role="alert"><p>검토 목록을 불러오지 못했습니다.</p><button className={`${BUTTON} mt-2`} onClick={reloadList}>목록 다시 시도</button></div> : list && <section aria-label="결제 검토 목록" className="space-y-3">
      <p className="text-sm text-zinc-400">검토 대상 {list.total}건</p>
      {list.items.length === 0 ? <p className="rounded-xl border border-white/10 p-5">해당 조건의 결제 검토 대상이 없습니다.</p> : <ul className="grid gap-3 md:grid-cols-2">{list.items.map(item => <li key={item.id}><button className={`w-full rounded-xl border p-4 text-left ${selected === item.id ? 'border-brand-neon' : 'border-white/15'}`} disabled={saving} onClick={() => select(item.id)} aria-pressed={selected === item.id}>
        <span className="block font-semibold break-all">{item.orderId}</span><span className="mt-1 block text-sm text-zinc-400">{item.provider} · {money(item.amountMinor, item.currency)}</span><span className="mt-2 block text-sm">{REVIEW_LABELS[item.reviewStatus]} · {item.status}</span><span className="block text-xs text-amber-300 break-all">{item.reviewReason ?? item.lastEvent?.result ?? '확인 필요'}</span>
      </button></li>)}</ul>}
      <div className="flex items-center gap-3"><button className={BUTTON} disabled={page <= 1 || saving} onClick={() => { setLoading(true); setPage(value => value - 1); }}>이전 페이지</button><span className="text-sm">{list.page} 페이지</span><button className={BUTTON} disabled={list.page * list.pageSize >= list.total || saving} onClick={() => { setLoading(true); setPage(value => value + 1); }}>다음 페이지</button></div>
    </section>}
    {selected && <section aria-label="결제 검토 상세" className="space-y-5 rounded-xl border border-white/15 p-5">
      <div className="flex flex-wrap justify-between gap-3"><h2 className="text-xl font-bold">결제 상세와 대조 이력</h2><button type="button" className={BUTTON} onClick={reloadDetail} disabled={saving || detailLoading}>최신 상세 확인</button></div>
      {detailLoading ? <p role="status">상세를 불러오는 중입니다.</p> : detailError ? <div role="alert">상세를 불러오지 못했습니다.<button className={`${BUTTON} ml-3`} onClick={reloadDetail}>상세 다시 시도</button></div> : detail && <>
        <dl className="grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-zinc-400">주문 ID</dt><dd className="break-all">{detail.attempt.orderId}</dd></div><div><dt className="text-zinc-400">결제 시도 ID</dt><dd className="break-all">{detail.attempt.id}</dd></div><div><dt className="text-zinc-400">결제사·외부 결제 ID</dt><dd className="break-all">{detail.attempt.provider} · {detail.attempt.externalPaymentId ?? '연결 전'}</dd></div><div><dt className="text-zinc-400">서버 결제 금액</dt><dd>{money(detail.attempt.amountMinor, detail.attempt.currency)}</dd></div><div><dt className="text-zinc-400">결제·주문·예약 상태</dt><dd>{detail.attempt.status} / {detail.attempt.order.status} / {detail.attempt.order.reservationStatus}</dd></div><div><dt className="text-zinc-400">검토 사유·버전</dt><dd>{detail.attempt.reviewReason ?? '이벤트 불일치'} · {detail.attempt.reviewRevision}</dd></div></dl>
        <section><h3 className="font-bold">결제 이벤트</h3>{detail.events.items.length === 0 ? <p className="mt-2 text-sm text-zinc-400">기록된 결제 이벤트가 없습니다.</p> : <ul className="mt-2 space-y-2">{detail.events.items.map(item => <li key={item.id} className="rounded-lg bg-zinc-900 p-3 text-sm"><p className="break-all">{item.eventId} · {item.kind} · {item.result}</p><p className="break-all text-zinc-400">{item.externalPaymentId} · {money(item.amountMinor, item.currency)} · {date(item.createdAt)}</p></li>)}</ul>}{detail.events.nextCursor && <button className={`${BUTTON} mt-3`} disabled={moreLoading || saving} onClick={() => void more('events')}>이벤트 더 보기</button>}</section>
        <section><h3 className="font-bold">대조 이력</h3>{detail.history.items.length === 0 ? <p className="mt-2 text-sm text-zinc-400">아직 대조 이력이 없습니다.</p> : <ol className="mt-2 space-y-2">{detail.history.items.map(item => <li key={item.id} className="rounded-lg bg-zinc-900 p-3 text-sm"><p>{item.actorName} · {REVIEW_LABELS[item.previousStatus]} → {REVIEW_LABELS[item.disposition]} · {date(item.createdAt)}</p><p className="mt-1 whitespace-pre-wrap break-words">{item.note}</p>{item.reference && <p className="break-all text-zinc-400">참조: {item.reference}</p>}<p className="text-xs text-zinc-500">기록 당시: {item.paymentStatus} / {item.orderStatus} / {item.reservationStatus} · 검토 버전 {item.expectedRevision}</p></li>)}</ol>}{detail.history.nextCursor && <button className={`${BUTTON} mt-3`} disabled={moreLoading || saving} onClick={() => void more('history')}>대조 이력 더 보기</button>}</section>
        <form onSubmit={event => void submit(event)} className="space-y-4 border-t border-white/10 pt-5">
          <p className="text-sm text-amber-200">대조 기록만 저장합니다. 결제 확정·환불·출고 승인이나 주문·재고 변경은 수행하지 않습니다. 새 불일치 이벤트가 오면 다시 확인 필요로 표시됩니다.</p>
          <label className="block text-sm">대조 결과<select className={INPUT} value={disposition} disabled={saving} onChange={event => setDisposition(event.target.value as PaymentReviewStatus)}>{Object.entries(REVIEW_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="block text-sm">대조 메모<textarea className={INPUT} required minLength={10} maxLength={1000} rows={3} disabled={saving} value={note} onChange={event => setNote(event.target.value)} /></label>
          <label className="block text-sm">참조 번호 (선택)<input className={INPUT} maxLength={200} disabled={saving} value={reference} onChange={event => setReference(event.target.value)} /></label>
          <p className="text-xs text-zinc-400">카드정보·비밀번호·고객 주소는 메모에 입력하지 마세요.</p>
          {detail.reauthMethod === 'PASSWORD' ? <label className="block text-sm">관리자 비밀번호<input className={INPUT} type="password" autoComplete="current-password" required maxLength={200} value={password} disabled={saving} onChange={event => setPassword(event.target.value)} /></label> : <button className={BUTTON} type="button" disabled={saving || reauthBusy} onClick={() => void beginGoogle()}>{googleReady ? 'Google 재인증 완료' : 'Google로 관리자 재인증'}</button>}
          <button className="rounded-lg bg-brand-neon px-4 py-2 font-bold text-black disabled:opacity-40" disabled={saving || (detail.reauthMethod === 'GOOGLE' && !googleReady)}>{saving ? '기록 저장 중...' : '대조 기록 저장'}</button>
        </form>
      </>}
      {message && <p role="status" className="text-sm text-amber-200">{message}</p>}
    </section>}
    {!selected && message && <p role="status">{message}</p>}
  </div>;
}
