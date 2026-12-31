import { afterEach, describe, expect, it, vi } from "vitest";
import { TOKENS } from "../../../../../../../tests/helpers/map-motion/flat-frames";
import { LinesOnFlat, storefront } from "../../../../../../../tests/helpers/map-motion/lens-lines-on-flat";
import { clearDialFrame } from "../../../../dial/frame/frame";
import type { MapLensLine } from "./line-set";

vi.mock("../../../../flat-graph/tokens", async (actual) => ({ ...(await actual<object>()), readFlatGraphTokens: () => TOKENS }));

const CART: MapLensLine = { number: 1, from: "capability:cart", to: "capability:checkout" };
const TO_ELEMENT: MapLensLine = { number: 2, from: "capability:flash-sale", to: "element:cj-logistics" };
const store = storefront();

afterEach(() => clearDialFrame());

describe("which disc each end stands on", () => {
  it("is told once while it stays, and again as the zoom folds an end away or opens it", () => {
    const map = new LinesOnFlat(store, [CART, TO_ELEMENT]);
    map.view = { ...map.view, zoom: 0.4 };
    map.run();
    expect(map.told).toHaveLength(1);
    const folded = map.told[0]!;
    expect(folded.get("capability:cart")).toBe("capability:cart");
    expect(folded.get("element:cj-logistics")).not.toBe("element:cj-logistics");
    map.run();
    map.choose(CART);
    map.run();
    expect(map.told).toHaveLength(1);
    map.view = { ...map.view, zoom: 6 };
    map.run();
    expect(map.told.at(-1)!.get("element:cj-logistics")).toBe("element:cj-logistics");
    expect(map.told).toHaveLength(2);
  });
});

describe("what a choice wants to see", () => {
  const wants = (map: LinesOnFlat, line: MapLensLine) => {
    const show = vi.fn();
    const keep = vi.fn();
    map.choose(line);
    map.sight.wanted = { ends: [line.from, line.to!], show, keep };
    map.run();
    return { show, keep };
  };

  it("moves nothing while its ends and its number are in the free map", () => {
    const map = new LinesOnFlat(store, [CART, TO_ELEMENT]);
    map.run();
    const { show, keep } = wants(map, CART);
    expect(show).not.toHaveBeenCalled();
    expect(keep).toHaveBeenCalledTimes(1);
    expect(map.sight.wanted).toBeNull();
  });

  it("is shown once when an end lies beyond the free map", () => {
    const map = new LinesOnFlat(store, [CART, TO_ELEMENT]);
    map.run();
    map.free = { ...map.free, maxX: map.free.minX + 40 };
    const { show, keep } = wants(map, CART);
    expect(show).toHaveBeenCalledTimes(1);
    map.run();
    expect(show).toHaveBeenCalledTimes(1);
    expect(keep).not.toHaveBeenCalled();
  });
});
