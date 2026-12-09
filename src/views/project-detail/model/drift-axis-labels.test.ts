import { describe, expect, it } from "vitest";
import { placeAxisLabels } from "./drift-axis-labels";
import { marksFromDays } from "./drift-track";

const WIDTHS = { start: 40, document: 60, code: 50, both: 120 };
const TRACK = 280;
const GAP = 8;

describe("placeAxisLabels", () => {
  it("centres each label under its tick and names the axis's start where it has room", () => {
    // Document 6 days ago sits 8/14 along the track (160px), code yesterday 13/14.
    const places = placeAxisLabels(marksFromDays({ documentAgo: 6, codeAgo: 1 }), TRACK, WIDTHS, GAP);
    expect(places.document).toBeCloseTo(160 - 30, 5);
    // The code label would run past the end, so it stops at the track's right edge.
    expect(places.code).toBe(TRACK - WIDTHS.code);
    expect(places.both).toBeNull();
    expect(places.start).toBe(0);
  });

  it("names both ticks in one label when their own labels would touch", () => {
    const places = placeAxisLabels(marksFromDays({ documentAgo: 1, codeAgo: 0 }), TRACK, WIDTHS, GAP);
    expect(places).toMatchObject({ document: null, code: null });
    expect(places.both).toBe(TRACK - WIDTHS.both);
    expect(places.start).toBe(0);
  });

  it("drops the start label when a tick's label needs that room", () => {
    const places = placeAxisLabels(marksFromDays({ documentAgo: 13, codeAgo: 1 }), TRACK, WIDTHS, GAP);
    expect(places.document).toBe(0);
    expect(places.start).toBeNull();
  });

  it("puts a document older than the axis at its start, where the cap says its age", () => {
    const places = placeAxisLabels(marksFromDays({ documentAgo: 30, codeAgo: 2 }), TRACK, WIDTHS, GAP);
    expect(places.document).toBe(0);
    expect(places.start).toBeNull();
  });

  it("labels the one known tick when the other time is unknown", () => {
    const places = placeAxisLabels(marksFromDays({ documentAgo: null, codeAgo: 3 }), TRACK, WIDTHS, GAP);
    expect(places).toMatchObject({ document: null, both: null });
    expect(places.code).not.toBeNull();
  });
});
