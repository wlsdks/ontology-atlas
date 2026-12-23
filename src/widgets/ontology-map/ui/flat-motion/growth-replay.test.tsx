import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { askedZoom, wheelZoomProblems } from "../../../../../tests/e2e/gesture-kit/gesture-checks";
import { TRACKPAD_120, wheelTrace } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import { changeOver } from "../../../../../tests/e2e/gesture-kit/run-relations";
import { dropGrowthReplayRequest, growthReplayWaits, requestGrowthReplay } from "@/shared/lib/map-canvas/growth-replay-request";

import { nextSimulatedFolder, openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

/** A hang detector: the longest replay lasts 16 seconds. */
const LONGEST_REPLAY_FRAMES = 1_200;
/** Past the 600 ms in which a stopped replay rises back. */
const RISE_FRAMES = 60;

let map: SimulatedMap;
beforeEach(async () => {
  map = await openSimulatedMap({ room: "1410x840" });
});
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const draw = (frames: number) => {
  for (let i = 0; i < frames; i += 1) map.drawFrame();
};
const named = (...roles: string[]) => map.dial().texts.filter((t) => roles.includes(t.role)).map((t) => t.id!).sort();
/** What kept the last frame awake, or nothing when no frame since `since` was. */
const awakeSince = (since: number) => {
  const last = map.probe().idleDebug().lastActive;
  return last && last.t > since ? last.causes : [];
};
/** Draws until the replay's fit and rise are over, then proves the map asks for no further replay frame and names every domain. */
function expectReplayOver(domains: readonly string[]) {
  expect(map.replaying()).toBe(false);
  draw(RISE_FRAMES);
  const since = map.now();
  draw(2);
  expect(awakeSince(since)).not.toContain("growthReplaying");
  expect(named("domain")).toEqual(domains);
}

describe("the growth replay on the Flat map", () => {
  it("clears every name and brings each domain back, one after another, before its capabilities", () => {
    const { clusters } = map.dial();
    const domains = named("domain");
    expect(domains).toEqual(clusters.map((c) => c.domainId).sort());

    map.pressReplay();
    expect(map.replaying()).toBe(true);
    const frames: Set<string>[] = [];
    while (map.replaying() && frames.length < LONGEST_REPLAY_FRAMES) {
      map.drawFrame();
      frames.push(new Set(named("domain", "capability")));
    }
    const cleared = frames.findIndex((names) => names.size === 0);
    expect(cleared, "a frame names no domain and no capability").toBeGreaterThan(0);
    const firstNamed = (id: string) => frames.findIndex((names, i) => i > cleared && names.has(id));
    const born = domains.map(firstNamed);
    expect(Math.min(...born), "every domain is named again").toBeGreaterThan(cleared);
    expect(new Set(born).size, "no two domains come back in one frame").toBe(domains.length);
    const early = clusters.flatMap((c) => c.capabilityIds.filter((id) => firstNamed(id) >= 0 && firstNamed(id) < firstNamed(c.domainId)));
    expect(early, "capabilities named before their domain").toEqual([]);
    expectReplayOver(domains);
  });

  it("plays a request that was made before the map stood, once it draws", async () => {
    map.close();
    requestGrowthReplay(nextSimulatedFolder());
    map = await openSimulatedMap({ room: "1410x840" });
    expect(map.replayStarts()).toBe(1);
    expect(growthReplayWaits(map.folder), "taken once, so no later map plays it again").toBe(false);
  });

  it("leaves another folder's request alone", () => {
    requestGrowthReplay("another-folder");
    draw(3);
    expect(map.replaying()).toBe(false);
    dropGrowthReplayRequest();
  });

  it("plays once for a request made away from the map's own controls, and an asked-for one goes on", () => {
    const domains = named("domain");
    requestGrowthReplay(map.folder);
    draw(2);
    expect(map.replaying()).toBe(true);
    draw(60);
    requestGrowthReplay(map.folder);
    draw(2);
    expect(map.replaying(), "a second request never stops the first").toBe(true);
    map.key("Escape");
    expectReplayOver(domains);
  });

  it.each([
    ["a second press of its row", () => map.pressReplay()],
    ["Escape", () => map.key("Escape")],
    ["a press on the canvas", () => map.pressAt({ x: 2, y: 838 })],
  ])("ends on %s and brings every domain's name back", (_, stop) => {
    const domains = named("domain");
    map.pressReplay();
    draw(60);
    expect(map.replaying()).toBe(true);
    expect(named("domain"), "the replay cleared the names").not.toEqual(domains);
    stop();
    expectReplayOver(domains);
  });

  it("goes on under the pointer and the wheel, and the wheel zooms under it as it does at rest", async () => {
    const stage = map.stage();
    map.pressReplay();
    draw(60);
    const at = { x: map.middle.x + 40, y: map.middle.y + 30 };
    const ticks = [-40, -40, -40];
    const without: number[] = [];
    let since = map.now();
    let frame = 0;
    map.hover({ x: 300, y: 300 });
    const zoom = await stage.play(wheelTrace(at, ticks, TRACKPAD_120.reportEveryMs), () => {
      frame += 1;
      if (!awakeSince(since).includes("growthReplaying")) without.push(frame);
      since = map.now();
    });
    expect(without, "frames on which the pointer or the wheel had ended the replay").toEqual([]);
    expect(map.replaying()).toBe(true);
    expect(wheelZoomProblems(zoom, { x: 40, y: 30 })).toEqual([]);
    expect(changeOver(zoom, "scale")).toBeCloseTo(askedZoom(ticks), 3);
  });
});
