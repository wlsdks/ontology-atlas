import { describe, expect, it } from "vitest";

import { letBorrowsGo, settleBorrows, type BorrowedPlace } from "./borrowed-camera";

const at = (tx: number, more: Partial<BorrowedPlace> = {}): BorrowedPlace => ({ camera: { tx, ty: 0, tscale: 1 }, userDriven: false, overview: false, gesture: 0, folder: "a", ...more });

describe("settleBorrows", () => {
  it("gives back the place a view took when it closes", () => {
    const { held, back } = settleBorrows([], ["path"], at(1));
    expect(back).toBeNull();
    expect(settleBorrows(held, [], at(9))).toEqual({ held: [], back: at(1) });
  });

  it("leaves the map where the person moved it, or showed it whole, meanwhile", () => {
    const { held } = settleBorrows([], ["set"], at(1));
    expect(settleBorrows(held, [], at(9, { gesture: 1 })).back).toBeNull();
    expect(settleBorrows(letBorrowsGo(held), [], at(9)).back).toBeNull();
  });

  it("returns from a path over a lens to the lens, and from the lens to the start", () => {
    const lens = settleBorrows([], ["workarounds"], at(1)).held;
    const both = settleBorrows(lens, ["workarounds", "path"], at(2)).held;
    const pathClosed = settleBorrows(both, ["workarounds"], at(3));
    expect(pathClosed.back).toEqual(at(2));
    expect(settleBorrows(pathClosed.held, [], at(2)).back).toEqual(at(1));
  });

  it("hands the place up when the lower one closes first, so the last returns to the start", () => {
    const both = settleBorrows(settleBorrows([], ["workarounds"], at(1)).held, ["workarounds", "path"], at(2)).held;
    const lensClosed = settleBorrows(both, ["path"], at(3));
    expect(lensClosed.back).toBeNull();
    expect(settleBorrows(lensClosed.held, [], at(3)).back).toEqual(at(1));
  });

  it("carries the place from a path to the set opened in its stead, unless the person moved between", () => {
    const path = settleBorrows([], ["path"], at(1)).held;
    const swapped = settleBorrows(path, ["set"], at(2));
    expect(swapped.back).toBeNull();
    expect(settleBorrows(swapped.held, [], at(3)).back).toEqual(at(1));
    const moved = settleBorrows(path, ["set"], at(5, { gesture: 1 })).held;
    expect(settleBorrows(moved, [], at(6, { gesture: 1 })).back).toEqual(at(5, { gesture: 1 }));
  });

  it("gives another folder's place back to nobody", () => {
    const { held } = settleBorrows([], ["path"], at(1));
    expect(settleBorrows(held, [], at(9, { folder: "b" }))).toEqual({ held: [], back: null });
  });
});
