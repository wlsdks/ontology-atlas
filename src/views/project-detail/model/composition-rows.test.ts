import { describe, expect, it } from "vitest";
import { balanceRowSizes, blocksPerRow, chunkBySizes } from "./composition-rows";

describe("composition rows", () => {
  it("keeps every block on one row when they fit", () => {
    expect(balanceRowSizes(4, 4)).toEqual([4]);
    expect(balanceRowSizes(3, 8)).toEqual([3]);
  });

  it("balances rows instead of leaving one block alone", () => {
    expect(balanceRowSizes(4, 3)).toEqual([2, 2]);
    expect(balanceRowSizes(7, 3)).toEqual([3, 2, 2]);
    expect(balanceRowSizes(5, 1)).toEqual([1, 1, 1, 1, 1]);
  });

  it("returns no rows for no blocks and treats a capacity under one as one", () => {
    expect(balanceRowSizes(0, 3)).toEqual([]);
    expect(balanceRowSizes(2, 0)).toEqual([1, 1]);
  });

  it("counts how many minimum-width blocks fit with their gaps", () => {
    expect(blocksPerRow(1000, 240, 16)).toBe(3);
    expect(blocksPerRow(1008, 240, 16)).toBe(4);
    expect(blocksPerRow(100, 240, 16)).toBe(1);
    expect(blocksPerRow(0, 240, 16)).toBe(1);
  });

  it("cuts items into rows in order", () => {
    expect(chunkBySizes(["a", "b", "c", "d"], [2, 2])).toEqual([["a", "b"], ["c", "d"]]);
  });
});
