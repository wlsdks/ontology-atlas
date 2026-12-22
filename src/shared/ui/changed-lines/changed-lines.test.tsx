import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { ChangedLines, type ChangedLine } from "./changed-lines";

const labels = { added: "Added line:", removed: "Removed line:" };
const line = (kind: ChangedLine["kind"], at: number, ...pieces: ChangedLine["pieces"][number][]): ChangedLine => ({
  kind,
  old: kind === "added" ? null : at,
  new: kind === "removed" ? null : at,
  pieces,
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("draws the old line's own number, marks only changed words, and says each changed line's kind", () => {
  render(
    <ChangedLines
      columns={80}
      labels={labels}
      lines={[
        line("same", 1, { text: "const a = 1;", marked: false }),
        line("removed", 2, { text: "return ", marked: false }, { text: "asked", marked: true }),
        line("added", 2, { text: "return ", marked: false }, { text: "answer", marked: true }),
        { kind: "gap", old: null, new: null, pieces: [] },
        line("added", 9, { text: "", marked: false }),
      ]}
    />,
  );
  const rows = [...screen.getByTestId("changed-lines").querySelectorAll("[data-line]")];
  expect(rows.map((row) => row.textContent)).toEqual([
    "1const a = 1;",
    "2−Removed line: return asked",
    "2+Added line: return answer",
    "9+Added line: ",
  ]);
  expect([...document.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["asked", "answer"]);
  // What a copy leaves out: the number, the sign and the heard words.
  expect(rows[1]!.querySelectorAll(".select-none")).toHaveLength(2);
});

it("draws a part of a long file only once it is near the screen", () => {
  const seen: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (typeof seen)[number]) {
      seen.push(callback);
    }
    observe() {}
    disconnect() {}
  });
  // jsdom lays nothing out: each part stands 5,000 under the one before.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const at = [...(this.parentElement?.children ?? [])].indexOf(this) * 5_000;
    return { top: at, bottom: at + 660 } as DOMRect;
  });
  render(<ChangedLines columns={80} labels={labels} lines={Array.from({ length: 75 }, (_, at) => line("added", at + 1, { text: "x", marked: false }))} />);
  const parts = screen.getByTestId("changed-lines").children;
  expect([...parts].map((part) => part.querySelectorAll("[data-line]").length)).toEqual([30, 0, 0]);
  // The empty box holds the place its lines will take.
  expect((parts[2] as HTMLElement).style.height).toBe("330px");

  act(() => seen.at(-1)!([{ isIntersecting: true }]));
  expect([...parts].map((part) => part.querySelectorAll("[data-line]").length)).toEqual([30, 0, 15]);
});
