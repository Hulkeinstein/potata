import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { prisma } from "@/lib/prisma";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import type { WishlistToggleRequest } from "@/types";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";

// GET: 본인 위시리스트 productId 목록 (session.user.id만 신뢰)
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const rows = await prisma.wishlistItem.findMany({
      where: { userId: session.user.id },
      select: { productId: true },
    });

    return NextResponse.json(
      { success: true, data: { productIds: rows.map((r) => r.productId) } },
      { status: 200 }
    );
  } catch (error) {
    logServerError("[wishlist GET] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 }
    );
  }
}

function missingProduct() {
  return NextResponse.json(
    { success: false, error: "존재하지 않는 상품입니다." },
    { status: 400 }
  );
}

// POST: 있으면 삭제(liked:false), 없으면 생성(liked:true)
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }
    const userId = session.user.id;

    const parsedBody = await readJsonBody<Partial<WishlistToggleRequest>>(req);
    if (!parsedBody.ok) return requestBodyErrorResponse(parsedBody.error);
    const body = parsedBody.value;
    const productId = typeof body.productId === "string" ? body.productId.trim() : "";
    if (!productId) {
      return NextResponse.json(
        { success: false, error: "productId가 필요합니다." },
        { status: 400 }
      );
    }

    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });
    if (!product) return missingProduct();

    return await writeAsMember({ self: userId }, async (tx) => {
      const existing = await tx.wishlistItem.findUnique({
        where: { userId_productId: { userId, productId } },
      });

      if (existing) {
        await tx.wishlistItem.delete({ where: { id: existing.id } });
        return NextResponse.json(
          { success: true, data: { productId, liked: false } },
          { status: 200 }
        );
      }

      // 멀티탭/연타 경쟁 시 unique 충돌은 skipDuplicates로 멱등 흡수(liked:true로 수렴)
      await tx.wishlistItem.createMany({
        data: [{ userId, productId }],
        skipDuplicates: true,
      });
      return NextResponse.json(
        { success: true, data: { productId, liked: true } },
        { status: 200 }
      );
    });
  } catch (error) {
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    // 조회한 뒤 상품이 삭제된 경우도 같은 응답을 준다.
    if (error && typeof error === "object" && "code" in error && error.code === "P2003") return missingProduct();
    logServerError("[wishlist POST] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 }
    );
  }
}
