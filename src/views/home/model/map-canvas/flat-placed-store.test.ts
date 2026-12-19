import { afterEach, describe, expect, it } from "vitest";
import { readFlatPlaced, writeFlatPlaced } from "./flat-placed-store";

const KEY = "atlas.map.flat-rings.v1:local:alpha";

describe("flat placed store", () => {
  afterEach(() => window.localStorage.clear());

  it("keeps one mark per vault identity", () => {
    writeFlatPlaced("local:alpha");
    expect(readFlatPlaced("local:alpha")).toBe(true);
    expect(readFlatPlaced("local:beta")).toBe(false);
  });

  it("reads the record an earlier version stored as placed, and replaces it with the mark", () => {
    const record = JSON.stringify({ version: 1, order: ["domain:b", "domain:a"], radiusByStep: [], angleById: {}, itemOrder: {} });
    window.localStorage.setItem(KEY, record);
    expect(readFlatPlaced("local:alpha")).toBe(true);
    writeFlatPlaced("local:alpha");
    expect(window.localStorage.getItem(KEY)).toBe("1");
    expect(readFlatPlaced("local:alpha")).toBe(true);
  });
});
