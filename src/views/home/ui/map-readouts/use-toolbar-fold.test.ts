import { describe, expect, it } from "vitest";
import { foldFor, rowNeedPx, TOOLBAR_FOLDS } from "./use-toolbar-fold";

/** Each fold gives back 50 px of a row that needs 1000. */
const needed = (step: number) => 1000 - step * 50;

describe("how many pieces the map's toolbar folds", () => {
  it("folds no more than the room asks for, whichever step it starts from", () => {
    for (const from of [0, 3, TOOLBAR_FOLDS.length]) {
      expect(foldFor(from, needed, 1000)).toBe(0);
      expect(foldFor(from, needed, 860)).toBe(3);
      expect(foldFor(from, needed, 850)).toBe(3);
    }
  });

  it("stops at the last fold when nothing is left to give", () => {
    expect(foldFor(0, needed, 10)).toBe(TOOLBAR_FOLDS.length);
  });

  it("asks for the same room before the first visit and after it", () => {
    const [seat, chip, gap, lane] = [68, 60.109375, 8, 515.921875];
    const before = rowNeedPx(lane, gap + seat, 16);
    expect(before).toBe(608);
    expect(rowNeedPx(lane + gap + chip, seat - chip, 16)).toBe(before);
  });

  it("lets the chosen set's own pieces go first, its check before its name", () => {
    expect(TOOLBAR_FOLDS.slice(0, 2)).toEqual(["set-check-word", "set-name"]);
  });

  it("then lets where you have been go, then Search, and what to review only after View's own word", () => {
    expect(TOOLBAR_FOLDS[2]).toBe("history-word");
    expect(TOOLBAR_FOLDS.indexOf("search-word")).toBeLessThan(TOOLBAR_FOLDS.indexOf("view-word"));
    expect(TOOLBAR_FOLDS.indexOf("view-word")).toBeLessThan(TOOLBAR_FOLDS.indexOf("recheck-word"));
    expect(TOOLBAR_FOLDS.at(-1)).toBe("bell-word");
  });
});
