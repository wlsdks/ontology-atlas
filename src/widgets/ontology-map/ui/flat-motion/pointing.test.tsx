import { afterEach, expect, it, vi } from "vitest";

import { productCssValue } from "../../../../../tests/helpers/map-motion/product-css";
import { framePlan } from "../../flat-graph/frame/state";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

const ROOM = "1410x840";
/** The free map's corner, on no mark. */
const OFF_EVERY_MARK = { x: 2, y: 838 };
const PROJECT_INK = productCssValue("--map-graph-project");

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const point = (at: { x: number; y: number }) => {
  map.hover(at);
  map.settle();
};
/** Rec. 709 luma of a `#rrggbb` ink, 0 to 255: which of two drawn inks reads brighter. */
const luma = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => sum + weight * Number.parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16), 0);
const inks = () => new Map(map.dial().discs.map((d) => [d.id, d.ink]));

it("answers the pointer on every capability, drawn larger under it by the hover growth, and gives the size back when it leaves", async () => {
  map = await openSimulatedMap({ room: ROOM });
  const grow = Number(productCssValue("--map-graph-hover-grow-px"));
  const rest = map.dial();
  const capabilities = new Set(rest.clusters.flatMap((c) => c.capabilityIds));
  const discs = rest.discs.filter((d) => capabilities.has(d.id));
  expect(discs.length, "every capability has a disc").toBe(capabilities.size);
  for (const disc of discs) {
    point(disc);
    expect(map.probe().hover!(), `${disc.id} answers the pointer`).toBe(disc.id);
    expect(map.dial().discs.find((d) => d.id === disc.id)!.r, `${disc.id} grows`).toBeCloseTo(disc.r + grow, 1);
  }
  point(OFF_EVERY_MARK);
  const after = new Map(map.dial().discs.map((d) => [d.id, d.r]));
  expect(discs.filter((d) => Math.abs(after.get(d.id)! - d.r) > 0.05).map((d) => d.id), "every disc returns to its resting radius").toEqual([]);
});

it("pointing at a domain lights its own members and sinks every other, and selecting one names it and keeps it lit", async () => {
  map = await openSimulatedMap({ room: ROOM });
  const rest = map.dial();
  const restInk = inks();
  const target = rest.clusters.toSorted((a, b) => b.capabilityIds.length - a.capabilityIds.length)[0]!;
  const foreign = rest.clusters.filter((c) => c !== target).flatMap((c) => c.capabilityIds);
  point(target.chip);
  expect(map.probe().hover!()).toBe(target.domainId);
  const lit = inks();
  expect(target.capabilityIds.filter((id) => lit.get(id) !== PROJECT_INK), "own members not in the project's ink").toEqual([]);
  expect(foreign.filter((id) => lit.get(id) === restInk.get(id)), "foreign capabilities that did not sink").toEqual([]);

  const capability = target.capabilityIds[0]!;
  map.press(capability);
  map.hover(OFF_EVERY_MARK);
  map.settle();
  const selected = map.dial();
  expect(selected.texts.some((t) => t.id === capability && t.role === "capability"), "the selected capability is named").toBe(true);
  expect(selected.textOverlaps, "no admitted name crosses another under a selection").toBe(0);
  const ink = inks();
  expect(ink.get(capability), "the selected capability stays lit in the project's ink").toBe(PROJECT_INK);
  // Its domain steps back to its resting ink below the selection, yet never sinks like an unrelated
  // concept (docs/specs/2026-11-25-map-selection-scene.md, hierarchy step 3).
  const domainLuma = luma(ink.get(target.domainId)!);
  expect(domainLuma, "the selected capability's domain steps back below the selection's ink").toBeLessThan(luma(PROJECT_INK));
  expect(domainLuma, "the selected capability's domain stays above the ink unrelated concepts sink to").toBeGreaterThan(Math.min(...[...ink.values()].map(luma)));
});

it("pointing at a row of the chosen concept's panel leaves the line to it and sinks the others, until the row is left", async () => {
  map = await openSimulatedMap({ room: ROOM });
  const farEndOf = (key: string, chosen: string) => key.slice(key.indexOf(":") + 1).split(">").find((id) => id !== chosen)!;
  const lines = () => new Map(framePlan.focusArcs.map((arc) => [arc.key, arc.alpha]));
  const pointAtRow = (id: string | null) => {
    map.pointAtRow(id);
    map.settle();
  };
  const chosen = map.dial().clusters.flatMap((c) => c.capabilityIds).find((id) => {
    map.press(id);
    map.hover(OFF_EVERY_MARK);
    map.settle();
    return new Set([...lines().keys()].map((key) => farEndOf(key, id))).size > 1;
  })!;
  const rest = lines();
  const pointed = farEndOf([...rest.keys()][0]!, chosen);
  pointAtRow(pointed);
  expect(map.probe().hover!()).toBe(pointed);
  expect([...lines().keys()], "every line stays drawn").toEqual([...rest.keys()]);
  for (const [key, alpha] of lines()) {
    if (farEndOf(key, chosen) === pointed) expect(alpha, `${key} stays`).toBe(rest.get(key));
    else expect(alpha, `${key} sinks`).toBeLessThan(rest.get(key)! / 2);
  }
  pointAtRow(null);
  expect(lines()).toEqual(rest);
});
