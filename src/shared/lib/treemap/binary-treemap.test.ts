import { describe, expect, it } from "vitest";

import { compareTreemapItems, fitTreemap, insetForGap, partitionInOrder, type Box, type TreemapItem } from "./binary-treemap";

const BOX: Box = { x: 0, y: 0, width: 900, height: 600 };

function items(values: readonly number[]): TreemapItem<number>[] {
  return values.map((value, index) => ({ value, key: `item-${String(index).padStart(3, "0")}`, data: index }));
}

/** The partition of items sorted largest first, ties by key: what `fitTreemap` lays out when every item fits. */
const binaryTreemap = <T,>(list: readonly TreemapItem<T>[], box: Box) => partitionInOrder([...list].sort(compareTreemapItems), box);

const area = (rect: { width: number; height: number }) => rect.width * rect.height;

describe("binaryTreemap", () => {
  it("gives every item the share of the box its value holds, within 1px²", () => {
    const values = [27, 18, 18, 17, 9, 6, 5, 5, 3, 2, 1, 1];
    const total = values.reduce((sum, value) => sum + value, 0);
    const rects = binaryTreemap(items(values), BOX);
    expect(rects).toHaveLength(values.length);
    for (const rect of rects) {
      expect(Math.abs(area(rect) - (rect.item.value / total) * area(BOX))).toBeLessThanOrEqual(1);
    }
  });

  it("tiles the box exactly: no overlap, nothing outside, the areas sum to the box", () => {
    const rects = binaryTreemap(items([8, 5, 5, 3, 2, 2, 1]), { x: 10, y: 20, width: 400, height: 300 });
    expect(rects.reduce((sum, rect) => sum + area(rect), 0)).toBeCloseTo(400 * 300, 6);
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(rect.y).toBeGreaterThanOrEqual(20 - 1e-9);
      expect(rect.x + rect.width).toBeLessThanOrEqual(410 + 1e-9);
      expect(rect.y + rect.height).toBeLessThanOrEqual(320 + 1e-9);
    }
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) {
        const overlapWidth = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapHeight = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        expect(overlapWidth > 1e-9 && overlapHeight > 1e-9, `${a.item.key} overlaps ${b.item.key}`).toBe(false);
      }
    }
  });

  it("cuts the list where its running sum first reaches half, along the longer side", () => {
    // 10 alone reaches half of 16, so it takes the left 10/16 of a wide box.
    const [first, ...rest] = binaryTreemap(items([10, 3, 2, 1]), BOX);
    expect(first.item.value).toBe(10);
    expect(first).toMatchObject({ x: 0, y: 0, height: 600 });
    expect(first.width).toBeCloseTo((900 * 10) / 16, 9);
    for (const rect of rest) expect(rect.x).toBeGreaterThanOrEqual(first.width - 1e-9);
    // A tall box is cut across.
    const [top] = binaryTreemap(items([10, 3, 2, 1]), { x: 0, y: 0, width: 300, height: 800 });
    expect(top).toMatchObject({ x: 0, y: 0, width: 300 });
    expect(top.height).toBeCloseTo(500, 9);
  });

  it("cuts before the item that crosses half when that leaves the nearer split, as d3's binary layout does", () => {
    // Half of 80 is 40: 27 alone misses it by 13, 27 + 18 overshoots by 5, so the cut falls after 18.
    const nearerAfter = binaryTreemap(items([27, 18, 18, 17]), BOX);
    expect(nearerAfter.slice(0, 2).every((rect) => rect.x === 0)).toBe(true);
    // Half of 10 is 5: 4 misses it by 1, 4 + 3 overshoots by 2, so 4 stands alone.
    const [alone, three] = binaryTreemap(items([4, 3, 2, 1]), BOX);
    expect(alone).toMatchObject({ x: 0, y: 0, width: 360, height: 600 });
    // The right 540×600 is taller than wide, so 3 of the remaining 6 takes its top half.
    expect(three.item.value).toBe(3);
    expect(three).toMatchObject({ x: 360, y: 0, width: 540, height: 300 });
  });

  it("bounds no aspect ratio: one value that dwarfs another leaves a sliver", () => {
    const [, small] = binaryTreemap(items([50, 1]), BOX);
    expect(Math.max(small.width, small.height) / Math.min(small.width, small.height)).toBeGreaterThan(30);
  });

  it("halves a run of zero values by count instead of recursing once per item", () => {
    const values = [5, ...Array.from({ length: 6000 }, () => 0)];
    const rects = binaryTreemap(items(values), BOX);
    expect(rects).toHaveLength(6001);
    expect(area(rects.find((rect) => rect.item.value === 5)!)).toBeCloseTo(area(BOX), 6);
  });

  it("orders equal values by key, whatever order they arrive in", () => {
    const forward = binaryTreemap(items([3, 3, 3, 3]), BOX).map((rect) => rect.item.key);
    const backward = binaryTreemap(items([3, 3, 3, 3]).reverse(), BOX).map((rect) => rect.item.key);
    expect(forward).toEqual(["item-000", "item-001", "item-002", "item-003"]);
    expect(backward).toEqual(forward);
  });

  it("places the largest item first, at the box's top-left corner", () => {
    const rects = binaryTreemap(items([1, 2, 9, 4]), BOX);
    expect(rects[0].item.value).toBe(9);
    expect(rects[0]).toMatchObject({ x: 0, y: 0 });
  });

  it("splits by count when every value is zero, and returns nothing for no items", () => {
    const rects = binaryTreemap(items([0, 0, 0]), { x: 0, y: 0, width: 300, height: 100 });
    for (const rect of rects) expect(area(rect)).toBeCloseTo(10_000, 6);
    expect(binaryTreemap([], BOX)).toEqual([]);
  });

  it("takes one item as the whole box", () => {
    expect(binaryTreemap(items([5]), BOX)).toEqual([{ item: items([5])[0], ...BOX }]);
  });
});

describe("insetForGap", () => {
  const bounds: Box = { x: 0, y: 0, width: 100, height: 100 };

  it("keeps outer edges flush and steps inner edges back half the gap each", () => {
    expect(insetForGap({ x: 0, y: 0, width: 50, height: 100 }, bounds, 6)).toEqual({ x: 0, y: 0, width: 47, height: 100 });
    expect(insetForGap({ x: 50, y: 0, width: 50, height: 100 }, bounds, 6)).toEqual({ x: 53, y: 0, width: 47, height: 100 });
  });

  it("leaves the same whole-pixel gap between neighbours cut at a fraction", () => {
    const left = insetForGap({ x: 0, y: 0, width: 33.4, height: 100 }, bounds, 4);
    const right = insetForGap({ x: 33.4, y: 0, width: 66.6, height: 100 }, bounds, 4);
    expect(right.x - (left.x + left.width)).toBe(4);
  });
});

describe("fitTreemap", () => {
  const floor = { width: 64, height: 40 };
  const fold = (hidden: readonly TreemapItem<number>[]): TreemapItem<number> => ({
    value: hidden.reduce((sum, item) => sum + item.value, 0),
    key: "fold",
    data: -hidden.length,
  });

  it("keeps every item when all of them meet the floor", () => {
    const fitted = fitTreemap(items([5, 4, 3]), BOX, { floor, gapPx: 4, fold });
    expect(fitted.hidden).toEqual([]);
    expect(fitted.rects).toHaveLength(3);
  });

  it("folds the smallest items into one rect valued at their sum when they would fall under the floor", () => {
    const values = [400, ...Array.from({ length: 40 }, () => 1)];
    const fitted = fitTreemap(items(values), { x: 0, y: 0, width: 400, height: 300 }, { floor, gapPx: 4, fold });
    expect(fitted.hidden.length).toBeGreaterThanOrEqual(2);
    for (const rect of fitted.rects) {
      expect(rect.box.width).toBeGreaterThanOrEqual(floor.width);
      expect(rect.box.height).toBeGreaterThanOrEqual(floor.height);
    }
    const folded = fitted.rects.find((rect) => rect.item.key === "fold")!;
    expect(folded.item.value).toBe(fitted.hidden.reduce((sum, item) => sum + item.value, 0));
    // The largest items are the ones kept.
    const keptValues = fitted.rects.filter((rect) => rect.item.key !== "fold").map((rect) => rect.item.value);
    expect(Math.min(...keptValues)).toBeGreaterThanOrEqual(Math.max(...fitted.hidden.map((item) => item.value)));
  });

  it("lays the fold out last, so the largest drawn item keeps the first corner even when the fold outweighs it", () => {
    const values = [60, 30, ...Array.from({ length: 120 }, () => 1)];
    const fitted = fitTreemap(items(values), { x: 0, y: 0, width: 400, height: 300 }, { floor, gapPx: 4, fold });
    const folded = fitted.rects.find((rect) => rect.item.key === "fold")!;
    expect(folded.item.value, "the fold outweighs every kept item").toBeGreaterThan(60);
    expect(fitted.rects[0].item.value).toBe(60);
    expect(fitted.rects[0].box).toMatchObject({ x: 0, y: 0 });
    expect(fitted.rects.at(-1)).toBe(folded);
  });

  it("folds everything into one rect filling the box when not even one item and a fold fit", () => {
    const fitted = fitTreemap(items([1, 1, 1]), { x: 0, y: 0, width: 70, height: 45 }, { floor, gapPx: 4, fold });
    expect(fitted.hidden).toHaveLength(3);
    expect(fitted.rects).toEqual([{ item: expect.objectContaining({ key: "fold" }), box: { x: 0, y: 0, width: 70, height: 45 } }]);
  });
});
