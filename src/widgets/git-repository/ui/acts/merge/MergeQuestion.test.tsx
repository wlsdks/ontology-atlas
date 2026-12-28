import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import en from "../../../../../../messages/en.json";
import type { MergeAnswer, MergeAsked } from "./merge-asked";
import { MergeQuestion } from "./MergeQuestion";

const press = { onMerge: vi.fn(), onCancel: vi.fn(), onAgain: vi.fn(), onStop: vi.fn(), onSee: vi.fn() };
const asked = (answer: MergeAnswer): MergeAsked => ({ theirs: "feat/theirs", mine: "feat/mine", isTheirsFromMine: true, brings: { commits: 7, files: 25 }, uncommitted: 3, answer });
const at = (answer: MergeAnswer) => (
  <IntlProvider locale="en" messages={en}>
    <MergeQuestion vaultPath="/repo" asked={asked(answer)} {...press} />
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
    rerender(at({ kind: "clash", files: ["src/a.ts"], unlisted: 0, undecided: 0 }));
    expect(button("Cancel")).toHaveFocus();
    fireEvent.click(button("Merge and fix conflicts")!);
    expect(press.onMerge).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("offers no merge over uncommitted files: Close has the keyboard, and a file opens from its row", () => {
  render(at({ kind: "blocked", files: ["src/a.ts"], says: "Commit it first." }));
  expect(screen.getAllByRole("button").map((each) => each.getAttribute("aria-label") ?? each.textContent)).toEqual(["src/a.ts", "Close"]);
  expect(button("Close")).toHaveFocus();
  fireEvent.click(button("src/a.ts")!);
  expect(press.onSee).toHaveBeenCalledWith("src/a.ts");
});

it("starts nothing where nobody could tell what a merge would do, and looks again only after a look that took too long", () => {
  const { rerender } = render(at({ kind: "unknown", says: "Git is too old.", canLookAgain: false }));
  expect(screen.getByRole("dialog")).toHaveTextContent("Git is too old.");
  expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual(["Close"]);
  rerender(at({ kind: "unknown", says: "It took too long.", canLookAgain: true }));
  expect(button("Merge")).toBeNull();
  fireEvent.click(button("Check again")!);
  expect(press.onAgain).toHaveBeenCalledOnce();
});

it("counts the uncommitted files alone where nothing can be merged, for the files over them would be written over", () => {
  const { rerender } = render(at({ kind: "blocked", files: ["src/a.ts"], says: "Commit it first." }));
  expect(screen.getByText("3 uncommitted files")).toBeInTheDocument();
  rerender(at({ kind: "clean" }));
  expect(screen.getByText("Your 3 uncommitted files stay as they are.")).toBeInTheDocument();
});

it("names the files a program of the person's own settings merges, and merges all the same", () => {
  render(at({ kind: "undecided", files: ["src/a.ts"], unlisted: 1 }));
  expect(screen.getByRole("dialog", { name: "You can merge this" })).toHaveTextContent("They may still conflict.");
  expect(screen.getAllByRole("listitem").map((each) => each.title)).toEqual(["src/a.ts", ""]);
  expect(button("Merge")).toBeEnabled();
});
