import { NextResponse } from "next/server";
import Replicate from "replicate";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { DAY_MS, consumeRateLimit, consumeSharedRateLimit } from "@/lib/rate-limit";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { requireCompletedProfile } from "@/lib/onboarding-gate";
import { logServerError, logServerInfo, logServerWarn } from "@/lib/server-log";

/** 생성은 보통 3분 안에 끝난다. 현재 요금제(Vercel Hobby)의 함수 실행 상한이 300초다. */
export const maxDuration = 300;
// 함수가 끊기기 전에 생성을 취소하고 응답할 여유를 둔다.
const GENERATION_TIMEOUT_MS = 270_000;

const replicate = new Replicate({
    auth: process.env.REPLICATE_API_TOKEN,
    // 기본값이면 결과가 객체로 와서 JSON 응답에서 빈 값이 된다. 주소 문자열로 받는다.
    useFileOutput: false,
});

// 화면은 사진을 폭 1024 JPEG로 줄여 보내므로 3MB면 넉넉하다.
const MAX_USER_IMAGE_LENGTH = 3 * 1024 * 1024;
// 기본 JSON 상한(100KB)을 쓰면 실제 사진은 전부 막히므로, 사진 1장의 상한에서 직접 파생한다.
const MAX_TRY_ON_BODY_BYTES = MAX_USER_IMAGE_LENGTH + 64 * 1024;
const USER_IMAGE_PREFIXES = ["data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,"];
function isAllowedUserImage(value: unknown): value is string {
    return (
        typeof value === "string" &&
        value.length <= MAX_USER_IMAGE_LENGTH &&
        USER_IMAGE_PREFIXES.some((prefix) => value.startsWith(prefix))
    );
}

/** 모델 결과는 주소 하나이거나 주소 배열이다. 첫 번째 https 주소만 쓴다. */
function firstImageUrl(output: unknown): string | null {
    const first: unknown = Array.isArray(output) ? output[0] : output;
    return typeof first === "string" && first.startsWith("https://") ? first : null;
}

function failure(status: number, code: string, error: string) {
    return NextResponse.json({ error, code }, { status });
}
const timeoutResponse = () => failure(504, "TRY_ON_TIMEOUT", "생성 시간이 너무 오래 걸려 중단했습니다.");

const TRY_ON_WINDOW_MS = 60 * 60 * 1000;
const TRY_ON_LIMIT_PER_USER = 20;
const TRY_ON_DAILY_LIMIT_PER_USER = 10;
const TRY_ON_DAILY_LIMIT_TOTAL = 100;

/** 결과를 받지 못하게 된 생성이 비용을 더 쓰지 않도록 멈춘다. 실패해도 원래 응답은 바꾸지 않는다. */
async function stopGeneration(predictionId: string): Promise<void> {
    try {
        await replicate.predictions.cancel(predictionId);
    } catch (error) {
        logServerWarn("[try-on] cancel failed", error);
    }
}

export async function POST(req: Request) {
    let signal: AbortSignal | undefined;
    let predictionId: string | undefined;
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
            userImage?: unknown;
            productImage?: unknown;
        } | null>(req, MAX_TRY_ON_BODY_BYTES);
        if (!parsedBody.ok) return requestBodyErrorResponse(parsedBody.error);
        const { userImage, productImage } = parsedBody.value ?? {};

        if (!userImage || !productImage) {
            return NextResponse.json(
                { error: "Missing userImage or productImage" },
                { status: 400 }
            );
        }

        if (!isAllowedUserImage(userImage) || typeof productImage !== "string") {
            return NextResponse.json(
                { error: "Invalid image input (userImage must be a JPEG, PNG or WebP data URL within size limit)" },
                { status: 400 }
            );
        }

        const product = await prisma.product.findFirst({
            where: { imageUrl: productImage, isActive: true },
            select: { imageUrl: true },
        });
        if (!product) return failure(400, "TRY_ON_PRODUCT_CHANGED", "상품 정보가 바뀌었습니다. 새로고침해 주세요.");
        // 앱 내부 경로 사진은 모델이 열 수 없다.
        if (!product.imageUrl.startsWith("https://")) {
            return failure(400, "TRY_ON_PRODUCT_UNAVAILABLE", "이 상품은 아직 AI 피팅을 지원하지 않습니다.");
        }

        // 하루 이용 횟수를 모든 서버가 함께 센다. 생성 직전에만 쓰고, 생성이 실패해도 되돌리지 않는다(비용이 이미 났을 수 있다).
        const personal = await consumeSharedRateLimit(`try-on:day:user:${session.user.id}`, TRY_ON_DAILY_LIMIT_PER_USER, DAY_MS);
        if (!personal.allowed) return failure(429, "TRY_ON_DAILY_LIMIT", "오늘 AI 피팅 이용 횟수를 모두 썼습니다.");
        const total = await consumeSharedRateLimit("try-on:day:all", TRY_ON_DAILY_LIMIT_TOTAL, DAY_MS);
        if (!total.allowed) {
            if (total.count === TRY_ON_DAILY_LIMIT_TOTAL + 1) {
                logServerInfo("[try-on] daily total reached", { limit: TRY_ON_DAILY_LIMIT_TOTAL });
            }
            return failure(429, "TRY_ON_DAILY_TOTAL_LIMIT", "오늘 준비된 AI 피팅이 모두 마감되었습니다.");
        }

        // OOTDiffusion Deployment on Replicate
        // Model: viktorfa/oot_diffusion
        signal = AbortSignal.timeout(GENERATION_TIMEOUT_MS);
        const output = await replicate.run(
            "viktorfa/oot_diffusion:c890e02d8180bde7eeed1a138217ee154d8cdd8769a29f02bd51fea33d268385",
            {
                input: {
                    model_image: userImage,
                    garment_image: product.imageUrl,
                    steps: 20,
                    guidance_scale: 2,
                    seed: 0,
                },
                // 기본 대기 방식은 약 60초 뒤 처리 중이면 결과 없이 끝난다. 끝날 때까지 조회한다.
                wait: { mode: "poll" },
                signal,
            },
            (prediction) => {
                predictionId = prediction.id;
            }
        );
        // 여기부터는 생성이 끝났거나 이미 취소되었다.
        predictionId = undefined;

        const imageUrl = firstImageUrl(output);
        if (imageUrl) return NextResponse.json({ output: imageUrl });
        if (signal.aborted) return timeoutResponse();
        throw new TypeError("Try-on finished without an image");
    } catch (error: unknown) {
        // 응답에는 공통 문구만 싣는다. 로그에도 오류 객체를 통째로 남기지 않는다 — Replicate ApiError 는
        // 요청(Request, Authorization: Bearer 토큰 포함)을 들고 있어 그대로 찍으면 토큰이 로그에 남을 수 있다.
        // message도 남기지 않는다(2026-12-16 결정). Replicate 응답 status 숫자만 함께 남긴다.
        const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
        logServerError("Try-On Error:", error, typeof status === "number" ? { status } : undefined);
        if (predictionId) await stopGeneration(predictionId);
        // 취소 요청이 실패해도 이용자에게는 시간 초과로 알린다.
        if (signal?.aborted) return timeoutResponse();
        return NextResponse.json({ error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
    }
}
