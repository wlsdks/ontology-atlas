import { describe, expect, it } from "vitest";
import { namedExtentOf } from "./named-extent";

const ROOM = 1000;
const MOST = 5;
const plain = { minX: 0, maxX: 100, minY: 0, maxY: 100 };
type Box = typeof plain;
const fitScale = (b: Box) => Math.min(MOST, ROOM / (b.maxX - b.minX), ROOM / (b.maxY - b.minY));
const right = (px: number) => (scale: number): Box => ({ ...plain, maxX: 100 + px / scale });

describe("the room the names of a map take", () => {
  it("answers bounds whose fit is the largest scale at which the names fit", () => {
    const extent = namedExtentOf(plain, right(700), fitScale);
    const scale = fitScale(extent);
    expect(scale).toBeCloseTo(3, 1);
    expect(100 * scale + 700).toBeLessThanOrEqual(ROOM + 1);
    expect((extent.minX + extent.maxX) / 2, "the middle of concepts and names together").toBeCloseTo(50 + 350 / scale, 3);
  });

  it("keeps the scale of the concepts alone where the names fit it", () => {
    expect(namedExtentOf(plain, right(100), fitScale)).toEqual(right(100)(MOST));
  });

  it("stands where the names were weighed when one changes sides above that scale", () => {
    const turns = (scale: number) => (scale > 2 ? right(900)(scale) : plain);
    const extent = namedExtentOf(plain, turns, fitScale);
    expect(fitScale(extent)).toBeCloseTo(2, 2);
    expect(fitScale(extent)).toBeLessThanOrEqual(2);
  });
});
