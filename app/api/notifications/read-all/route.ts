import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { logServerError } from "@/lib/server-log";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";

export async function PATCH() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;
    const result = await writeAsMember({ self: userId }, (tx) =>
      tx.notification.updateMany({
        where: { recipientId: userId, readAt: null },
        data: { readAt: new Date() },
      })
    );
    return NextResponse.json({ success: true, data: { updatedCount: result.count } });
  } catch (error) {
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[notifications read-all PATCH] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
