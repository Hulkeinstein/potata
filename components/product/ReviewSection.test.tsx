import type { ReactNode } from "react";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
/**
 * ReviewSection 컴포넌트 테스트
 * - 케이스 ①: reviews 다건 GET mock → 목록 렌더
 * - 케이스 ②: reviews 빈 배열 → 빈 상태 메시지
 * - 케이스 ③: 비로그인 → 작성 폼 미노출 + 로그인 안내
 * - 케이스 ④: 로그인 → 폼 노출, 별점 클릭 + textarea 입력 + 제출 → POST fetch 호출
 * - 케이스 ⑤: POST 409 → 한글 안내 메시지 표시
 * - 케이스 ⑥: "+" 타일 클릭으로 파일 선택 → 미리보기 img 렌더
 *
 * @testing-library/jest-dom 미설치 환경이므로 순수 vitest expect 사용
 */
import { render as renderView, screen, waitFor, fireEvent } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { ReviewSection } from "./ReviewSection";

// --- next-auth/react mock ---
vi.mock("next-auth/react", () => ({
  useSession: vi.fn(),
}));

// --- next/navigation mock (내부 Link 등 대비) ---
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn() })),
  usePathname: vi.fn(() => "/product/p1"),
  useSearchParams: vi.fn(() => new URLSearchParams("color=navy&size=M")),
}));

// --- next/image mock (리뷰 이미지 썸네일 렌더 대비) ---
vi.mock("next/image", () => ({
  default: (props: { src: string; alt: string; [key: string]: unknown }) => {
    const { src, alt } = props;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} />;
  },
}));

import { useSession } from "next-auth/react";

// --- 픽스처 ---
const MOCK_REVIEWS = [
  {
    id: "r1",
    userId: "u1",
    userName: "Kim",
    productId: "p1",
    rating: 5,
    comment: "Great product!",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: "r2",
    userId: "u2",
    userName: "Lee",
    productId: "p1",
    rating: 4,
    comment: "Very nice.",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const makeGetResponse = (reviews: typeof MOCK_REVIEWS, extra: { canReview?: boolean; nextCursor?: string } = {}) => ({
  ok: true,
  json: async () => ({
    success: true,
    data: {
      reviews,
      averageRating: reviews.length
        ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length
        : null,
      reviewCount: reviews.length,
      ...extra,
    },
  }),
});

const makePostResponse = () => ({
  ok: true,
  status: 201,
  json: async () => ({
    success: true,
    data: {
      id: "r-new",
      userId: "u1",
      userName: "Kim",
      productId: "p1",
      rating: 4,
      comment: "테스트 코멘트",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  }),
});

// 세션 helper
const setAuth = (authenticated: boolean, id = "u1") => {
  (useSession as ReturnType<typeof vi.fn>).mockReturnValue(
    authenticated
      ? {
          data: { user: { id, name: "Kim", email: "kim@test.com" } },
          status: "authenticated",
        }
      : { data: null, status: "unauthenticated" },
  );
};

beforeEach(() => {
  vi.resetAllMocks();
  global.fetch = vi.fn();
  window.confirm = vi.fn(() => true);
  // objectURL mock — jsdom에서 미지원
  URL.createObjectURL = vi.fn(() => "blob:mock-url");
  URL.revokeObjectURL = vi.fn();
});

// ─────────────────────────────────────────────────────────────────────────────
describe("ReviewSection", () => {
  it("미결제 회원은 더 보기 뒤에도 작성 단추 대신 결제 안내를 본다", async () => {
    setAuth(true, "me");
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(makeGetResponse(MOCK_REVIEWS.slice(0, 1), { canReview: false, nextCursor: "r1" }))
      .mockResolvedValueOnce(makeGetResponse(MOCK_REVIEWS.slice(1)));
    render(<ReviewSection productId="p1" />);
    const more = await screen.findByRole("button", { name: "더 보기" });
    expect(screen.queryByText("리뷰 작성하기")).toBeNull();
    fireEvent.click(more);
    expect(await screen.findByText("Very nice.")).toBeTruthy();
    expect(screen.getByText("결제가 끝난 상품만 리뷰를 쓸 수 있습니다")).toBeTruthy();
    expect(screen.queryByText("리뷰 작성하기")).toBeNull();
  });

  it("계정이나 상품이 바뀌면 열린 폼과 이전 판정을 버리고 자격이 생략되면 작성을 허용한다", async () => {
    setAuth(true);
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(makeGetResponse([], { canReview: true }))
      .mockResolvedValueOnce(makeGetResponse([], { canReview: false }))
      .mockResolvedValueOnce(makeGetResponse([]));
    const { rerender } = render(<ReviewSection productId="p1" />);
    await screen.findByText("아직 리뷰가 없습니다.");
    fireEvent.click(screen.getByText("리뷰 작성하기"));
    setAuth(true, "u2");
    rerender(<LanguageProvider initialLocale="ko"><ReviewSection productId="p1" /></LanguageProvider>);
    expect(await screen.findByText("결제가 끝난 상품만 리뷰를 쓸 수 있습니다")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    rerender(<LanguageProvider initialLocale="ko"><ReviewSection productId="p2" /></LanguageProvider>);
    expect(screen.queryByText("결제가 끝난 상품만 리뷰를 쓸 수 있습니다")).toBeNull();
    await screen.findByText("아직 리뷰가 없습니다.");
    expect(screen.getByText("리뷰 작성하기")).toBeTruthy();
  });

  // 케이스 ①: reviews 다건 → 목록 렌더
  it("reviews 2건 GET → 작성자명/코멘트 렌더", async () => {
    setAuth(false);
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeGetResponse(MOCK_REVIEWS),
    );

    render(<ReviewSection productId="p1" />);

    await waitFor(() => {
      expect(screen.queryByText("Kim")).not.toBeNull();
    });
    expect(screen.queryByText("Lee")).not.toBeNull();
    expect(screen.queryByText("Great product!")).not.toBeNull();
    expect(screen.queryByText("Very nice.")).not.toBeNull();
  });

  // 케이스 ②: reviews 빈 배열 → 빈 상태 메시지
  it("reviews 없음 → 빈 상태 텍스트 렌더", async () => {
    setAuth(false);
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeGetResponse([]),
    );

    render(<ReviewSection productId="p1" />);

    await waitFor(() => {
      expect(
        screen.queryByText("아직 리뷰가 없습니다."),
      ).not.toBeNull();
    });
  });

  // 케이스 ③: 비로그인 → 작성 폼 미노출 + 로그인 안내
  it("비로그인 → textarea 미노출 + 로그인 안내 렌더", async () => {
    setAuth(false);
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeGetResponse([]),
    );

    render(<ReviewSection productId="p1" />);

    await waitFor(() => {
      expect(
        screen.queryByText("아직 리뷰가 없습니다."),
      ).not.toBeNull();
    });

    // 작성 폼(textarea) 미노출 확인
    expect(
      screen.queryByPlaceholderText("상품에 대한 솔직한 리뷰를 남겨 주세요."),
    ).toBeNull();

    // 로그인 안내 문구 (실제 렌더 텍스트: "리뷰를 작성하려면 로그인이 필요합니다.")
    expect(screen.queryByText(/리뷰를 작성하려면/)).not.toBeNull();
    // 로그인 링크
    const loginLink = screen.queryByRole("link", { name: "로그인" });
    expect(loginLink).not.toBeNull();
    expect(loginLink?.getAttribute("href")).toBe("/login?callbackUrl=%2Fproduct%2Fp1%3Fcolor%3Dnavy%26size%3DM");
  });

  // 케이스 ④: 로그인 → "리뷰 작성하기" 버튼으로 폼 열기 + 별점 클릭 + 제출 → POST fetch 호출
  it("로그인 → 리뷰 작성하기 클릭으로 폼 열기, 별점 4점 + 코멘트 + 제출 → POST fetch 호출", async () => {
    setAuth(true);
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

    // 초기 GET (빈 목록)
    fetchMock.mockResolvedValueOnce(makeGetResponse([]));
    // POST 응답
    fetchMock.mockResolvedValueOnce(makePostResponse());
    // POST 후 loadReviews 재호출 GET
    fetchMock.mockResolvedValueOnce(
      makeGetResponse([
        {
          id: "r-new",
          userId: "u1",
          userName: "Kim",
          productId: "p1",
          rating: 4,
          comment: "테스트 코멘트",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ]),
    );

    render(<ReviewSection productId="p1" />);

    // "리뷰 작성하기" 버튼 대기 후 클릭 → 폼 열기
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "리뷰 작성하기" })).not.toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "리뷰 작성하기" }));

    // 폼(textarea) 노출 확인
    expect(
      screen.queryByPlaceholderText("상품에 대한 솔직한 리뷰를 남겨 주세요."),
    ).not.toBeNull();

    // 별점 4점 클릭 (StarRating interactive: aria-label="별점 4점")
    const star4 = screen.getByRole("button", { name: "별점 4점" });
    fireEvent.click(star4);

    // 코멘트 입력
    const textarea = screen.getByPlaceholderText(
      "상품에 대한 솔직한 리뷰를 남겨 주세요.",
    );
    fireEvent.change(textarea, { target: { value: "테스트 코멘트" } });

    // 제출 버튼 클릭 ("리뷰 등록")
    const submitBtn = screen.getByRole("button", { name: "리뷰 등록" });
    fireEvent.click(submitBtn);

    // POST fetch 호출 검증 — FormData 전송(headers 없음)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/products/p1/reviews",
        expect.objectContaining({
          method: "POST",
          body: expect.any(FormData),
        }),
      );
    });
  });

  // 케이스 ⑤: POST 409 → 한글 안내 메시지 표시
  it("POST 409 → 이미 처리된 리뷰 한글 안내 표시", async () => {
    setAuth(true);
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

    // 초기 GET (빈 목록 — 트리거 버튼 노출용)
    fetchMock.mockResolvedValueOnce(makeGetResponse([]));
    // POST → 409 응답
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ success: false, error: "Review already exists" }),
    });

    render(<ReviewSection productId="p1" />);

    // "리뷰 작성하기" 버튼 대기 후 클릭 → 폼 열기
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "리뷰 작성하기" })).not.toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "리뷰 작성하기" }));

    // 별점 4점 클릭
    const star4 = screen.getByRole("button", { name: "별점 4점" });
    fireEvent.click(star4);

    // 제출
    const submitBtn = screen.getByRole("button", { name: "리뷰 등록" });
    fireEvent.click(submitBtn);

    // 409 한글 안내 메시지 확인
    await waitFor(() => {
      expect(
        screen.queryByText("이미 리뷰가 처리되었습니다. 새로고침 후 다시 시도해 주세요."),
      ).not.toBeNull();
    });
  });

  // 케이스 ⑥: "+" 타일로 파일 선택 → objectURL 미리보기 img 렌더
  it("사진 추가 타일에 File 1개 change → 미리보기 img 렌더", async () => {
    setAuth(true);
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

    // 초기 GET (빈 목록 — 트리거 버튼 노출용)
    fetchMock.mockResolvedValueOnce(makeGetResponse([]));

    render(<ReviewSection productId="p1" />);

    // "리뷰 작성하기" 버튼 대기 후 클릭 → 폼 열기
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "리뷰 작성하기" })).not.toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "리뷰 작성하기" }));

    // 숨김 파일 input 찾기 (aria-label로 접근)
    const fileInput = screen.getByLabelText("사진 파일 선택");
    const file1 = new File(["img1"], "photo1.jpg", { type: "image/jpeg" });

    // 파일 1개 change 이벤트
    fireEvent.change(fileInput, { target: { files: [file1] } });

    // createObjectURL이 호출되어 미리보기 img가 렌더되는지 확인
    await waitFor(() => {
      expect(URL.createObjectURL).toHaveBeenCalled();
    });
    // blob:mock-url을 src로 가진 img 렌더 확인
    const previewImg = screen.queryByAltText("새 리뷰 이미지 미리보기");
    expect(previewImg).not.toBeNull();
  });

  async function submitWithPhoto(size: number) {
    render(<ReviewSection productId="p1" />);
    fireEvent.click(await screen.findByRole("button", { name: "리뷰 작성하기" }));
    fireEvent.click(screen.getByRole("button", { name: "별점 4점" }));
    const files = [new File([new Uint8Array(size)], "a.jpg", { type: "image/jpeg" })];
    fireEvent.change(screen.getByLabelText("사진 파일 선택"), { target: { files } });
    fireEvent.click(screen.getByRole("button", { name: "리뷰 등록" }));
  }

  it.each([
    ["REVIEW_TOO_FREQUENT", 429, "리뷰 요청이 너무 잦습니다. 몇 분 뒤에 다시 시도해 주세요."],
    ["IMAGE_UNREADABLE", 400, "읽을 수 없는 사진이 있습니다. 다른 사진을 선택해 주세요."],
  ])("%s 응답은 전용 안내를 보여 주고 사진을 유지한다", async (code, status, message) => {
    setAuth(true);
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(makeGetResponse([]));
    fetchMock.mockResolvedValueOnce({ ok: false, status, json: async () => ({ success: false, code }) });
    await submitWithPhoto(1000);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByAltText("새 리뷰 이미지 미리보기")).not.toBeNull();
  });

  it("원본이 아니라 줄인 사진을 보낸다", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 4000, height: 3000, close: vi.fn() })));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect: vi.fn(), drawImage: vi.fn() } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob([new Uint8Array(77)], { type: "image/jpeg" })));
    setAuth(true);
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(makeGetResponse([]));
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ success: false }) });
    await submitWithPhoto(6 * 1024 * 1024);
    expect(await screen.findByText("리뷰 제출에 실패했습니다.")).toBeTruthy();
    const sent = (fetchMock.mock.calls[1][1].body as FormData).getAll("images") as File[];
    expect(sent.map((file) => file.size)).toEqual([77]);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("사진이 너무 크면 보내지 않고 안내한다", async () => {
    setAuth(true);
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(makeGetResponse([]));
    await submitWithPhoto(4 * 1024 * 1024 + 1);
    expect(await screen.findByText(/사진 수를 줄여 주세요/)).toBeTruthy();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });
});
function render(children: ReactNode) { return renderView(<LanguageProvider initialLocale="ko">{children}</LanguageProvider>); }
