import { NextResponse } from "next/server";
import { DAY_MS, consumeRateLimit, consumeSharedRateLimit } from "@/lib/rate-limit";

const TEN_MINUTES_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

interface ActivityRule {
  readonly limit: number;
  readonly windowMs: number;
  readonly code: string;
  readonly error: string;
  /** 하루 한도처럼 모든 서버가 함께 세야 하는 규칙 */
  readonly shared?: true;
}

const TOO_FREQUENT = "요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.";

/** 회원 활동 한도 */
const ACTIVITY_RULES = {
  comment: { limit: 20, windowMs: TEN_MINUTES_MS, code: "COMMENT_TOO_FREQUENT", error: TOO_FREQUENT },
  commentOnPost: { limit: 10, windowMs: HOUR_MS, code: "COMMENT_POST_LIMIT", error: "같은 게시물에는 한 시간에 댓글 10개까지 쓸 수 있습니다." },
  commentDaily: { limit: 100, windowMs: DAY_MS, code: "COMMENT_DAILY_LIMIT", error: "댓글은 하루 100개까지 쓸 수 있습니다.", shared: true },
  question: { limit: 5, windowMs: TEN_MINUTES_MS, code: "QUESTION_TOO_FREQUENT", error: TOO_FREQUENT },
  questionDaily: { limit: 20, windowMs: DAY_MS, code: "QUESTION_DAILY_LIMIT", error: "문의는 하루 20개까지 쓸 수 있습니다.", shared: true },
  /** 문의 수정과 게시물 수정을 합쳐서 센다. */
  edit: { limit: 20, windowMs: TEN_MINUTES_MS, code: "EDIT_TOO_FREQUENT", error: TOO_FREQUENT },
  like: { limit: 100, windowMs: TEN_MINUTES_MS, code: "LIKE_TOO_FREQUENT", error: TOO_FREQUENT },
  /** 같은 대상에 켜고 끄는 것을 합쳐서 센다. */
  likeOnPost: { limit: 6, windowMs: HOUR_MS, code: "LIKE_TOO_FREQUENT", error: TOO_FREQUENT },
  follow: { limit: 30, windowMs: TEN_MINUTES_MS, code: "FOLLOW_TOO_FREQUENT", error: TOO_FREQUENT },
  followOnUser: { limit: 6, windowMs: HOUR_MS, code: "FOLLOW_TOO_FREQUENT", error: TOO_FREQUENT },
  order: { limit: 20, windowMs: TEN_MINUTES_MS, code: "ORDER_TOO_FREQUENT", error: TOO_FREQUENT },
  /** 이미 저장된 주문을 같은 key로 다시 보내는 요청 */
  orderResend: { limit: 60, windowMs: TEN_MINUTES_MS, code: "ORDER_TOO_FREQUENT", error: TOO_FREQUENT },
  orderDaily: { limit: 10, windowMs: DAY_MS, code: "ORDER_DAILY_LIMIT", error: "새 주문은 하루 10건까지 할 수 있습니다.", shared: true },
} as const satisfies Record<string, ActivityRule>;

/** 1회를 소비한다. 한도 안이면 null, 넘었으면 429 응답. */
export async function limitActivity(
  name: keyof typeof ACTIVITY_RULES,
  userId: string,
  targetId?: string,
): Promise<NextResponse | null> {
  const rule: ActivityRule = ACTIVITY_RULES[name];
  const key = `activity:${name}:${userId}${targetId === undefined ? "" : `:${targetId}`}`;
  const allowed = rule.shared
    ? (await consumeSharedRateLimit(key, rule.limit, rule.windowMs)).allowed
    : await consumeRateLimit(key, rule.limit, rule.windowMs);
  return allowed ? null : NextResponse.json({ success: false, code: rule.code, error: rule.error }, { status: 429 });
}
