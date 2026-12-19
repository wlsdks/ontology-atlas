import { afterEach, describe, expect, it, vi } from "vitest";

import { describeMotion, motionOf, restingNameFaults, starMotionFaults } from "../../../../../tests/helpers/map-motion/star-motion-judge";
import { openSimulatedMap, type Room, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";
import { productCssValue } from "../../../../../tests/helpers/map-motion/product-css";

/** A retarget lands this many 60 Hz frames, 150 ms, into an opening. */
const RETARGET_AFTER_FRAMES = 9;

/** The widest free map and the narrowest: the dock and the window only shrink the free map the star opens across. */
const ROOMS: readonly { at: string; room: Room; dock: boolean }[] = [
  { at: "1410x840 with the dock closed", room: "1410x840", dock: false },
  { at: "1280x800 with the dock open", room: "1280x800", dock: true },
];
/** The resting overview names 20 of the frozen vault's capabilities; a change of name sizes or spacing may move it by two. */
const OVERVIEW_CAPABILITY_NAMES = { fewest: 18, most: 22 };
const DOMAINS = ["domain:human-workbench", "domain:meaning-layer"];
/** The frozen vault's largest star is human-workbench; the other star is the one its retarget goes to. */
const RETARGET: Record<string, string> = { "domain:human-workbench": "domain:meaning-layer", "domain:meaning-layer": "domain:human-workbench" };

/**
 * Faults the map has today, each named by the press that shows it and the pair that crosses. One
 * painted frame, 49 ms after the press, draws an arriving element's name over a capability's census
 * row. A fix turns its test red: take the line out with it.
 */
const KNOWN_FAULTS: Record<string, readonly string[]> = {
  "1410x840 domain:meaning-layer member press": ["1 frames draw a name whose ink rises or holds over another name or a disc not its own: element element:meaning-gap-findings 0 on status capability:vault-validation 2 at 49 ms"],
};

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A display that alternates 120 Hz frames with a 60 Hz one, and drops to 30 Hz on every seventh. */
const unevenFrameMs = (frame: number) => (frame % 7 === 6 ? 1000 / 30 : frame % 3 === 2 ? 1000 / 60 : 1000 / 120);

/** The rules the motion `act` starts breaks, each with the whole reading, judged over the stars of `domainIds`. */
function faultsOf(what: string, domainIds: readonly string[], act: (draw: (frames: number) => void) => void, { kind = "handover", fromOverview = false, msOf }: { kind?: "opening" | "retarget" | "handover"; fromOverview?: boolean; msOf?: (frame: number) => number } = {}): string[] {
  const stars = domainIds.map((id) => map.starOf(id));
  const m = motionOf(map.recordStar(new Set(stars.flatMap((star) => [...star])), act, msOf), stars, fromOverview);
  return starMotionFaults(m, kind).map((fault) => `${fault}\n${describeMotion(what, m)}`);
}

const memberIds = (domainId: string) => map.dial().clusters.find((c) => c.domainId === domainId)!.capabilityIds;
const smallestMember = (domainId: string) => map.dial().discs.filter((d) => memberIds(domainId).includes(d.id!)).sort((a, b) => a.r - b.r)[0]!.id!;

describe.each(ROOMS)("at $at", ({ room, dock }) => {
  it.each(DOMAINS)("opens the star of %s and hands it to a member with no mark, name or zoom jumping or overlapping", async (domainId) => {
    map = await openSimulatedMap({ room, dock });
    expect(faultsOf("domain press", [domainId], () => map.press(domainId), { kind: "opening", fromOverview: true })).toEqual([]);
    const faults = faultsOf("member press", [domainId], () => map.press(smallestMember(domainId)));
    expect(faults).toEqual((KNOWN_FAULTS[`${room} ${domainId} member press`] ?? []).map((fault) => expect.stringContaining(fault)));
  });

  it.each(DOMAINS)("hands the opening star of %s to another domain with no mark, name or zoom jumping or overlapping", async (domainId) => {
    map = await openSimulatedMap({ room, dock });
    expect(faultsOf("retarget", [domainId, RETARGET[domainId]!], (draw) => {
      map.press(domainId);
      draw(RETARGET_AFTER_FRAMES);
      map.press(map.inView([RETARGET[domainId]!, smallestMember(domainId)])!);
    }, { kind: "retarget", fromOverview: true })).toEqual([]);
  });
});

it.each(DOMAINS)("closes the star of %s with no mark, name or zoom jumping or overlapping", async (domainId) => {
  map = await openSimulatedMap({ room: "1410x840" });
  map.press(domainId);
  map.settle();
  expect(faultsOf("deselect", [domainId], () => map.deselect())).toEqual([]);
});

it("opens and closes a star smoothly on a display whose frames last 8, 17 and 33 ms", async () => {
  map = await openSimulatedMap({ room: "1410x840" });
  expect(faultsOf("uneven domain press", [DOMAINS[0]!], () => map.press(DOMAINS[0]!), { kind: "opening", fromOverview: true, msOf: unevenFrameMs })).toEqual([]);
  expect(faultsOf("uneven deselect", [DOMAINS[0]!], () => map.deselect(), { msOf: unevenFrameMs })).toEqual([]);
});

it("names every domain and its census in the resting overview, and most capabilities", async () => {
  map = await openSimulatedMap({ room: "1410x840" });
  const drawn = map.dial().texts.map((t) => `${t.role} ${t.id}`);
  const domains = map.dial().clusters.map((c) => c.domainId);
  expect(drawn.filter((n) => !n.startsWith("capability ")).sort()).toEqual(["project project:ontology-atlas", ...domains.flatMap((id) => [`domain ${id}`, `units ${id}`])].sort());
  const capabilities = drawn.filter((n) => n.startsWith("capability "));
  expect(capabilities.length, capabilities.join(", ")).toBeGreaterThanOrEqual(OVERVIEW_CAPABILITY_NAMES.fewest);
  expect(capabilities.length, capabilities.join(", ")).toBeLessThanOrEqual(OVERVIEW_CAPABILITY_NAMES.most);
});

it("names at least four in five members of every opened star, inside the free map's margin", async () => {
  map = await openSimulatedMap({ room: "1410x840" });
  const margin = Number(productCssValue("--map-graph-frame-margin-px"));
  for (const domainId of map.dial().clusters.map((c) => c.domainId)) {
    map.press(domainId);
    map.settle();
    expect(restingNameFaults(map.dial(), memberIds(domainId), margin), domainId).toEqual([]);
    map.deselect();
    map.settle();
  }
});
