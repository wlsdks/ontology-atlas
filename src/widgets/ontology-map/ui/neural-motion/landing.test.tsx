import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { neuralTurnProblems } from "../../../../../tests/e2e/gesture-kit/gesture-checks";
import { dragTrace, FLICK, type GestureEvent, type GestureTrace } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import { changeOver } from "../../../../../tests/e2e/gesture-kit/run-relations";
import { busyHubMapGraph } from "../../../../../tests/helpers/map-motion/frozen-graph";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";
import { ORBIT_YAW_PER_PX } from "../../model/dome-view/camera/orbit";

/**
 * A turn thrown towards a domain comes to rest with it in front, on the cloud Rust lays out. Which turns do, and
 * that the domain is in front then, is asked of the arithmetic in `dome-view.test.ts`; here of the map a hand turns.
 */

/** Throws both ways, from most of a turn to a flick of the wrist, none undoing the one before it. */
const THROWS_PX = [-150, 130, -110, 95, -80, 65, -50, 35, -20, 10];
/** Short of the domain by what a coast has left at the speed it stops at. */
const AT_REST_RAD = 0.0015;

let map: SimulatedMap;
const open = async (reducedMotion = false) => {
  map = await openSimulatedMap({ room: "1410x840", graph: busyHubMapGraph(), neural: true, reducedMotion });
};
const close = () => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
};
afterEach(close);
beforeEach(() => open());

const aim = () => (map.dome() as unknown as { yawSnap: number | null }).yawSnap;
const throwOf = (px: number): GestureTrace => dragTrace(map.onPage(map.gripGround("grab")), [{ x: px, y: 0 }], FLICK);
/** Plays `trace` and gives the domain's yaw it was aimed at on any frame. */
async function play(trace: GestureTrace) {
  let aimed: number | null = null;
  const turn = await map.stage().play(trace, () => { aimed ??= aim(); });
  return { turn, aimed: aimed as number | null, rest: turn.frames.at(-1)!.pose.yaw };
}

it("carries a throw on at the hand's speed and only slows it until the domain is in front", async () => {
  /** The ways a throw has come near a domain so far: left, right. */
  const landed = new Set<number>();
  for (const px of THROWS_PX) {
    if (landed.size === 2) break;
    const { turn, aimed, rest } = await play(throwOf(px));
    expect(neuralTurnProblems(turn), `thrown ${px} px`).toEqual([]);
    expect(aim(), "at rest it aims at nothing").toBeNull();
    if (aimed === null) continue;
    landed.add(Math.sign(px));
    expect(Math.abs(rest - aimed), `thrown ${px} px`).toBeLessThan(AT_REST_RAD);
  }
  expect(landed.size, "a throw each way came near a domain").toBe(2);
});

it("stops where a press catches it, and goes on to no domain after", async () => {
  const thrown = throwOf(THROWS_PX[0]!);
  const letGo = thrown.at(-1)!;
  const press: GestureEvent = { ...letGo, kind: "press", atMs: letGo.atMs + 160 };
  const { turn, aimed, rest } = await play([...thrown, press, { ...press, kind: "release", atMs: press.atMs + 160 }]);
  expect(aimed, "the throw was on its way to a domain").not.toBeNull();
  expect(Math.abs(rest - aimed!), "caught well before it").toBeGreaterThan(0.1);
  const caught = turn.frames.findIndex(({ input }, at) => input.held && !turn.frames[at - 1]?.input.held && at > thrown.length / 2);
  expect(turn.frames.slice(caught).map(({ pose }) => pose.yaw)).toEqual(turn.frames.slice(caught).map(() => rest));
});

it("leaves a throw where the hand let go under reduced motion", async () => {
  close();
  await open(true);
  for (const px of THROWS_PX.slice(0, 4)) {
    const { turn, aimed } = await play(throwOf(px));
    expect(aimed, `thrown ${px} px`).toBeNull();
    expect(changeOver(turn, "yaw"), `thrown ${px} px`).toBeCloseTo(px * ORBIT_YAW_PER_PX, 9);
  }
});
