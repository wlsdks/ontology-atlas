import { afterEach, describe, expect, it, vi } from "vitest";

import { busyHubMapGraph, FROZEN_GRAPH, smallCloudMapGraph } from "../../../../../tests/helpers/map-motion/frozen-graph";
import { productTextWidth } from "../../../../../tests/helpers/map-motion/product-text-widths";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";
import { bareBesideFreeGround, cutOrCovered } from "../../../../../tests/helpers/map-motion/window-fit-judge";
import { readFlatGraphTokens } from "../../flat-graph/tokens";

/**
 * The map's names in every window the app opens in, not the one a defect was seen in: from the
 * smallest window (1040 by 720) up, on three folders, at rest and with a concept selected, no name is
 * cut, covered or dropped where there was room for it.
 */
const WINDOWS = [[1040, 720], [1160, 760], [1280, 800], [1448, 949], [1920, 1080], [2560, 1300]] as const;
const RECORDED = { room: "1280x800", x: 1280, y: 800 } as const;
const FOLDERS = { "the repository's own vault": FROZEN_GRAPH, "busy hubs with long names": busyHubMapGraph(), "a small cloud": smallCloudMapGraph() };
/**
 * What today's map breaks, by window width and folder. A fixed one leaves this list; no new one joins it without a reason.
 * - A dot beside free ground at rest: a name shown at one zoom must also fit at the next, the map's own trade.
 * - The chosen name under the index: the camera frames it on the right of its mark and the frame draws it on the left.
 */
const KNOWN: Record<string, readonly string[]> = {
  "1040 busy hubs with long names": [`at rest: "catalog step 3 named at length" of domain:catalog is a bare dot beside free ground`],
  "1160 the repository's own vault": [`at rest: "Vault Git history" of domain:human-workbench is a bare dot beside free ground`],
  "1280 the repository's own vault": ["leaves the free map", "under data-map-name-obstacle", "under topology-index-panel"].map((fault) => `capability:in-app-coding-agent selected: capability "In-app coding agent session" ${fault}`),
  "1920 the repository's own vault": [`at rest: "Recorded unknowns" of domain:human-workbench is a bare dot beside free ground`],
};
/** Each window selects every fourth concept, from a different one, so the windows together select them all. */
const EVERY = 4;
/** The camera, the panel and the star's opening are over well before this many frames. */
const SELECTION_FRAMES = 90;

let map: SimulatedMap | undefined;
afterEach(() => {
  map?.close();
  map = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(Object.entries(FOLDERS))("%s", (folder, graph) => {
  it.each(WINDOWS.map((w, i) => [...w, i] as const))("in a window of %d by %d", async (width, height, from) => {
    map = await openSimulatedMap({ room: RECORDED.room, graph });
    map.resizeWindow({ x: width - RECORDED.x, y: height - RECORDED.y });
    map.settle();
    const { nameGapPx: gap, namePadPx: pad } = readFlatGraphTokens().paint;
    const rest = map.dial();
    const titles = new Map(graph.nodes.map((n) => [n.id, n.label]));
    const faults = [
      ...cutOrCovered(rest, rest.texts, map.covers(), pad),
      ...bareBesideFreeGround(rest, titles, { gap, pad, width: productTextWidth }),
    ].map((fault) => `at rest: ${fault}`);

    const concepts = rest.clusters.flatMap((c) => [c.domainId, ...c.capabilityIds]);
    for (const id of concepts.filter((_, i) => i % EVERY === from % EVERY)) {
      map.press(id);
      for (let i = 0; i < SELECTION_FRAMES; i += 1) map.drawFrame();
      const dial = map.dial();
      const own = dial.texts.filter((t) => t.id === id);
      faults.push(...(own.length > 0 ? cutOrCovered(dial, own, map.covers(), pad) : ["its name is gone"]).map((fault) => `${id} selected: ${fault}`));
      map.deselect();
      map.settle();
    }
    expect(faults).toEqual(KNOWN[`${width} ${folder}`] ?? []);
  });
});
