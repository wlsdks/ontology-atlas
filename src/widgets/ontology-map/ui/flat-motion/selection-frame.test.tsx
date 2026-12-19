import { afterEach, describe, expect, it, vi } from "vitest";

import { dragTrace, TRACKPAD_120 } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import { busyHubMapGraph } from "../../../../../tests/helpers/map-motion/frozen-graph";
import { elementsByContainer } from "../../../../../tests/helpers/map-motion/open-star-judge";
import { productCssValue } from "../../../../../tests/helpers/map-motion/product-css";
import { domainFrameFaults, FRAME_TOKENS, hubFrameFaults, namesUnder, overlaps, type FrameTokens } from "../../../../../tests/helpers/map-motion/selection-frame-judge";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

const TOKENS = Object.fromEntries(Object.entries(FRAME_TOKENS).map(([key, name]) => [key, Number(productCssValue(name))])) as FrameTokens;
/** The canvas corner, on no mark, where the pointer rests after a press. */
const CORNER = { x: 2, y: 947 };

/** The names a lit line still runs through, by window and element needs: the whole list, so a placement that clears one shortens it. */
const STILL_CROSSED = {
  "1512x949": {
    pressedAtRest: ["line needs:capability:returns-0>capability:inventory-1 runs through capability:capability:returns-4"],
    withElementNames: [] as string[],
  },
  "1920x1080": {
    pressedAtRest: [] as string[],
    withElementNames: [
      "line needs:capability:catalog-0>capability:payments-1 runs through element:element:catalog-2-0",
      "line needs:capability:inventory-0>element:inventory-1-2 runs through element:element:inventory-1-1",
      "line needs:capability:shipping-0>element:shipping-2-2 runs through domain:domain:shipping",
    ],
  },
};

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const select = (id: string) => {
  const zoomWhenPressed = map.dial().zoomRatio;
  map.press(id);
  map.hover(CORNER);
  map.settle();
  return zoomWhenPressed;
};
const deselect = () => {
  map.deselect();
  map.settle();
};
const hubs = () => map.dial().clusters.flatMap((c) => c.capabilityIds.filter((id) => id.endsWith("-0"))).sort();
/** A pressed hub breaks no rule of its frame, unless a line runs through a name: those are answered. */
const crossings = (id: string, zoomWhenPressed: number) => {
  const faults = hubFrameFaults(map.dial(), id, zoomWhenPressed, TOKENS);
  const crossed = faults.filter((fault) => fault.includes(" runs through "));
  expect([...faults.filter((fault) => !crossed.includes(fault)), ...coveredNames()], id).toEqual([]);
  return crossed;
};
const coveredNames = () => namesUnder(map.dial(), map.covers());

describe.each(["1512x949", "1920x1080"] as const)("a selection in a %s window", (room) => {
  it("frames each hub pressed at rest, with its domain and neighbours named clear of every panel, line and name", async () => {
    map = await openSimulatedMap({ room, graph: busyHubMapGraph() });
    expect(hubs()).toHaveLength(6);
    const crossed = [];
    for (const id of hubs()) {
      const zoomWhenPressed = select(id);
      crossed.push(...crossings(id, zoomWhenPressed));
      deselect();
    }
    expect(crossed).toEqual(STILL_CROSSED[room].pressedAtRest);
  });

  it("frames each domain's star, its members apart and its names clear of every panel and line", async () => {
    map = await openSimulatedMap({ room, graph: busyHubMapGraph() });
    const elementsOf = elementsByContainer(map.probe().edges());
    for (const { domainId } of map.dial().clusters) {
      select(domainId);
      expect([...domainFrameFaults(map.dial(), domainId, elementsOf, TOKENS), ...coveredNames()], domainId).toEqual([]);
      deselect();
    }
  });

  it("frames a hub pressed while its partner in the previous domain is selected as it does from rest, its element names yielding", async () => {
    map = await openSimulatedMap({ room, graph: busyHubMapGraph(true) });
    const crossed = [];
    let retargeted = 0;
    for (const id of hubs()) {
      const needs = map.probe().edges().filter((e) => e.kind === "depends" && e.sourceId === id).map((e) => e.targetId);
      const partner = needs.find((to) => to.endsWith("-1") && to.split("-")[0] !== id.split("-")[0])!;
      select(partner);
      if (map.inView([id])) {
        const zoomWhenPressed = select(id);
        expect(map.dial().texts.some((t) => t.role === "element"), `${id}'s lit picture names elements`).toBe(true);
        crossed.push(...crossings(id, zoomWhenPressed));
        retargeted += 1;
      }
      deselect();
    }
    expect(retargeted).toBeGreaterThan(0);
    expect(crossed).toEqual(STILL_CROSSED[room].withElementNames);
  });
});

it("draws no name under the chrome on any frame of a pan that carries one onto it", async () => {
  map = await openSimulatedMap({ room: "1512x949", graph: busyHubMapGraph(), reducedMotion: true });
  const stage = map.stage();
  const centre = (b: { minX: number; minY: number; maxX: number; maxY: number }) => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
  for (const { what, box } of map.covers()) {
    // A frame reuses the last one's boxes, so the ones read now are kept.
    const names = structuredClone(map.dial().texts.filter((t) => t.role === "domain"));
    // A side panel is met at its own edge, short of where the map springs back.
    const to = { x: box.minX === 0 ? box.maxX : centre(box).x, y: centre(box).y };
    const name = names.toSorted((a, b) => Math.hypot(centre(a.box).x - to.x, centre(a.box).y - to.y) - Math.hypot(centre(b.box).x - to.x, centre(b.box).y - to.y))[0]!;
    const by = { x: to.x - centre(name.box).x, y: to.y - centre(name.box).y };
    const disc = () => map.dial().discs.find((d) => d.id === name.id)!;
    const was = { ...disc() };
    const covered = new Set<string>();
    let landed = false;
    // Past its limit the map springs back once let go, so where the name lands is read while it moves.
    await stage.play(dragTrace(map.bareGround(), [by], TRACKPAD_120, 40), () => {
      const moved = { x: disc().x - was.x, y: disc().y - was.y };
      const lands = { minX: name.box.minX + moved.x, maxX: name.box.maxX + moved.x, minY: name.box.minY + moved.y, maxY: name.box.maxY + moved.y };
      landed ||= overlaps(lands, box);
      coveredNames().forEach((under) => covered.add(under));
    });
    expect(landed, `${name.text}'s name lands on ${what}`).toBe(true);
    expect([...covered], `names drawn under the chrome during the pan onto ${what}`).toEqual([]);
  }
});
