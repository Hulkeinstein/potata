// @vitest-environment node
import { truncates } from "bcryptjs";
import { describe, expect, it } from "vitest";
import { findPasswordProblem } from "./password-policy";

describe("findPasswordProblem", () => {
  it.each([
    ["a".repeat(7), "short"], ["a".repeat(8), null],
    ["a".repeat(72), null], ["a".repeat(73), "long"],
    ["가".repeat(24), null], ["가".repeat(25), "long"],
    [` ${"a".repeat(6)} `, null], [" ".repeat(8), "short"],
  ] as const)("%j → %s", (value, expected) => {
    expect(findPasswordProblem(value)).toBe(expected);
    if (expected !== "short") expect(truncates(value)).toBe(expected === "long");
  });
});
