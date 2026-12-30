import { CATEGORIES } from "@/lib/constants";
import { categoryLabel } from "@/lib/i18n/discovery-messages";

const SEARCH_GROUPS = [
  ...CATEGORIES.filter((category) => category !== "All")
    .map((category) => [category, categoryLabel(category, "ko")]),
  ["hoodie", categoryLabel("Hoodies", "ko")],
  ["hat", categoryLabel("Hats", "ko")],
  ["jacket", categoryLabel("Jackets", "ko")],
  ["coat", categoryLabel("Coats", "ko")],
  ["shirt", categoryLabel("Shirts", "ko")],
  ["t-shirt", categoryLabel("T-Shirts", "ko")],
  ["bag", categoryLabel("Bags", "ko")],
  ["denim", categoryLabel("Denim", "ko")],
];

export function getSearchTerms(query: string) {
  const text = query.normalize("NFC").trim();
  // PostgreSQL은 NUL 문자가 든 글을 받지 않는다.
  if (text.length < 2 || text.length > 100 || text.includes("\0")) return [];

  const words = text.split(/\s+/);
  if (words.length > 8) return [{ original: text, synonyms: [] }];

  return words.map((original) => {
    const key = original.toLowerCase();
    const group = SEARCH_GROUPS.find((terms) => terms.some((term) => term.toLowerCase() === key));
    const synonyms = group ? group.filter((term) => term.toLowerCase() !== key) : [];
    return { original, synonyms };
  });
}
