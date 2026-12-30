import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { DefaultAvatar } from "./DefaultAvatar";

it("외부 주소 없이 이름이 있는 그림을 표시한다", () => {
  render(<DefaultAvatar label="Mina" />);
  const avatar = screen.getByRole("img", { name: "Mina" });
  expect(avatar.localName).toBe("svg");
  expect(avatar.outerHTML).not.toMatch(/https?:|href=|src=|url\(/i);
});

it.each([undefined, ""])("이름이 %s이면 장식으로만 표시한다", (label) => {
  const { container } = render(<DefaultAvatar label={label} />);
  expect(container.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
  expect(screen.queryByRole("img")).toBeNull();
});
