import { afterEach, describe, expect, it, vi } from "vitest";

import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What the chosen concept needs and what needs it, by the lines the last frame drew, off which the free map shows and no name says. */
const unnamed = (chosen: string) => {
  const { strips, texts, freeRect } = map.dial();
  const ends = new Set(strips.filter((s) => /^(needs|neededBy):/.test(s.flowKey)).flatMap((s) => s.flowKey.slice(s.flowKey.indexOf(":") + 1).split(">")));
  ends.delete(chosen);
  const at = new Map(map.probe().nodes().map((n) => [n.id, n]));
  const named = new Set(texts.filter((t) => t.alpha > 0.5).map((t) => t.id));
  return [...ends].filter((id) => {
    const n = at.get(id);
    return n && !named.has(id) && n.x > freeRect.minX && n.x < freeRect.maxX && n.y > freeRect.minY && n.y < freeRect.maxY;
  }).map((id) => `${id}@${Math.round(at.get(id)!.x)},${Math.round(at.get(id)!.y)}`);
};

/** What today's map leaves unnamed, by window: a dot near the free map's top edge whose name finds no side. A fixed one leaves this list. */
const KNOWN: Record<string, readonly string[]> = {
  "1280x800": ["capability:document-absorption -> element:vault-kind-schema@757,89"],
};

describe.each(["1410x840", "1280x800", "1512x949", "1920x1080"] as const)("a choice on Flat in a %s window", (room) => {
  it("names every concept it needs and every concept that needs it, wherever the free map shows them", async () => {
    map = await openSimulatedMap({ room, reducedMotion: true });
    const missing: string[] = [];
    for (const { id } of map.probe().nodes().filter((n) => n.id.startsWith("capability:"))) {
      map.press(id);
      map.settle();
      missing.push(...unnamed(id).map((far) => `${id} -> ${far}`));
      map.deselect();
      map.settle();
    }
    expect(missing).toEqual(KNOWN[room] ?? []);
  });
});
