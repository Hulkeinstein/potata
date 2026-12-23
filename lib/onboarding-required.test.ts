import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleOnboardingRequired } from "./onboarding-required";

const messages = { profileRequired: "프로필 안내", profilePreparing: "준비 중 안내" };

describe("handleOnboardingRequired", () => {
  const confirmMock = vi.fn();
  const alertMock = vi.fn();
  const navigate = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("confirm", confirmMock);
    vi.stubGlobal("alert", alertMock);
    window.history.replaceState(null, "", "/product/p1?tab=qa");
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([null, undefined, "x", {}, { code: "COMMERCE_UNAVAILABLE" }])("다른 응답 %j은 처리하지 않는다", (payload) => {
    expect(handleOnboardingRequired(payload, messages, navigate)).toBe(false);
    expect(confirmMock).not.toHaveBeenCalled();
    expect(alertMock).not.toHaveBeenCalled();
  });

  it("지금 마칠 수 있으면 확인을 받고 현재 화면으로 돌아올 주소와 함께 이동한다", () => {
    confirmMock.mockReturnValue(true);
    expect(handleOnboardingRequired({ code: "ONBOARDING_REQUIRED", canComplete: true }, messages, navigate)).toBe(true);
    expect(confirmMock).toHaveBeenCalledWith("프로필 안내");
    expect(navigate).toHaveBeenCalledWith(`/onboarding/profile?returnTo=${encodeURIComponent("/product/p1?tab=qa")}`);
  });

  it("취소하면 이동하지 않는다", () => {
    confirmMock.mockReturnValue(false);
    expect(handleOnboardingRequired({ code: "ONBOARDING_REQUIRED", canComplete: true }, messages, navigate)).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([{ canComplete: false }, {}])("지금 마칠 수 없으면(%j) 이동하지 않고 준비 중이라고 알린다", (extra) => {
    expect(handleOnboardingRequired({ code: "ONBOARDING_REQUIRED", ...extra }, messages, navigate)).toBe(true);
    expect(alertMock).toHaveBeenCalledWith("준비 중 안내");
    expect(confirmMock).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
