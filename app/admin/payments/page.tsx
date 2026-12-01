export const dynamic = "force-dynamic";

import { commerceSchemaReady } from '@/lib/commerce-schema';
import { AdminPaymentReviews } from '@/components/admin/AdminPaymentReviews';

export default function AdminPaymentsPage() {
  return <main className="min-h-screen bg-black px-4 py-10 text-white"><div className="mx-auto max-w-6xl space-y-6">
    <header><h1 className="text-3xl font-black">결제 검토</h1><p className="mt-2 text-sm text-zinc-400">불일치·지연 성공을 확인하고 대조 이력을 남깁니다. 기록 완료는 결제 확정·환불·출고 승인이 아닙니다.</p></header>
    {commerceSchemaReady() ? <AdminPaymentReviews /> : <p role="status" className="rounded-xl border border-white/10 p-5 text-zinc-300">결제 검토 기능은 운영 준비가 끝난 뒤 활성화됩니다.</p>}
  </div></main>;
}
