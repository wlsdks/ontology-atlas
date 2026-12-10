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

  describe("over the two-column side (@max-[50rem]), whose columns' lines interleave", () => {
    // What to check (left) at a 24 px pitch and recent changes (right) at 20 px, offset by their
    // headings; the column hands them over left column first, as the tree walk reads them.
    const left = [line(0, 16), line(24, 40), line(48, 64), line(72, 88), line(96, 112)];
    const right = [line(6, 20), line(26, 40), line(46, 60), line(66, 80), line(86, 100)];
    const both = [...left, ...right];

    const clearOf = (edge: number, lines: readonly { top: number; bottom: number }[]) =>
      lines.every((box) => box.bottom <= edge || box.top >= edge + SEAT_EDGE_AIR_PX);

    it("ends where neither column has a line under the edge or within the air of it", () => {
      for (const edge of [3, 18, 30, 41, 50, 63, 70, 85]) {
        const clear = seatEdgeClear(edge, both);
        expect(clear, `edge ${edge}`).toBeGreaterThanOrEqual(edge);
        expect(clearOf(clear, both), `edge ${edge} -> ${clear}`).toBe(true);
      }
    });

    it("stops at the first place clear in both columns, not further", () => {
      // From 18: right 6-20 is cut, so past it by the air, 22; left 24-40 starts the air away.
      expect(seatEdgeClear(18, both)).toBe(20 + SEAT_EDGE_AIR_PX);
      // From 50 the columns hand the edge on line by line (60, 64, 80, 88, 100) until left 96-112
      // ends with no line of either column within the air after it.
      expect(seatEdgeClear(50, both)).toBe(112 + SEAT_EDGE_AIR_PX);
      // The edge stays put or stands the air past a line it covers; no such place before the
      // answer is clear.
      for (const edge of [3, 18, 30, 41, 50, 63, 70, 85]) {
        const clear = seatEdgeClear(edge, both);
        const places = [edge, ...both.map((box) => box.bottom + SEAT_EDGE_AIR_PX)].filter((place) => place >= edge && place < clear);
        for (const place of places) expect(clearOf(place, both), `edge ${edge}: ${place} is not clear`).toBe(false);
      }
    });

    it("gives the same edge whichever column's lines come first", () => {
      for (const edge of [3, 18, 50, 85]) expect(seatEdgeClear(edge, [...right, ...left])).toBe(seatEdgeClear(edge, both));
    });
  });
});

