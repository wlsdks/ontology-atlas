import { describe, expect, it } from "vitest";

import { NOTICE_GAP_PX, NOTICE_MAX_WIDTH_PX, placeArrangeNotice } from "./arrange-notice-place";

const FREE = { minX: 300, maxX: 1500, minY: 0, maxY: 900 };
const SIZE = { width: 400, height: 48 };

describe("placeArrangeNotice", () => {
  it("centres the notice across the free map at its top when nothing is in the way", () => {
    expect(placeArrangeNotice(FREE, [], SIZE)).toEqual({ left: 700, top: NOTICE_GAP_PX, maxWidth: NOTICE_MAX_WIDTH_PX });
  });

  it("stands below the tool row and a status line under it, clear of both", () => {
    const toolRow = { minX: 400, maxX: 1100, minY: 20, maxY: 60 };
    const status = { minX: 700, maxX: 860, minY: 72, maxY: 108 };
    const place = placeArrangeNotice(FREE, [toolRow, status], SIZE);
    expect(place.top).toBe(108 + NOTICE_GAP_PX);
    expect(place.left).toBe(700);
  });

  it("ignores an obstacle beside its column", () => {
    const key = { minX: 20, maxX: 280, minY: 0, maxY: 200 };
    expect(placeArrangeNotice(FREE, [key], SIZE).top).toBe(NOTICE_GAP_PX);
  });

  it("wraps to the free map's width less its margins when the notice is wider", () => {
    const narrow = { minX: 0, maxX: 390, minY: 410, maxY: 844 };
    const place = placeArrangeNotice(narrow, [], { width: 600, height: 72 });
    expect(place).toEqual({ left: NOTICE_GAP_PX, top: 410 + NOTICE_GAP_PX, maxWidth: 390 - NOTICE_GAP_PX * 2 });
  });

  it("keeps the free map's top when no place below every obstacle fits", () => {
    const wall = { minX: 0, maxX: 1600, minY: 0, maxY: 880 };
    expect(placeArrangeNotice(FREE, [wall], SIZE).top).toBe(NOTICE_GAP_PX);
  });
});
