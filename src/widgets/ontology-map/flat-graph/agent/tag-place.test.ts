import { describe, expect, it } from "vitest";

import { boxAt, edgePlace, hiddenPlace, sideOffset, tagSide, type TagObstacle, type TagSide, type TagSize } from "./tag-place";

const room = { minX: 0, minY: 0, maxX: 800, maxY: 600 };
const size = { w: 120, h: 26 };
const mark = { x: 400, y: 300, r: 10 };
const name = (minX: number, minY: number, maxX: number, maxY: number) => ({ minX, minY, maxX, maxY });
const drawn = (kind: TagObstacle["kind"], minX: number, minY: number, maxX: number, maxY: number): TagObstacle => ({ kind, box: { minX, minY, maxX, maxY } });

/** What a tag on `side` lies over, an element's dot aside. */
function over(at: { x: number; y: number; r: number }, tag: TagSize, side: TagSide, drawnThere: readonly TagObstacle[]): TagObstacle[] {
  const offset = sideOffset(side, at.r, tag);
  const box = boxAt({ x: at.x + offset.x, y: at.y + offset.y }, tag);
  return drawnThere.filter(({ kind, box: other }) => kind !== "dot" && box.minX < other.maxX && box.maxX > other.minX && box.minY < other.maxY && box.maxY > other.minY);
}

/** What this repository's own map draws round two concepts at 1728 wide, in canvas px. */
const BY_AGENT_ACCESS: TagObstacle[] = ([
  ["domain", 871, 541, 974, 560],
  ["name", 904, 564, 942, 575],
  ["name", 806, 409, 910, 421],
  ["name", 907, 437, 978, 449],
  ["name", 805, 461, 890, 472],
  ["name", 887, 482, 962, 494],
  ["mark", 980, 470, 996, 488],
  ["mark", 892, 458, 910, 474],
  ["mark", 868, 480, 884, 496],
  ["mark", 933, 455, 951, 473],
  ["mark", 918, 406, 936, 424],
  ["domain", 910, 506, 936, 532],
  ["dot", 924, 401, 930, 407],
  ["dot", 933, 422, 939, 428],
  ["dot", 908, 410, 914, 416],
  ["dot", 938, 402, 944, 408],
  ["dot", 943, 451, 949, 457],
  ["dot", 945, 474, 951, 480],
  ["dot", 925, 455, 931, 461],
  ["dot", 993, 471, 999, 477],
] as const).map(([kind, minX, minY, maxX, maxY]) => ({ kind, box: { minX, minY, maxX, maxY } }));
const BY_WORKBENCH: TagObstacle[] = ([
  ["domain", 509, 762, 612, 781],
  ["name", 541, 785, 579, 796],
  ["name", 452, 671, 517, 683],
  ["name", 642, 682, 706, 694],
  ["name", 606, 637, 691, 648],
  ["name", 605, 700, 648, 711],
  ["name", 375, 769, 470, 781],
  ["name", 640, 809, 715, 820],
  ["name", 418, 706, 503, 717],
  ["name", 561, 638, 581, 649],
  ["name", 651, 768, 681, 779],
  ["name", 470, 734, 532, 745],
  ["mark", 472, 766, 488, 784],
  ["mark", 560, 678, 578, 694],
  ["mark", 506, 702, 522, 720],
  ["mark", 620, 680, 638, 696],
  ["mark", 522, 668, 540, 686],
  ["mark", 542, 636, 558, 652],
  ["mark", 632, 764, 648, 782],
  ["mark", 450, 730, 468, 748],
  ["mark", 586, 696, 602, 714],
  ["mark", 584, 634, 602, 652],
  ["domain", 546, 726, 574, 754],
  ["dot", 524, 665, 530, 671],
  ["dot", 634, 679, 640, 685],
  ["dot", 593, 630, 599, 636],
] as const).map(([kind, minX, minY, maxX, maxY]) => ({ kind, box: { minX, minY, maxX, maxY } }));

describe("where an agent's tag stands", () => {
  it("takes the nearest free side, below first", () => {
    expect(tagSide(mark, size, room, [], [])).toEqual({ x: 0, y: 1, out: 0 });
    const { y } = sideOffset({ x: 0, y: 1, out: 0 }, mark.r, size);
    expect(y).toBeGreaterThanOrEqual(mark.r + 5.5);
    const below = drawn("name", 340, 319, 460, 360);
    const above = drawn("name", 340, 245, 460, 281);
    expect(tagSide(mark, size, room, [below], [])).toEqual({ x: 0, y: -1, out: 0 });
    expect(tagSide(mark, size, room, [below, above], [])).toEqual({ x: 1, y: 0, out: 0 });
  });

  it("stays inside the free map and off the chrome over it", () => {
    expect(tagSide({ ...mark, y: 580 }, size, room, [], [])).toEqual({ x: 0, y: -1, out: 0 });
    expect(tagSide(mark, size, room, [], [name(300, 310, 500, 400)])).toEqual({ x: 0, y: -1, out: 0 });
  });

  it("covers no domain where every side is taken", () => {
    const domain = drawn("domain", 300, 310, 500, 420);
    const crowd = drawn("name", 0, 0, 800, 305);
    const side = tagSide(mark, size, room, [domain, crowd, drawn("name", 0, 305, 295, 600), drawn("name", 505, 305, 800, 600)], []);
    expect(over(mark, size, side, [domain])).toEqual([]);
  });

  it("keeps its side whatever comes to lie there, but for a domain or the edge of the room", () => {
    const held = { x: 0, y: 1, out: 0 } as const;
    expect(tagSide(mark, size, room, [drawn("name", 340, 315, 460, 360)], [], held)).toEqual(held);
    expect(tagSide(mark, size, room, [drawn("domain", 340, 315, 460, 360)], [], held)).not.toEqual(held);
    expect(tagSide(mark, size, room, [drawn("domain", 0, 0, 800, 600)], [], held)).toEqual(held);
    expect(tagSide({ ...mark, y: 580 }, size, room, [], [], held)).not.toEqual(held);
  });

  it("clears the domain and its name beside a read of thirty, and the names above a new relation", () => {
    const wide = { minX: 0, minY: 60, maxX: 1140, maxY: 1000 };
    const many = { x: 988, y: 479, r: 8.5 };
    expect(over(many, { w: 102, h: 28 }, tagSide(many, { w: 102, h: 28 }, wide, BY_AGENT_ACCESS, []), BY_AGENT_ACCESS)).toEqual([]);
    const relation = { x: 514, y: 711, r: 8.5 };
    expect(over(relation, { w: 95, h: 28 }, tagSide(relation, { w: 95, h: 28 }, wide, BY_WORKBENCH, []), BY_WORKBENCH)).toEqual([]);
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
