import { afterEach, describe, expect, it, vi } from "vitest";

import { elementsByContainer, OPEN_TOKEN_NAMES, openStarFaults, readStar, type OpenTokens } from "../../../../../tests/helpers/map-motion/open-star-judge";
import { productCssValue } from "../../../../../tests/helpers/map-motion/product-css";
import { openSimulatedMap, type Room, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

const ROOMS: readonly { at: string; room: Room; dock: boolean }[] = [
  { at: "1410x840 with the dock closed", room: "1410x840", dock: false },
  { at: "1280x800 with the dock open", room: "1280x800", dock: true },
];
const DOMAINS = ["domain:agent-access", "domain:code-evidence", "domain:human-workbench", "domain:meaning-layer"];
/** Members pressed per domain, the smallest drawn first. */
const PRESSED_MEMBERS = 3;
const SAME_VIEW_PX = 1;

const TOKENS = Object.fromEntries(Object.entries(OPEN_TOKEN_NAMES).map(([key, name]) => [key, Number(productCssValue(`--map-graph-${name}`))])) as unknown as OpenTokens;

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const press = (id: string) => {
  map.press(id);
  map.settle();
};

describe.each(ROOMS)("at $at", ({ room, dock }) => {
  it.each(DOMAINS)("a press on %s opens its star across the free map with marks big enough to press, and a deselect gives the overview back", async (domainId) => {
    map = await openSimulatedMap({ room, dock });
    const elementsOf = elementsByContainer(map.probe().edges());
    const rest = map.dial();
    const home = rest.discs.find((d) => d.id === domainId)!;
    press(domainId);
    const star = readStar(map.dial(), domainId, elementsOf);
    expect(star.marks.length, "the star draws itself, its members and every element either holds").toBe(map.starOf(domainId).size);
    expect(openStarFaults(star, readStar(rest, domainId, elementsOf), elementsOf, TOKENS, (m) => map.probe().nodeAt!(m.x, m.y))).toEqual([]);

    const smallest = star.marks.filter((m) => m.kind === "capability").sort((a, b) => a.r - b.r).slice(0, PRESSED_MEMBERS);
    for (const { id } of smallest) {
      if (map.selected() !== domainId) press(domainId);
      const landed = map.dial().zoomRatio;
      press(id);
      expect(map.dial().zoomRatio, `${id} pressed in the opened star keeps its zoom`).toBeGreaterThanOrEqual(landed * (1 - 1e-3));
    }

    press(domainId);
    map.deselect();
    map.settle();
    const back = map.dial();
    const returned = back.discs.find((d) => d.id === domainId)!;
    expect(back.zoomRatio, "a deselect returns the zoom the reader left").toBeCloseTo(rest.zoomRatio, 4);
    expect(Math.hypot(returned.x - home.x, returned.y - home.y), "a deselect returns the domain to where it stood").toBeLessThan(SAME_VIEW_PX);
  });
});
