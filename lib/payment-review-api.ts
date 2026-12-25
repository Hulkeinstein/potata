import { commerceSchemaReady } from "@/lib/commerce-schema";
import 'server-only';
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { isAdmin } from '@/lib/admin';
import { hasPassword } from '@/lib/password';
import { prisma } from '@/lib/prisma';

export const paymentReviewPrivateHeaders = { 'Cache-Control': 'private, no-store' };
export async function paymentReviewAdmin() {
  const session = await auth();
  if (!session?.user?.id) return { error: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: paymentReviewPrivateHeaders }) };
  if (!isAdmin(session.user.email)) return { error: NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403, headers: paymentReviewPrivateHeaders }) };
  if (!commerceSchemaReady()) return { error: NextResponse.json({ success: false, code: 'COMMERCE_SCHEMA_UNAVAILABLE', error: '거래 DB 준비 전입니다.' }, { status: 503, headers: paymentReviewPrivateHeaders }) };
  return { actorId: session.user.id };
}
export async function paymentReviewReauthMethod(actorId: string): Promise<'PASSWORD' | 'GOOGLE'> {
  const user = await prisma.user.findUnique({ where: { id: actorId }, select: { passwordHash: true } });
  return hasPassword(user?.passwordHash) ? 'PASSWORD' : 'GOOGLE';
}
