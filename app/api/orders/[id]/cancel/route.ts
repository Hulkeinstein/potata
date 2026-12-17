import { commerceSchemaReady } from "@/lib/commerce-schema";
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { cancelReservedOrder, OrderServiceError } from '@/lib/order-service';
import { INTERNAL_ERROR_MESSAGE } from '@/lib/api-errors';
import { logServerError } from '@/lib/server-log';

export async function POST(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!commerceSchemaReady()) return NextResponse.json({ success: false, code: 'COMMERCE_SCHEMA_UNAVAILABLE', error: '거래 DB 준비 전입니다.' }, { status: 503 });
    const { id } = await context.params;
    if (!id || id.length > 128) return NextResponse.json({ success: false, error: 'Invalid order.' }, { status: 400 });
    return NextResponse.json({ success: true, data: await cancelReservedOrder(session.user.id, id) });
  } catch (error) {
    if (error instanceof OrderServiceError) return NextResponse.json({ success: false, code: error.code, error: error.message }, { status: error.status });
    logServerError('[orders cancel] failed', error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
