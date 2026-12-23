import { describe, expect, it } from "vitest";

import { boxAt, edgePlace, hiddenPlace, tagFits, tagOffset } from "./tag-place";

const room = { minX: 0, minY: 0, maxX: 800, maxY: 600 };
const size = { w: 120, h: 26 };
const mark = { x: 400, y: 300, r: 10 };
const name = (minX: number, minY: number, maxX: number, maxY: number) => ({ minX, minY, maxX, maxY });

describe("where an agent's tag stands", () => {
  it("stands above its mark, clear of the ring", () => {
    const { x, y } = tagOffset(mark, size, room, [], []);
    expect(x).toBe(-60);
    expect(y + size.h).toBeLessThanOrEqual(-(mark.r + 5.5));
  });

  it("goes below where a name stands above, and beside where names stand on both", () => {
    const above = name(340, 245, 460, 285);
    const below = name(340, 315, 460, 360);
    expect(tagOffset(mark, size, room, [above], []).y).toBeGreaterThan(0);
    const beside = tagOffset(mark, size, room, [name(385, 245, 415, 285), name(385, 315, 415, 360)], []);
    expect(Math.abs(beside.x + size.w / 2)).toBeGreaterThan(40);
    expect(tagOffset(mark, size, room, [above, below], [])).toBeDefined();
  });

  it("stays inside the free map and off the chrome over it", () => {
    const top = tagOffset({ ...mark, y: 20 }, size, room, [], []);
    expect(top.y).toBeGreaterThan(0);
    const offset = tagOffset(mark, size, room, [], [name(300, 200, 500, 290)]);
    expect(tagFits({ x: mark.x + offset.x, y: mark.y + offset.y }, size, room, [name(300, 200, 500, 290)])).toBe(true);
  });

  it("stands at the edge toward a concept out of view, pointing at it", () => {
    const right = edgePlace({ x: 2000, y: 300 }, size, room, []);
    expect(right.x + size.w).toBeCloseTo(room.maxX - 8);
    expect(right.y + size.h / 2).toBeCloseTo(300);
    expect(right.angle).toBeCloseTo(0);
    const up = edgePlace({ x: 400, y: -500 }, size, room, []);
    expect(up.y).toBeCloseTo(8);
    expect(up.angle).toBeCloseTo(-Math.PI / 2);
  });

  it("slides along the edge off the chrome that stands there", () => {
    const key = name(640, 270, 800, 330);
    const at = edgePlace({ x: 2000, y: 300 }, size, room, [key]);
    const box = boxAt(at, size);
    expect(box.maxX).toBeCloseTo(room.maxX - 8);
    expect(box.maxY <= key.minY || box.minY >= key.maxY).toBe(true);
  });

  it("stands above the key for a concept the map does not draw", () => {
    const key = name(300, 540, 500, 590);
    const at = hiddenPlace(size, room, [key]);
    expect(at.x + size.w / 2).toBe(400);
    expect(at.y + size.h).toBe(key.minY - 16);
  });
});
