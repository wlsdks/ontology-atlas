import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { installFrameWork, p95, startFrameWork, stopFrameWork } from "../frame-work";
import { askedZoom, fromHexCorner, hexPanProblems, wheelZoomProblems } from "../../gesture-kit/gesture-checks";
import type { GestureRecording } from "../../gesture-kit/gesture-stage";
import { dragTrace, MOUSE_60, wheelTrace } from "../../gesture-kit/gesture-trace";
import { takeLiveStage } from "../../gesture-kit/live-stage";
import { readHexCameraPose } from "../../gesture-kit/map-pose";
import { changeOver, returnsToStart } from "../../gesture-kit/run-relations";
import { plateOverlaps } from "../../../helpers/map-motion/hex-board-judge";

/**
 * The Hex board's work on a real canvas at 10,000 concepts. What each frame of a pan, a hover and a
 * wheel zoom draws is judged in both poses and every band by
 * `src/widgets/ontology-map/ui/hex-motion/ten-thousand.test.tsx`; by default one journey stays here.
 * The milliseconds a frame costs exist only in a browser: `MAP_PERF_BARS=1` runs every pose and band
 * against its bar.
 */

const HEX_CANVAS = '[data-testid="hex-board-map"] canvas';
const MIN_WORK_FRAMES = 30;

/** 160 reports, one a frame: about the three seconds of drawing the work figures are read from. */
const PAN_PATH = [{ x: 160, y: 0 }, { x: 0, y: 120 }, { x: -160, y: 0 }, { x: 0, y: -120 }, { x: 0, y: 0 }];
const PAN_STEPS_PER_LEG = 32;

const ZOOM_TICK = -20;
const WHEEL_BURST = Array<number>(10).fill(50);
const bars = process.env.MAP_PERF_BARS === "1";
const SCENARIOS = [
  { name: "rest", band: "regions", R: 0, bar: 4.0 },
  { name: "floors", band: "regions", R: 15, bar: 8.3 },
  { name: "tiles", band: "tiles", R: 36, bar: 8.3 },
  { name: "names", band: "names", R: 56, bar: 8.3 },
] as const;
const PAN_SCENARIOS = SCENARIOS.filter((s) => bars || s.name === "rest" || s.name === "names");
const HOVER_POSES = [{ relief: false, R: 0 }, { relief: true, R: 0 }, { relief: true, R: 15 }];

test.use({
  viewport: { width: 1512, height: 982 },
  deviceScaleFactor: 2,
  channel: "chromium",
  launchOptions: {
    args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"],
  },
});

type LiveStage = Awaited<ReturnType<typeof takeLiveStage>>;
type Probe = Window & { __gradients?: Map<number, number>; __frameT?: number; __lastFrame?: string };

interface Frame {
  band: string;
  R: number;
  tiles: number;
  drawnTiles: number;
  slabs: boolean;
  arrived: boolean;
  offset: [number, number];
}

const readFrame = (page: Page) =>
  page.evaluate(() => JSON.parse(document.querySelector<HTMLCanvasElement>('[data-testid="hex-board-map"] canvas')!.dataset.frame ?? "{}") as Frame);

async function still(page: Page) {
  await page.evaluate(() => {
    (window as Probe).__lastFrame = undefined;
  });
  await page.waitForFunction(
    () => {
      const w = window as Probe;
      const frame = document.querySelector<HTMLCanvasElement>('[data-testid="hex-board-map"] canvas')?.dataset.frame;
      const same = !!frame && frame === w.__lastFrame;
      w.__lastFrame = frame;
      return same && (JSON.parse(frame) as Frame).arrived === true;
    },
    undefined,
    { polling: 200, timeout: 30_000 },
  );
}

function max(values: readonly number[], what: string): number {
  expect(values.length, `${what}: samples`).toBeGreaterThan(0);
  return Math.max(...values);
}

async function centre(page: Page) {
  const box = (await page.getByTestId("hex-board-map").locator("canvas").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Wheel ticks over the middle of the board until its cells are `R` px, each frame of the zoom checked. */
async function zoomTo(stage: LiveStage, R: number) {
  const away = Math.log(R / (await readFrame(stage.page)).R);
  const ticks = Array<number>(Math.max(0, Math.ceil(away / askedZoom([ZOOM_TICK])))).fill(ZOOM_TICK);
  if (ticks.length > 0) await wheelOverMiddle(stage, ticks);
  await still(stage.page);
}

async function wheelOverMiddle(stage: LiveStage, ticks: readonly number[]): Promise<GestureRecording> {
  const middle = await centre(stage.page);
  const zoom = await stage.play(wheelTrace(middle, ticks));
  expect(wheelZoomProblems(zoom, await fromHexCorner(stage.page, HEX_CANVAS, middle)), `${ticks.length} ticks of ${ticks[0]} px`).toEqual([]);
  expect(changeOver(zoom, "scale"), `the zoom ${ticks.length} ticks of ${ticks[0]} px add up to`).toBeCloseTo(askedZoom(ticks), 3);
  return zoom;
}

const drawnPlates = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-hex-id][data-plate-box]")].map((el) => ({ id: el.dataset.hexId!, box: el.dataset.plateBox! })));

/** One drag around the middle of the board and back to it, each frame checked and its work counted. */
async function pan(stage: LiveStage) {
  const { page } = stage;
  const painted: Frame[] = [];
  let last = "";
  const trace = dragTrace(await centre(page), PAN_PATH, MOUSE_60, PAN_STEPS_PER_LEG);
  await startFrameWork(page);
  await page.evaluate(() => (window as Probe).__gradients!.clear());
  const recording = await stage.play(trace, async () => {
    const frame = (await page.locator(HEX_CANVAS).getAttribute("data-frame"))!;
    if (frame !== last) painted.push(JSON.parse(frame) as Frame);
    last = frame;
  });
  const work = await stopFrameWork(page);
  const gradients = await page.evaluate(() => [...(window as Probe).__gradients!.values()]);
  await still(page);
  return { work, gradients, painted, problems: [...hexPanProblems(recording), ...returnsToStart([recording], ["x", "y"])] };
}

for (const relief of bars ? [false, true] : [true]) {
test(`the hex board at 10,000 concepts${relief ? " in relief" : ""}: one gradient per frame, culled tiles, frame work per band`, async ({ page }) => {
  test.setTimeout(300_000);
  await installFrameWork(page);
  await installDesktopRailRuntime(page);
  await page.addInitScript((tilted: boolean) => window.localStorage.setItem("atlas.appearance.hex-relief", tilted ? "on" : "off"), relief);
  await page.addInitScript(() => {
    const w = window as Probe;
    w.__gradients = new Map();
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      raf((t) => {
        w.__frameT = t;
        try {
          callback(t);
        } finally {
          w.__frameT = undefined;
        }
      });
    const proto = CanvasRenderingContext2D.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const name of ["createLinearGradient", "createRadialGradient"]) {
      const original = proto[name]!;
      proto[name] = function (this: unknown, ...args: unknown[]) {
        if (w.__frameT !== undefined) w.__gradients!.set(w.__frameT, (w.__gradients!.get(w.__frameT) ?? 0) + 1);
        return original.apply(this, args);
      };
    }
  });
  await openMapOnApp(page, "/en/topology/?synth=10000&synthDeps=1&synthEvidence=12&view=hex&guides=off&e2e=1");
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true", { timeout: 90_000 });
  await still(page);
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-relief-pitch", relief ? "0.750" : "0.000");

  const stage = await takeLiveStage(page, readHexCameraPose);
  const results: Record<string, { p95: number; runs: number[]; frames: number; offsets: number; maxGradients: number; maxDrawnShare: number }> = {};
  for (const s of PAN_SCENARIOS) {
    if (s.R) await zoomTo(stage, s.R);
    const at = await readFrame(page);
    expect(at.band, `${s.name}: band`).toBe(s.band);
    if (s.band === "regions") {
      expect(at.slabs, `${s.name}: slabs`).toBe(s.name === "rest");
      expect(plateOverlaps(await drawnPlates(page)), `${s.name}: name plates overlap`).toEqual([]);
    }
    const { work, gradients, painted, problems } = await pan(stage);
    expect(problems, `${s.name}: the pan on every frame`).toEqual([]);
    const inBand = painted.filter((f) => f.band === s.band);
    const p95s = [p95(work)];
    while (bars && p95s.length < 3) p95s.push(p95((await pan(stage)).work));
    results[s.name] = {
      p95: +[...p95s].sort((a, b) => a - b)[p95s.length >> 1]!.toFixed(2),
      runs: p95s.map((v) => +v.toFixed(2)),
      frames: work.length,
      offsets: new Set(inBand.map((f) => f.offset.join(","))).size,
      maxGradients: max(gradients, `${s.name}: gradients`),
      maxDrawnShare: +max(inBand.map((f) => f.drawnTiles / f.tiles), `${s.name}: painted frames`).toFixed(3),
    };
    expect(results[s.name]!.frames, `${s.name}: work frames`).toBeGreaterThanOrEqual(MIN_WORK_FRAMES);
    expect(results[s.name]!.offsets, `${s.name}: the pan moved the camera`).toBeGreaterThanOrEqual(2);
    expect(results[s.name]!.maxGradients, `${s.name}: gradients per frame`).toBeLessThanOrEqual(1);
    if (s.band !== "regions") expect(results[s.name]!.maxDrawnShare, `${s.name}: drawn tiles share`).toBeLessThan(0.25);
    if (bars) expect(results[s.name]!.p95, `${s.name}: p95 frame work`).toBeLessThanOrEqual(s.bar);
  }
  console.log(`[hex-frame-work${relief ? "-relief" : ""}] ${JSON.stringify(results)}`);
});
}

type Reads = Window & { __rects?: { counting: boolean; calls: number }; __loaf?: number[] };

for (const pose of bars ? HOVER_POSES : []) {
test(`the hex board at 10,000 concepts${pose.relief ? ` in relief at ${pose.R ? `R ${pose.R}` : "rest"}` : ""}: hover and wheel read no layout and leave no long frame`, async ({ page }) => {
  test.setTimeout(300_000);
  await installFrameWork(page);
  await installDesktopRailRuntime(page);
  await page.addInitScript((tilted: boolean) => window.localStorage.setItem("atlas.appearance.hex-relief", tilted ? "on" : "off"), pose.relief);
  await page.addInitScript(() => {
    const w = window as Reads;
    const rects = { counting: false, calls: 0 };
    w.__rects = rects;
    w.__loaf = [];
    const read = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (rects.counting) rects.calls += 1;
      return read.call(this);
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (rects.counting) w.__loaf!.push(entry.duration);
    }).observe({ type: "long-animation-frame" });
  });
  await openMapOnApp(page, "/en/topology/?synth=10000&synthDeps=1&view=hex&guides=off&e2e=1");
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true", { timeout: 90_000 });
  await still(page);
  const stage = await takeLiveStage(page, readHexCameraPose);
  if (pose.R) await zoomTo(stage, pose.R);

  const box = (await page.getByTestId("hex-board-map").locator("canvas").boundingBox())!;
  const targets = await page.evaluate(() => {
    const picks: { x: number; y: number }[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('[data-testid="hex-board-list"] [data-hex-kind="capability"][data-mark]')) {
      const [x, y] = el.dataset.mark!.split(",").map(Number) as [number, number];
      if (x < 460 || x > 1300 || y < 160 || y > 820) continue;
      if (picks.every((p) => Math.hypot(p.x - x, p.y - y) > 90)) picks.push({ x, y });
      if (picks.length === 8) break;
    }
    return picks;
  });
  expect(targets.length, "hover targets").toBe(8);

  const counters = () =>
    page.evaluate(() => {
      const w = window as Reads;
      return { rects: w.__rects!.calls, loaf: [...w.__loaf!] };
    });
  await page.evaluate(() => {
    (window as Reads).__rects!.counting = true;
  });
  await startFrameWork(page);
  let moves = 0;
  let from = { x: targets[0]!.x + 40, y: targets[0]!.y + 40 };
  for (const t of targets) {
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(box.x + from.x + ((t.x - from.x) * i) / 6, box.y + from.y + ((t.y - from.y) * i) / 6);
      moves += 1;
    }
    await expect(page.getByTestId("hex-board-tooltip")).toBeVisible();
    await still(page);
    from = t;
  }
  const hoverWork = await stopFrameWork(page);
  const hover = await counters();

  const inwards = await wheelOverMiddle(stage, WHEEL_BURST.map((tick) => -tick));
  const outwards = await wheelOverMiddle(stage, WHEEL_BURST);
  expect(returnsToStart([inwards, outwards], ["x", "y", "scale"]), "as many ticks out as in").toEqual([]);
  await still(page);
  const wheel = await counters();

  console.log(
    `[hex-hover] ${JSON.stringify({ moves, rects: hover.rects, hoverLoaf: hover.loaf, wheelLoaf: wheel.loaf.slice(hover.loaf.length), hoverP95: +p95(hoverWork).toFixed(2), hoverMax: +max(hoverWork, "hover frames").toFixed(2) })}`,
  );
  expect(hover.rects, "layout reads while hovering").toBeLessThanOrEqual(moves * 2);
  expect(wheel.loaf, "long animation frames while hovering and wheeling").toEqual([]);
});
}
