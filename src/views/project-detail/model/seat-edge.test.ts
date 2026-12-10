import { describe, expect, it } from "vitest";

import { SEAT_EDGE_AIR_PX, seatEdgeClear } from "./seat-edge";

const line = (top: number, bottom: number) => ({ top, bottom });

describe("seatEdgeClear", () => {
  it("keeps an edge that already stands the air clear of every line", () => {
    expect(seatEdgeClear(100, [line(80, 95), line(110, 124)])).toBe(100);
  });

  it("moves an edge that cuts through a line to below it, the air past its glyphs", () => {
    expect(seatEdgeClear(100, [line(92, 106), line(130, 144)])).toBe(106 + SEAT_EDGE_AIR_PX);
  });

  it("moves an edge that would sit closer than the air above the next line past that line too", () => {
    expect(seatEdgeClear(100, [line(101, 115), line(125, 139)])).toBe(115 + SEAT_EDGE_AIR_PX);
    expect(seatEdgeClear(100, [line(92, 106), line(109, 123)])).toBe(123 + SEAT_EDGE_AIR_PX);
  });

  it("leaves a line the seat covers whole, however close its glyphs end to the edge", () => {
    expect(seatEdgeClear(100, [line(85, 100)])).toBe(100);
  });
});
