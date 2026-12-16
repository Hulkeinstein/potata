import { commerceSchemaReady } from "@/lib/commerce-schema";
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { INTERNAL_ERROR_MESSAGE } from '@/lib/api-errors';
import { logServerError } from '@/lib/server-log';

type Context = { params: Promise<{ id: string }> };
const privateHeaders = { 'Cache-Control': 'private, no-store' };

// No provider has been selected. Never accept a client-selected PSP or a client
// claim of success, and never create a pretend payment session.
export async function POST(_req: NextRequest, context: Context) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: privateHeaders });
    const { id } = await context.params;
    if (!id || id.length > 128) return NextResponse.json({ success: false, error: 'Invalid order.' }, { status: 400, headers: privateHeaders });
    return NextResponse.json({ success: false, code: 'PAYMENT_UNAVAILABLE', error: 'Payments are not available yet.' }, { status: 503, headers: privateHeaders });
  } catch (error) {
    logServerError('[order payment POST] failed', error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500, headers: privateHeaders });
  }
}

export async function GET(_req: NextRequest, context: Context) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: privateHeaders });
    const { id } = await context.params;
    if (!id || id.length > 128) return NextResponse.json({ success: false, error: 'Invalid order.' }, { status: 400, headers: privateHeaders });
    if (!commerceSchemaReady()) return NextResponse.json({ success: false, code: 'COMMERCE_SCHEMA_UNAVAILABLE', error: 'Payments are not available yet.' }, { status: 503, headers: privateHeaders });
    const order = await prisma.order.findFirst({
      where: { id, userId: session.user.id },
      select: { id: true, status: true, paymentAttempt: { select: { id: true, status: true, amountMinor: true, currency: true, createdAt: true, updatedAt: true } } },
    });
    if (!order) return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404, headers: privateHeaders });
    return NextResponse.json({ success: true, data: { orderId: order.id, orderStatus: order.status, payment: order.paymentAttempt } }, { headers: privateHeaders });
  } catch (error) {
    logServerError('[order payment GET] failed', error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500, headers: privateHeaders });
  }
}
