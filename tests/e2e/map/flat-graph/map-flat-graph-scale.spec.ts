import { expect, test, type Page } from "@playwright/test";

import "../../atlas-map-probe";
import { atlasSampleFiles, installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { canvasBox, openDogfoodFlat, pressAt, readDial, settleSelection } from "./domain-star";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForBoxStill, waitForMapSettled, waitForMapStill } from "../../settle";
import { flatPanProblems, fromCanvasMiddle, wheelZoomProblems } from "../../gesture-kit/gesture-checks";
import { takeMapStage } from "../../gesture-kit/gesture-stage";
import { dragTrace, MOUSE_60, PRESS_HOLD_RELEASE, wheelTrace } from "../../gesture-kit/gesture-trace";
import { readAtlasMapPose } from "../../gesture-kit/map-pose";
import { findGround } from "../../gesture-kit/press-points";
import { changeOver } from "../../gesture-kit/run-relations";
import type { DialProbe } from "../../../../src/widgets/ontology-map/dial/dial-shapes";

const IDLE_QUIET_MS = 3_000;
/** Frames stop one idle grace (1,200 ms, `IDLE_GRACE_MS`) after the last motion; the budget allows 300 ms past it. */
const REST_BUDGET_MS = 1_500;
const CANVAS = '[data-testid="ontology-map-canvas"]';
/** Canvas calls a frame may spend beyond its drawn marks: background, lights per domain, grouped paths. */
const CALL_BASE = 80;
const CALLS_PER_DOMAIN = 16;
/** A drawn disc costs its glow sprite plus its share of grouped paths; a name its halo and fill. */
const CALLS_PER_MARK = 2;

type CallWindow = Window & { __calls?: { calls: number; frames: number[]; asked: number } };

async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as CallWindow;
    const state = { calls: 0, frames: [] as number[], asked: 0 };
    w.__calls = state;
    const proto = CanvasRenderingContext2D.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const name of ["stroke", "fill", "drawImage", "fillText", "strokeText", "fillRect", "strokeRect"]) {
      const original = proto[name]!;
      proto[name] = function (this: unknown, ...args: unknown[]) {
        state.calls += 1;
        return original.apply(this, args);
      };
    }
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => raf((t) => {
      const before = state.calls;
      state.asked += 1;
      callback(t);
      if (state.calls > before) state.frames.push(state.calls - before);
    });
  });
}

async function open(page: Page, query: string, sample?: Record<string, string>): Promise<DialProbe> {
  await installDesktopRailRuntime(page, sample, undefined, sample ? { replaceFixture: true } : {});
  await openMapOnApp(page, `/en/topology/?${query}guides=off&e2e=1`, { waitUntil: "domcontentloaded" });
  await waitForMapSettled(page, { timeout: 120_000 });
  await page.waitForFunction(() => window.__atlasMap?.dial?.()?.owns === true, undefined, { timeout: 120_000 });
  await waitForMapStill(page);
  return page.evaluate(() => window.__atlasMap!.dial!() as DialProbe);
}

function namesOutside(dial: DialProbe): string[] {
  const r = dial.freeRect;
  return dial.texts
    .filter((t) => t.box.minX < r.minX - 0.5 || t.box.maxX > r.maxX + 0.5 || t.box.minY < r.minY - 0.5 || t.box.maxY > r.maxY + 0.5)
    .map((t) => `${t.role}:${t.id} ${Math.round(t.box.minX)}..${Math.round(t.box.maxX)} in ${Math.round(r.minX)}..${Math.round(r.maxX)}`);
}

function discsOnTitles(dial: DialProbe): string[] {
  const titles = dial.texts.filter((t) => t.id !== null && (t.role === "domain" || t.role === "units"));
  const hits: string[] = [];
  for (const t of titles) {
    for (const d of dial.discs) {
      if (d.id === t.id) continue;
      const nx = Math.min(t.box.maxX, Math.max(t.box.minX, d.x));
      const ny = Math.min(t.box.maxY, Math.max(t.box.minY, d.y));
      if (Math.hypot(d.x - nx, d.y - ny) < d.r) hits.push(`${d.id} on ${t.role}:${t.id}`);
    }
  }
  return hits;
}

test("at 2,000 concepts a pan paints per drawn mark, never per concept, and a resting map draws nothing", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.clock.install();
  await instrument(page);
  const dial = await open(page, "synth=2000&synthDeps=1&");
  const stage = await takeMapStage(page, readAtlasMapPose);
  const takeFrames = () => page.evaluate(() => (window as CallWindow).__calls!.frames.splice(0));
  const ground = await findGround(stage, CANVAS);
  await stage.hover(ground.x, ground.y);
  await takeFrames();
  const pan = await stage.play(dragTrace(ground, [{ x: 160, y: -80 }], PRESS_HOLD_RELEASE));
  const frames = await takeFrames();
  const panned = await readDial(page);
  expect(flatPanProblems(pan)).toEqual([]);
  expect(frames.length, "the pan drew every frame the hand moved in").toBeGreaterThanOrEqual(12);
  const most = Math.max(...frames);
  const bound = CALL_BASE + CALLS_PER_DOMAIN * dial.clusters.length + CALLS_PER_MARK * (Math.max(dial.discs.length, panned.discs.length) + Math.max(dial.texts.length, panned.texts.length));
  console.log(`[flat-graph-scale] calls/frame at most ${most}, bound ${bound}, frames ${frames.length}, discs ${dial.discs.length}, texts ${dial.texts.length}`);
  expect(most, "canvas calls of the busiest panned frame").toBeLessThanOrEqual(bound);
  await page.clock.runFor(REST_BUDGET_MS);
  const asked = () => page.evaluate(() => (window as CallWindow).__calls!.asked);
  const resting = await asked();
  await page.clock.runFor(IDLE_QUIET_MS);
  expect(await asked(), "a resting map asks for no frame").toBe(resting);
});

/** Pairs of capability discs drawn into each other, by more than antialiasing. O(n²) over the drawn discs. */
function overlappingCapabilityDiscs(dial: DialProbe, capabilityIds: ReadonlySet<string>): string[] {
  const discs = dial.discs.filter((d) => capabilityIds.has(d.id));
  const hits: string[] = [];
  for (let i = 0; i < discs.length; i += 1) {
    for (let j = i + 1; j < discs.length; j += 1) {
      const a = discs[i]!;
      const b = discs[j]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 0.5) hits.push(`${a.id} × ${b.id}`);
    }
  }
  return hits;
}

test("at 5,000 concepts on a laptop a crowded domain's capability discs shrink until none overlaps another", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const dial = await open(page, "synth=5000&synthDeps=1&");
  const capabilityIds = new Set(await page.evaluate(() => window.__atlasMap!.nodes().filter((n) => n.kind === "capability").map((n) => n.id)));
  const drawn = dial.discs.filter((d) => capabilityIds.has(d.id));
  const smallestFullPx = Number(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--map-graph-cap-disc-min-px")));
  expect(drawn.length).toBeGreaterThan(100);
  expect(drawn.filter((d) => d.r < smallestFullPx).length, "the overview is crowded enough to shrink discs").toBeGreaterThan(0);
  expect(overlappingCapabilityDiscs(dial, capabilityIds)).toEqual([]);
});

test("at 2,000 concepts no name is drawn over another, and every name stays inside the free map clear of the domain titles", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1512, height: 949 });
  const dial = await open(page, "synth=2000&synthDeps=1&");
  const texts = dial.texts;
  const drawnOver: string[] = [];
  for (let i = 0; i < texts.length; i += 1) {
    for (let j = i + 1; j < texts.length; j += 1) {
      const a = texts[i]!;
      const b = texts[j]!;
      if (a.id === b.id) continue;
      if (a.box.minX < b.box.maxX && b.box.minX < a.box.maxX && a.box.minY < b.box.maxY && b.box.minY < a.box.maxY) drawnOver.push(`${a.text} × ${b.text}`);
    }
  }
  expect(texts.filter((t) => t.role === "capability").length, "the overview names capabilities to judge").toBeGreaterThan(8);
  expect(drawnOver).toEqual([]);
  expect(namesOutside(dial)).toEqual([]);
  expect(discsOnTitles(dial)).toEqual([]);
});

for (const source of ["dogfood", "storefront"] as const) {
  test(`at a laptop width every ${source} name stays inside the free map and no disc sits on a domain title`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1512, height: 900 });
    const dial = await open(page, "", source === "dogfood" ? atlasSampleFiles() : storefrontSampleFiles());
    expect(dial.texts.length).toBeGreaterThan(0);
    expect(namesOutside(dial)).toEqual([]);
    expect(discsOnTitles(dial)).toEqual([]);
  });
}

type Named = Map<string, DialProbe["texts"][number]["box"]>;

/** Each capability the frame names, by id, with its name's box. */
function capabilityNames(dial: DialProbe): Named {
  const out: Named = new Map();
  for (const t of dial.texts) if (t.role === "capability" && t.id !== null) out.set(t.id, t.box);
  return out;
}

const overlaps = (a: { minX: number; maxX: number; minY: number; maxY: number }, b: { minX: number; maxX: number; minY: number; maxY: number }) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

test("a name stays drawn while its capability stays in the free map: zooming in beside INDEX moves it off the panel, and the empty slot below INDEX hides none", async ({ page }) => {
  test.setTimeout(240_000);
  await page.clock.install();
  // At rest, a pan carries a named capability below INDEX: no panel stands there.
  await openDogfoodFlat(page, { width: 1512, height: 900 }, false);
  const canvas = await canvasBox(page);
  const panel = (await page.getByTestId("topology-index-panel").boundingBox())!;
  const index = { minX: panel.x - canvas.x, maxX: panel.x + panel.width - canvas.x, minY: panel.y - canvas.y, maxY: panel.y + panel.height - canvas.y };
  expect(index.maxY, "INDEX ends above the canvas's foot, leaving its slot empty below").toBeLessThan(canvas.height - 160);
  const discOf = (dial: DialProbe, id: string) => dial.discs.find((d) => d.id === id)!;
  const overview = await readDial(page);
  const free = overview.freeRect;
  const target = { x: index.maxX - 24, y: index.maxY + 72 };
  const [id, box] = [...capabilityNames(overview)].sort(([, a], [, b]) => a.minX - b.minX)[0]!;
  const disc = discOf(overview, id);
  const shift = { x: target.x - box.maxX, y: target.y - box.minY };
  let grip: { x: number; y: number } | null = null;
  for (let i = 1; i < 8 && grip === null; i += 1) {
    const at = { x: free.minX + ((free.maxX - free.minX) * i) / 8, y: free.maxY - 24 };
    if ((await page.evaluate(([x, y]) => window.__atlasMap!.nodeAt?.(x!, y!) ?? null, [at.x, at.y])) === null) grip = at;
  }
  if (grip === null) throw new Error("no empty map along the free map's foot to grip a pan on");
  const stage = await takeMapStage(page, readAtlasMapPose);
  const pan = await stage.play(dragTrace({ x: canvas.x + grip.x, y: canvas.y + grip.y }, [shift], PRESS_HOLD_RELEASE));
  expect(flatPanProblems(pan)).toEqual([]);
  const panned = await readDial(page);
  const moved = discOf(panned, id);
  const carried = { minX: box.minX + moved.x - disc.x, maxX: box.maxX + moved.x - disc.x, minY: box.minY + moved.y - disc.y, maxY: box.maxY + moved.y - disc.y };
  expect(carried.minX, `${id}'s name lands on the canvas`).toBeGreaterThan(0);
  expect(overlaps(carried, index), `${id}'s name lands clear of INDEX`).toBe(false);
  expect(carried.maxX, `${id}'s name lands left of the free map, below INDEX`).toBeLessThan(panned.freeRect.minX);
  expect(capabilityNames(panned).has(id), `${id} keeps its name below INDEX`).toBe(true);
  await page.clock.resume();

  // The owner's walk: the dock closed by Escape, a domain and then its first member pressed, then the wheel.
  await openDogfoodFlat(page, { width: 1512, height: 900 }, true);
  await page.keyboard.press("Escape");
  // The canvas grows back, and the camera with it.
  await waitForBoxStill(page.getByTestId("ontology-map-canvas"));
  await waitForMapStill(page);
  const opened = await readDial(page);
  const { domainId, capabilityIds } = opened.clusters[0]!;
  await pressAt(page, domainId, discOf(opened, domainId));
  await pressAt(page, capabilityIds[0]!, discOf(await readDial(page), capabilityIds[0]!));
  await settleSelection(page);

  const inFree = (dial: DialProbe, of: string) => {
    const d = dial.discs.find((mark) => mark.id === of);
    const r = dial.freeRect;
    return d !== undefined && d.x - d.r >= r.minX && d.x + d.r <= r.maxX && d.y - d.r >= r.minY && d.y + d.r <= r.maxY;
  };
  await waitForBoxStill(page.getByTestId("ontology-map-canvas"));
  await waitForMapStill(page);
  const wide = await canvasBox(page);
  // On the chosen capability: the camera keeps a selection in view, so a zoom about any other place may be pulled back.
  const chosen = discOf(await readDial(page), capabilityIds[0]!);
  const pointer = { x: wide.x + chosen.x, y: wide.y + chosen.y };
  const anchor = await fromCanvasMiddle(page, CANVAS, pointer);
  const wideStage = await takeMapStage(page, readAtlasMapPose);
  let before = capabilityNames(await readDial(page));
  let discsBefore = (await readDial(page)).discs;
  const dropped = new Set<string>();
  // A neighbour's name carried past the free map's edge has no place left; the chosen one's moves to another side.
  const isPlaceFree = (dial: DialProbe, of: string) => {
    if (of === capabilityIds[0]) return true;
    const was = discsBefore.find((mark) => mark.id === of)!;
    const is = discOf(dial, of);
    const box = before.get(of)!;
    const r = dial.freeRect;
    return box.minX + is.x - was.x >= r.minX && box.maxX + is.x - was.x <= r.maxX && box.minY + is.y - was.y >= r.minY && box.maxY + is.y - was.y <= r.maxY;
  };
  const keepsNames = async () => {
    const now = await readDial(page);
    const named = capabilityNames(now);
    for (const shown of before.keys()) if (!named.has(shown) && inFree(now, shown) && isPlaceFree(now, shown)) dropped.add(`${shown} at zoom ${now.zoomRatio.toFixed(2)}`);
    before = named;
    discsBefore = now.discs;
  };
  expect(before.has(capabilityIds[0]!), "the chosen capability is named before the wheel turns").toBe(true);
  let zoomed = 0;
  for (let step = 0; step < 3; step += 1) {
    const zoom = await wideStage.play(wheelTrace(pointer, [-80, -80, -80], MOUSE_60.reportEveryMs), keepsNames);
    expect(wheelZoomProblems(zoom, anchor), `wheel notch ${step + 1}`).toEqual([]);
    zoomed += changeOver(zoom, "scale");
  }
  expect(zoomed, "the notches zoomed in").toBeGreaterThan(0.1);
  expect([...dropped], "a name shown on one frame stays on the next while its capability stays in the free map").toEqual([]);
});
