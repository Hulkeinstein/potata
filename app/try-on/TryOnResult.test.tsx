import { webcrypto } from "node:crypto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import type { Locale } from "@/lib/i18n/locale";
import { studioMessages } from "@/lib/i18n/studio-messages";
import { useStudioStore, type GeneratedImage } from "@/store/studio-store";
import type { Product } from "@/types";
import { TryOnContent } from "./TryOnContent";

// next/image는 실제 것을 쓴다 — 사진 주소가 변환 없이 그대로 쓰이는지 본다.
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("product=p1") }));

const product = { id: "p1", name: "Jacket", brand: "Potata", price: 100, imageUrl: "/jacket.png", category: "Outer", description: "" } as unknown as Product;
const RESULT = "https://replicate.delivery/result/out.png";
const saved = (id: string, imageUrl: unknown) => ({ id, imageUrl, createdAt: 0 }) as GeneratedImage;

async function generate(locale: Locale, body: unknown, status: number) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
    String(input) === "/api/try-on" ? new Response(JSON.stringify(body), { status }) : new Response("{}")));
  const view = render(<LanguageProvider initialLocale={locale}><TryOnContent products={[product]} /></LanguageProvider>);
  fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [new File(["image"], "me.jpg", { type: "image/jpeg" })] } });
  const button = screen.getByRole("button", { name: studioMessages[locale].generate });
  await waitFor(() => expect(button).toHaveProperty("disabled", false));
  fireEvent.click(button);
}

beforeEach(() => {
  localStorage.clear();
  useStudioStore.setState({ gallery: [], recents: [] });
  vi.stubGlobal("crypto", webcrypto);
  vi.spyOn(console, "error").mockImplementation(() => {});
  // jsdom은 이미지를 읽거나 그리지 않으므로 사진 축소 단계만 대신한다
  const setSource = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!.set!;
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement, value: string) {
    setSource.call(this, value);
    if (value.startsWith("data:")) queueMicrotask(() => this.onload?.(new Event("load")));
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AAAA");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AI 피팅 결과 화면", () => {
  it("생성된 사진과 보관 안내를 보여주고 갤러리에 담는다", async () => {
    await generate("ko", { output: RESULT }, 200);
    expect((await screen.findByAltText("생성된 착장")).getAttribute("src")).toBe(RESULT);
    expect(screen.getByText(studioMessages.ko.expiryNote)).toBeTruthy();
    expect(useStudioStore.getState().gallery[0]?.imageUrl).toBe(RESULT);
  });

  it("주소가 아닌 결과는 갤러리에 담지 않고 실패로 안내한다", async () => {
    await generate("ko", { output: {} }, 200);
    expect(await screen.findByText(studioMessages.ko.requestFailed)).toBeTruthy();
    expect(useStudioStore.getState().gallery).toEqual([]);
  });

  it.each(["ko", "en"] as const)("응답 종류마다 다른 안내를 보여준다 (%s)", async (locale) => {
    const t = studioMessages[locale];
    const cases = [
      ["TRY_ON_DAILY_LIMIT", 429, t.dailyLimit],
      ["TRY_ON_DAILY_TOTAL_LIMIT", 429, t.dailyTotalLimit],
      ["TRY_ON_PRODUCT_CHANGED", 400, t.productChanged],
      ["TRY_ON_PRODUCT_UNAVAILABLE", 400, t.productUnavailable],
      ["TRY_ON_TIMEOUT", 504, t.timedOut],
      ["constructor", 500, t.requestFailed],
    ] as const;
    expect(new Set(cases.map(([, , text]) => text)).size).toBe(cases.length);
    for (const [code, status, text] of cases) {
      await generate(locale, { error: "x", code }, status);
      expect(await screen.findByText(text)).toBeTruthy();
      cleanup();
    }
  });

  it("주소가 아닌 저장 항목이 있어도 갤러리가 열린다", () => {
    useStudioStore.setState({ gallery: [saved("broken", {}), saved("ok", RESULT)] });
    render(<LanguageProvider initialLocale="ko"><TryOnContent products={[product]} /></LanguageProvider>);
    fireEvent.click(screen.getByRole("button", { name: "갤러리" }));
    expect(screen.getAllByAltText("생성된 착장")).toHaveLength(1);
    expect(screen.getByText(studioMessages.ko.expiryNote)).toBeTruthy();
  });

  it("더 이상 열리지 않는 사진은 갤러리와 큰 화면에서 만료로 안내한다", () => {
    useStudioStore.setState({ gallery: [saved("old", RESULT)] });
    render(<LanguageProvider initialLocale="ko"><TryOnContent products={[product]} /></LanguageProvider>);
    fireEvent.click(screen.getByRole("button", { name: "갤러리" }));
    fireEvent.click(screen.getByRole("button", { name: "생성 이미지 보기" }));
    const photos = screen.getAllByAltText("생성된 착장");
    expect(photos).toHaveLength(2);
    photos.forEach((photo) => fireEvent.error(photo));
    expect(screen.getAllByText(studioMessages.ko.expired)).toHaveLength(2);
  });
});
