import { afterEach, expect, it, vi } from "vitest";

import { busyHubMapGraph, FROZEN_GRAPH } from "../../../../../tests/helpers/map-motion/frozen-graph";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";
import type * as Names from "../../flat-graph/names";
import type { NameInput } from "../../flat-graph/names/placed-name";
import { zoomStep } from "../../flat-graph/names/zoom-step";

/** The zoom floor and every disc's size one admission of a selection's names was asked with, read as it was asked: the frame's sizes are its own frame's. */
interface Asked { by: "camera" | "frame"; focusId: string; step: number; floor: number; radii: Map<string, number> }
const asked = vi.hoisted(() => ({ ids: [] as string[], log: [] as unknown[] }));
vi.mock("../../flat-graph/names", async (original) => {
  const names = await original<typeof Names>();
  const note = (by: Asked["by"], input: NameInput) => {
    const step = zoomStep(input.scale, input.tokens.zoomStepsPerOctave);
    if (!input.selected || (asked.log as Asked[]).some((a) => a.by === by && a.focusId === input.focusId && a.step === step)) return;
    asked.log.push({ by, focusId: input.focusId!, step, floor: input.zoomFloorScale ?? 0, radii: new Map(asked.ids.map((id) => [id, input.discRadius(id)])) } satisfies Asked);
  };
  return {
    ...names,
    admitNamesAt: (input: NameInput) => (note("camera", input), names.admitNamesAt(input)),
    admittedNames: (input: NameInput) => (note("frame", input), names.admittedNames(input)),
  };
});

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * The camera frames a selection by the names it expects where it lands, and the frame places them
 * there. Asked with another size for one disc, or another lowest zoom, the two put a name on
 * different sides, and the frame's stood under a panel. The selection's own elements are left out: the
 * frame takes them as large as they open, the camera still as large as they rest.
 */
it.each([["the repository's own vault", FROZEN_GRAPH], ["busy hubs with long names", busyHubMapGraph()]] as const)("weighs a selection's names with the disc sizes and the zoom floor the frame draws by, on %s", async (_, graph) => {
  map = await openSimulatedMap({ room: "1280x800", graph });
  asked.ids = graph.nodes.map((n) => n.id);
  const own = (id: string) => new Set(map.probe().edges().filter((e) => e.kind === "contains" && e.sourceId === id).map((e) => e.targetId));
  const pressed = map.dial().discs.flatMap((d) => (d.id?.startsWith("capability:") ? [d.id] : [])).filter((_id, i) => i % 6 === 0);
  let compared = 0;
  for (const id of pressed) {
    asked.log = [];
    map.press(id);
    map.settle();
    const log = asked.log as Asked[];
    const opened = own(id);
    for (const camera of log.filter((a) => a.by === "camera")) {
      const frame = log.find((a) => a.by === "frame" && a.focusId === id && a.step === camera.step);
      if (!frame) continue;
      compared += 1;
      expect(camera.floor, id).toBeCloseTo(frame.floor, 9);
      expect(asked.ids.filter((of) => !opened.has(of) && Math.abs(camera.radii.get(of)! - frame.radii.get(of)!) > 1e-6), `${id}: discs the camera takes at another size`).toEqual([]);
    }
    map.deselect();
    map.settle();
  }
  expect(compared).toBeGreaterThanOrEqual(pressed.length);
});
