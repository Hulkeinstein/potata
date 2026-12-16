import { commerceSchemaReady } from "@/lib/commerce-schema";
import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { expireOrderReservations } from '@/lib/order-service';
import { INTERNAL_ERROR_MESSAGE } from '@/lib/api-errors';
import { logServerError, logServerInfo } from '@/lib/server-log';

export async function POST(req: NextRequest) {
  const secret = process.env.ORDER_RESERVATION_JOB_SECRET;
  if (!secret || secret.length < 32) return NextResponse.json({ success: false, error: 'Job is not configured.' }, { status: 503 });
  const actual = Buffer.from(req.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  if (!commerceSchemaReady()) return NextResponse.json({ success: false, code: 'COMMERCE_SCHEMA_UNAVAILABLE', error: 'Commerce schema is not ready.' }, { status: 503 });
  try {
    const data = await expireOrderReservations();
    logServerInfo('[orders expiry] done', { processed: data.processed, released: data.released, batchLimit: data.batchLimit });
    return NextResponse.json({ success: true, data });
  }
  catch (error) {
    logServerError('[orders expiry] failed', error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
