import { NextResponse } from "next/server";
import Replicate from "replicate";
import { auth } from "@/auth";
import { consumeRateLimit } from "@/lib/rate-limit";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { requireCompletedProfile } from "@/lib/onboarding-gate";
import { logServerError } from "@/lib/server-log";

const replicate = new Replicate({
    auth: process.env.REPLICATE_API_TOKEN,
});

// 허용 입력: data:image/* 또는 https URL만. base64 폭주 방지 상한(~10MB).
const MAX_IMAGE_LENGTH = 10 * 1024 * 1024;
// 본문에는 userImage·productImage 두 장이 base64 data URL 그대로 실린다.
// 기본 JSON 상한(100KB)을 쓰면 실제 사진은 전부 막히므로, 장당 상한에서 직접 파생한다.
const MAX_TRY_ON_BODY_BYTES = 2 * MAX_IMAGE_LENGTH + 64 * 1024;
function isAllowedImage(value: unknown): value is string {
    return (
        typeof value === "string" &&
        value.length > 0 &&
        value.length <= MAX_IMAGE_LENGTH &&
        (value.startsWith("data:image/") || value.startsWith("https://"))
    );
}

const TRY_ON_WINDOW_MS = 60 * 60 * 1000;
const TRY_ON_LIMIT_PER_USER = 20;

export async function POST(req: Request) {
    try {
        // 인증 게이트: 미인증자는 유료 Replicate 호출에 도달하지 못한다.
        // 다른 어떤 체크(서버 설정 등)보다 먼저 둬서 미인증자에게 내부 상태를 노출하지 않는다.
        const session = await auth();
        if (!session?.user?.id) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }
        const profileBlock = await requireCompletedProfile(session.user.id);
        if (profileBlock) return profileBlock;

        // 호출 1건이 곧 비용이다 — 가입만 하면 무한히 돌릴 수 있으면 안 된다.
        if (!(await consumeRateLimit(`try-on:${session.user.id}`, TRY_ON_LIMIT_PER_USER, TRY_ON_WINDOW_MS))) {
            return NextResponse.json(
                { error: "AI 피팅 요청이 너무 잦습니다. 잠시 후 다시 시도해주세요." },
                { status: 429 }
            );
        }

        if (!process.env.REPLICATE_API_TOKEN) {
            console.error("Error: REPLICATE_API_TOKEN is missing. Did you restart the server?");
            return NextResponse.json(
                { error: INTERNAL_ERROR_MESSAGE },
                { status: 500 }
            );
        }

        const parsedBody = await readJsonBody<{
            userImage?: string;
            productImage?: string;
        }>(req, MAX_TRY_ON_BODY_BYTES);
        if (!parsedBody.ok) return requestBodyErrorResponse(parsedBody.error);
        const body = parsedBody.value;
        const { userImage, productImage } = body;

        if (!userImage || !productImage) {
            return NextResponse.json(
                { error: "Missing userImage or productImage" },
                { status: 400 }
            );
        }

        if (!isAllowedImage(userImage) || !isAllowedImage(productImage)) {
            return NextResponse.json(
                { error: "Invalid image input (must be data:image/* or https URL within size limit)" },
                { status: 400 }
            );
        }

        console.log("Starting Replicate Generation...");

        // OOTDiffusion Deployment on Replicate
        // Model: viktorfa/oot_diffusion
        const output = await replicate.run(
            "viktorfa/oot_diffusion:c890e02d8180bde7eeed1a138217ee154d8cdd8769a29f02bd51fea33d268385",
            {
                input: {
                    model_image: userImage,
                    garment_image: productImage,
                    steps: 20,
                    guidance_scale: 2,
                    seed: 0,
                },
            }
        );

        return NextResponse.json({ output });
    } catch (error: unknown) {
        // 응답에는 공통 문구만 싣는다. 로그에도 오류 객체를 통째로 남기지 않는다 — Replicate ApiError 는
        // 요청(Request, Authorization: Bearer 토큰 포함)을 들고 있어 그대로 찍으면 토큰이 로그에 남을 수 있다.
        // message도 남기지 않는다(2026-12-16 결정). Replicate 응답 status 숫자만 함께 남긴다.
        const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
        logServerError("Try-On Error:", error, typeof status === "number" ? { status } : undefined);
        return NextResponse.json({ error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
    }
}
