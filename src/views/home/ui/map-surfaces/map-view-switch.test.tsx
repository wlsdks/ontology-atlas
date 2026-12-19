import { act, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { FROZEN_GRAPH, synthesizedGraph } from "@/tests/helpers/map-motion/frozen-graph";
import { openSimulatedSwitch, type View } from "@/tests/helpers/map-motion/simulated-view-switch";
import { bareFrames, carriedSwitchFaults, fadeJumps, FAST_FADE_MS } from "@/tests/helpers/map-motion/view-switch-judge";

type Switch = Awaited<ReturnType<typeof openSimulatedSwitch>>;

/** Enough frames to see one the wait left blank or moved a concept in. */
const HELD_FRAMES = 12;
const STALL_MS = 150;
/** Past the deepest concept's staggered start, so every concept is on its way when it turns. */
const TURN_AFTER_MS = 350;
/** Fast enough that the spring's own pull in the first milliseconds back is a small share of the speed. */
const FAST_PX_PER_S = 100;

let page: Switch;
afterEach(() => {
  page.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = async (from: View, options: Partial<Parameters<typeof openSimulatedSwitch>[0]> = {}) => {
  page = await openSimulatedSwitch({ graph: FROZEN_GRAPH, from, ...options });
};
const lastRun = () => page.probe().records().at(-1)!;
const inPhase = (phase: string) => () => page.probe().live()?.phase === phase;
const travelledFor = (ms: number) => () => page.probe().live()?.phase === "travel" && page.probe().live()!.elapsedMs > ms;
const draw = async (count: number) => { for (let i = 0; i < count; i += 1) await page.drawFrame(); };

it.each([
  ["flat", "hex", false, "the frozen vault"],
  ["flat", "hex", true, "the frozen vault"],
  ["hex", "flat", false, "the frozen vault"],
  ["flat", "hex", false, "300 concepts"],
  ["hex", "flat", false, "300 concepts"],
] as const)("%s to %s (relief %s, %s) carries every concept to where the incoming view draws it, with no blank frame", async (from, to, relief, vault) => {
  await open(from, { relief, graph: vault === "300 concepts" ? synthesizedGraph(300) : FROZEN_GRAPH });
  const frames = page.pick(to);
  await page.drawUntil(inPhase("travel"), "a travel");
  const [starts, ends] = [page.probe().marks(0), page.probe().marks(page.probe().live()!.durationMs + 2000)];
  await page.settle();
  expect(carriedSwitchFaults(frames, lastRun(), starts, ends)).toEqual([]);
});

it("leads with the selected concept, which moves on the first travel frame", async () => {
  const selected = FROZEN_GRAPH.nodes.filter((n) => n.kind === "domain")[1]!.id;
  await open("flat", { selected });
  page.pick("hex");
  await page.drawUntil(travelledFor(0), "a travel");
  const at = (ms?: number) => page.probe().marks(ms).find((m) => m.id === selected)!;
  expect(page.probe().delays()[selected]).toBe(0);
  expect(Math.hypot(at().x - at(0).x, at().y - at(0).y)).toBeGreaterThan(0);
});

it("travels the whole planned time after a commit that stalled", async () => {
  await open("flat");
  page.pick("hex");
  // The stall the page cannot hide from: the travel is planned, and no frame has drawn it.
  await page.answers();
  page.stall(STALL_MS);
  const resumed = page.now();
  await page.settle();
  const run = lastRun();
  expect(run.mode).toBe("ghost");
  expect(run.travelEndMs! - resumed).toBeGreaterThanOrEqual(run.plannedMs);
});

it("gives an incoming view that stalls on mount the whole fade once it has drawn", async () => {
  await open("flat");
  const frames = page.pick("hex");
  await page.drawUntil(() => page.byTestId("hex-board-map") !== null, "a mounted Hex board");
  page.stall(STALL_MS);
  await page.settle();
  expect(lastRun().mode).toBe("ghost");
  expect(fadeJumps(frames)).toEqual([]);
  expect(bareFrames(frames)).toEqual([]);
});

it("crossfades every pick on the fast clock under reduced motion and moves nothing", async () => {
  await open("flat", { reducedMotion: true });
  for (const view of ["hex", "flat"] as const) {
    const frames = page.pick(view);
    await page.settle();
    const run = lastRun();
    expect(run.mode, `the pick of ${view}`).toBe("fade");
    expect(frames.filter((f) => f.phase === "travel" || f.marks.length > 0), `concepts moved on the way to ${view}`).toEqual([]);
    const faded = run.doneMs! - run.fadeStartMs!;
    expect(faded, `the fade into ${view}`).toBeGreaterThanOrEqual(FAST_FADE_MS);
    expect(faded, `the fade into ${view}`).toBeLessThan(FAST_FADE_MS + 17);
    expect(bareFrames(frames)).toEqual([]);
  }
});

it("cuts a change of view nobody picked here once its layout answers, and publishes no snapshot", async () => {
  await open("flat", { graph: synthesizedGraph(100) });
  const published = page.probe().publishes();
  page.holdLayouts();
  const frames = page.changeElsewhere("hex");
  await draw(HELD_FRAMES);
  expect(frames.filter((f) => f.under !== null), "Hex drew before its layout answered").toEqual([]);
  page.releaseLayouts();
  await page.settle();
  expect(bareFrames(frames)).toEqual([]);
  expect(frames.filter((f) => f.phase === "travel" || f.phase === "fade"), "a cut moved or faded").toEqual([]);
  expect(page.probe().publishes()).toBe(published);
  expect(lastRun().mode).toBe("cut");
});

it.each([
  ["pointerdown", (): void => void fireEvent.pointerDown(document.body)],
  ["resize", (): void => page.resize()],
  ["dpr", (): void => void vi.stubGlobal("devicePixelRatio", 3)],
  ["hidden", (): void => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
  }],
] as const)("%s mid-travel settles the concepts at once", async (cause, interrupt) => {
  await open("flat");
  const frames = page.pick("hex");
  await page.drawUntil(travelledFor(100), "the travel's first tenth");
  act(interrupt);
  await page.settle();
  const run = lastRun();
  expect(run.settledBy).toBe(cause);
  expect(run.travelEndMs! - run.travelStartMs).toBeLessThan(run.plannedMs / 2);
  expect(bareFrames(frames)).toEqual([]);
});

it("turns the concepts of a travel picked back from where they are, at the speed they have", async () => {
  await open("flat");
  page.pick("hex");
  await page.drawUntil(travelledFor(TURN_AFTER_MS), "the middle of the travel");
  const marks = (ms?: number) => new Map(page.probe().marks(ms).map((m) => [m.id, m]));
  const [from, to] = [marks(0), marks(page.probe().live()!.durationMs)];
  const left = marks();
  const speedThen = page.probe().velocity();
  const frames = page.pick("flat");
  await page.drawUntil(() => page.probe().live()?.lifted === true && travelledFor(0)(), "the travel back");
  // A speed is read over the time before it, so the travel back has one from its second millisecond.
  const [back, speedNow] = [marks(0), page.probe().velocity(2)];
  await page.settle();
  const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const far = [...back.keys()].filter((id) => from.has(id) && to.has(id) && left.has(id) && gap(from.get(id)!, to.get(id)!) > 50);
  expect(far.length).toBeGreaterThan(0);
  expect(far.filter((id) => gap(back.get(id)!, left.get(id)!) > 1), "concepts jumped at the turn").toEqual([]);
  const fast = far.filter((id) => speedThen[id] && Math.hypot(speedThen[id].vx, speedThen[id].vy) > FAST_PX_PER_S);
  expect(fast.length).toBeGreaterThan(0);
  const kinked = fast.filter((id) => Math.hypot(speedNow[id]!.vx - speedThen[id]!.vx, speedNow[id]!.vy - speedThen[id]!.vy) > 0.1 * Math.hypot(speedThen[id]!.vx, speedThen[id]!.vy));
  expect(kinked, "concepts lost their velocity at the turn").toEqual([]);
  expect(bareFrames(frames)).toEqual([]);
});

it("frees the overlay when the person leaves the map mid-travel, and draws the picked view on return", async () => {
  await open("flat");
  page.pick("hex");
  await page.drawUntil(travelledFor(100), "the travel's first tenth");
  page.showMap(false);
  await draw(3);
  expect(page.overlay()).toBeNull();
  expect(page.probe().live()).toBeNull();
  page.showMap(true);
  await page.settle();
  expect(page.viewUnder()!.view).toBe("hex");
});

it.each([["hex", "flat", 110], ["flat", "hex", 120]] as const)("a pick from %s into %s holds the outgoing picture until the one layout it asks for answers", async (from, to, concepts) => {
  await open(from, { graph: synthesizedGraph(concepts) });
  const asked = page.layoutsAsked();
  page.holdLayouts();
  const frames = page.pick(to);
  await draw(HELD_FRAMES);
  expect(frames.map((f) => f.phase)).toEqual(Array(HELD_FRAMES).fill("wait"));
  expect(frames.filter((f) => f.under !== null || f.overlay!.centres.length > 0), "a concept was placed before the layout answered").toEqual([]);
  page.releaseLayouts();
  await page.settle();
  expect(lastRun().mode).toBe("ghost");
  expect(bareFrames(frames)).toEqual([]);
  expect(page.layoutsAsked() - asked, "the incoming view shares the prediction's request").toBe(1);
});

it.each([["hex", "flat", 130], ["flat", "hex", 140]] as const)("a pick from %s into %s whose layout is cancelled fades once it is arranged again", async (from, to, concepts) => {
  await open(from, { graph: synthesizedGraph(concepts) });
  page.holdLayouts();
  const frames = page.pick(to);
  await draw(HELD_FRAMES);
  page.refuseLayouts(true);
  page.releaseLayouts();
  await page.drawUntil(() => page.byTestId("map-arrange-again") !== null, "the offer to arrange again");
  await draw(HELD_FRAMES);
  expect(page.overlay(), "the outgoing picture stays until there is another").not.toBeNull();
  page.refuseLayouts(false);
  fireEvent.click(page.byTestId("map-arrange-again")!);
  await page.settle();
  expect(lastRun().mode).toBe("fade");
  expect(frames.filter((f) => f.phase === "travel"), "concepts travelled without a layout").toEqual([]);
  expect(bareFrames(frames)).toEqual([]);
});

it("lands on a second folder's own places after the first was seen on Flat, though both hold the same concepts", async () => {
  const first = synthesizedGraph(150);
  await open("flat", { graph: first });
  page.pick("hex");
  await page.settle();
  // Another worktree of the same repository: the same concepts, and one more in one domain.
  const domain = first.nodes.find((n) => n.kind === "domain")!;
  const capability = { ...first.nodes.find((n) => n.kind === "capability")!, id: "capability:only-here", label: "Only here" };
  const contains = first.edges.find((e) => e.source === domain.id && e.kind === "contains")!;
  page.openFolder({ ...first, nodes: [...first.nodes, capability], edges: [...first.edges, { ...contains, target: capability.id }] });
  await page.settle();

  const asked = page.layoutsAsked();
  const frames = page.pick("flat");
  await page.drawUntil(inPhase("travel"), "a travel");
  const [starts, ends] = [page.probe().marks(0), page.probe().marks(page.probe().live()!.durationMs + 2000)];
  await page.settle();
  expect(carriedSwitchFaults(frames, lastRun(), starts, ends)).toEqual([]);
  expect(page.layoutsAsked() - asked, "the prediction and the map ask for one picture").toBe(1);
});
