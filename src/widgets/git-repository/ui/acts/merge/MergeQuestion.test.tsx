import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import en from "../../../../../../messages/en.json";
import type { MergeAnswer, MergeAsked } from "./merge-asked";
import { MergeQuestion } from "./MergeQuestion";

const press = { onMerge: vi.fn(), onCancel: vi.fn(), onSee: vi.fn() };
const asked = (answer: MergeAnswer): MergeAsked => ({ theirs: "feat/theirs", mine: "feat/mine", isTheirsFromMine: true, brings: { commits: 7, files: 25 }, uncommitted: 3, answer });
const at = (answer: MergeAnswer) => (
  <IntlProvider locale="en" messages={en}>
    <MergeQuestion asked={asked(answer)} {...press} />
  </IntlProvider>
);
const button = (name: string) => screen.queryByRole("button", { name });

it("waits a moment before it shows that it looks, then keeps the keyboard on Cancel as the answer arrives", () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(at({ kind: "looking" }));
    expect(screen.queryByRole("dialog"), "a quick answer needs no look before it").toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(button("Merge")).toBeDisabled();
    expect(button("Cancel")).toHaveFocus();
    rerender(at({ kind: "clash", files: ["src/a.ts"] }));
    expect(button("Cancel")).toHaveFocus();
    fireEvent.click(button("Merge and fix conflicts")!);
    expect(press.onMerge).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("offers no merge over uncommitted files: Close has the keyboard, and a file opens from its row", () => {
  render(at({ kind: "blocked", files: ["src/a.ts"] }));
  expect(screen.getAllByRole("button").map((each) => each.getAttribute("aria-label") ?? each.textContent)).toEqual(["src/a.ts", "Close"]);
  expect(button("Close")).toHaveFocus();
  fireEvent.click(button("src/a.ts")!);
  expect(press.onSee).toHaveBeenCalledWith("src/a.ts");
});

it("lets a merge go on where nobody could tell whether anything conflicts, and says what a conflict would do", () => {
  render(at({ kind: "unknown" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("nothing changes and the merge stops");
  expect(button("Merge")).toBeEnabled();
});
