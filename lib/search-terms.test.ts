import { describe, expect, it } from "vitest";
import { CATEGORIES } from "./constants";
import { categoryLabel } from "./i18n/discovery-messages";
import { getSearchTerms } from "./search-terms";

describe("getSearchTerms", () => {
  it("한글을 조합하고 공백을 나누되 원문의 대소문자는 유지한다", () => {
    expect(getSearchTerms("  A\t 후디  HoOdIe ".normalize("NFD"))).toEqual([
      { original: "A", synonyms: [] },
      { original: "후디", synonyms: ["hoodie"] },
      { original: "HoOdIe", synonyms: ["후디"] },
    ]);
  });

  it.each([["모자", "hat"], ["재킷", "jacket"]])("%s와 %s를 양방향으로 찾는다", (ko, en) => {
    expect(getSearchTerms(ko)[0].synonyms).toContain(en);
    expect(getSearchTerms(en)[0].synonyms).toContain(ko);
  });

  it.each(CATEGORIES.filter((category) => category !== "All"))("%s의 한영 분류명을 연결한다", (category) => {
    const ko = categoryLabel(category, "ko");
    expect(getSearchTerms(category.toLowerCase())[0].synonyms).toContain(ko);
    expect(getSearchTerms(ko)[0].synonyms).toContain(category);
  });

  it.each(["All", "전체", "red", "빨강", "Chat"])("%s는 확장하지 않는다", (original) => {
    expect(getSearchTerms(original)).toEqual([{ original, synonyms: [] }]);
  });

  it("DB가 받지 못하는 NUL 문자가 있으면 찾지 않는다", () => {
    expect(getSearchTerms("aa\u0000")).toEqual([]);
  });

  it("조합과 앞뒤 공백 제거 후 전체 길이가 2~100자여야 한다", () => {
    expect(getSearchTerms("  한  ".normalize("NFD"))).toEqual([]);
    expect(getSearchTerms("가".repeat(100).normalize("NFD"))).toHaveLength(1);
    expect(getSearchTerms("가".repeat(101))).toEqual([]);
  });

  it("8낱말까지 나누고 9낱말부터는 공백을 포함한 전체 원문만 찾는다", () => {
    const eight = "a b c d e f g  후디";
    expect(getSearchTerms(eight)).toHaveLength(8);
    expect(getSearchTerms(eight)[7].synonyms).toContain("hoodie");
    const nine = eight + " hat";
    expect(getSearchTerms(nine)).toEqual([{ original: nine, synonyms: [] }]);
  });
});
