import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { auth } from "@/auth";
import { isAdmin } from "@/lib/admin";
import { parseInventoryAdjustmentInput } from "@/lib/inventory-adjustment-contract";
import { adjustInventory, InventoryAdjustmentError, listVariantInventoryAdjustments } from "@/lib/inventory-adjustment-service";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";

async function adminId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id && isAdmin(session.user.email) ? session.user.id : null;
}

export async function GET(request: NextRequest) {
  if (!(await adminId())) return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
  const variantId = request.nextUrl.searchParams.get("variantId")?.trim();
  if (!variantId) return NextResponse.json({ success: false, error: "variantId is required" }, { status: 400 });
  return NextResponse.json({ success: true, data: await listVariantInventoryAdjustments(variantId, request.nextUrl.searchParams.get("cursor") ?? undefined) });
}

export async function POST(request: NextRequest) {
  const actorId = await adminId();
  if (!actorId) return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
  try {
    const parsedBody = await readJsonBody<unknown>(request);
    if (!parsedBody.ok) {
      if (parsedBody.error === "too_large") return requestBodyErrorResponse("too_large");
      return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 });
    }
    const parsed = parseInventoryAdjustmentInput(parsedBody.value);
    if (!parsed.ok) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    const adjustment = await adjustInventory(actorId, parsed.value);
    revalidateTag("products", { expire: 0 });
    return NextResponse.json({ success: true, data: adjustment });
  } catch (error) {
    if (error instanceof InventoryAdjustmentError) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    logServerError("[admin inventory adjustment] error", error);
    return NextResponse.json({ success: false, error: "Inventory adjustment failed" }, { status: 500 });
  }
}
