import { expect, test, type Page } from "@playwright/test";

import { SPRING, springVisualMs } from "../../../../src/shared/motion/spring";
import { MOTION, STAGGER } from "../../../../src/shared/motion/tokens";
import { FLAT_LAYOUTS, holdDesktopReads, installDesktopRailRuntime, refuseDesktopLayouts, releaseDesktopReads, writeDesktopFile } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForAnimationsDone, waitForMapSettled, waitForTreeStill } from "../../settle";

type View = "flat" | "hex" | "3d";

interface Frame {
  t: number;
  wall: number;
  at: number | null;
  phase: string | null;
  opacity: number | null;
  views: string[];
  ink: number | null;
  remaining: number | null;
  ghosts: number;
  camera: string | null;
  arrived: boolean | null;
  positions: Record<string, [number, number]> | null;
  lifted: boolean | null;
  velocity: Record<string, { vx: number; vy: number;
    }> | null;
}

interface MorphRecord {
  mode: "ghost" | "fade" | "cut";
  count: number;
  plannedMs: number;
  travelStartMs: number;
  travelEndMs: number | null;
  fadeStartMs: number | null;
  doneMs: number | null;
  settledBy: string | null;
}

interface MorphProbe {
  records: () => MorphRecord[];
  live: () => { mode: string; phase: string; progress: number; elapsedMs: number; durationMs: number; lifted: boolean; startMs: number | null; at: number;
    } | null;
  marks: (atMs?: number) => Array<{ id: string; x: number; y: number;
    }>;
  delays: () => Record<string, number>;
  velocity: (atMs?: number) => Record<string, { vx: number; vy: number;
    }>;
  publishes: () => number;
}

interface Sampler {
  frames: Frame[];
  recording: boolean;
  ink: boolean;
  finals: Map<string, [number, number]> | null;
  ends: Array<[string, [number, number]]>;
  span: number;
  velocity: boolean;
}
type SamplerWindow = Window & {
    __morph: Sampler;
    __atlasMapMorph?: MorphProbe;
};

const SYNTH = 300;
const INK_FLOOR = 0.9;
const FIRST_SHARE_CEILING = 0.2;
const MAX_SHARE_CEILING = 0.25;
const INCOMING_STALL_MS = 150;
const FADE_STEP_CEILING = 0.5;
const PICK_STALL_MS = 150;
const ARRIVAL_DRIFT_CEILING_PX = 2;
const GLIDE_MIN_MS = springVisualMs(SPRING.canvas);
const GLIDE_MAX_MS = 3 * STAGGER * 1000 + springVisualMs(SPRING.canvas, 2);
const NINETY_BY_MS = 540;
const TURN_REACH_PX = 400;
// Past the deepest concept's staggered start, so every concept is already travelling when it turns.
const TURN_AFTER_MS = 350;
/** Frames drawn while the Flat layout is held, enough to see a frame the hold left blank or unplaced. */
const HELD_FRAMES = 12;

async function installSampler(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as SamplerWindow;
    w.__morph = { frames: [], recording: false, ink: false, finals: null, ends: [], span: 0, velocity: false };
    const s = w.__morph;
    const scratch = document.createElement("canvas");
    const sctx = scratch.getContext("2d", { willReadFrequently: true })!;
    const ink = (): number => {
      const surface = document.querySelector<HTMLElement>('[data-testid="topology-map-surface"]');
      if (!surface) return 0;
      const host = surface.getBoundingClientRect();
      scratch.width = Math.max(1, Math.round(host.width / 8));
      scratch.height = Math.max(1, Math.round(host.height / 8));
      sctx.globalAlpha = 1;
      sctx.fillStyle = "#000";
      sctx.fillRect(0, 0, scratch.width, scratch.height);
      for (const canvas of surface.querySelectorAll("canvas")) {
        const box = canvas.getBoundingClientRect();
        if (box.width < 50 || canvas.width === 0) continue;
        let opacity = 1;
        for (let el: Element | null = canvas; el && el !== document.body; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity || 1);
        if (opacity <= 0) continue;
        sctx.globalAlpha = opacity;
        sctx.drawImage(canvas, (box.x - host.x) / 8, (box.y - host.y) / 8, box.width / 8, box.height / 8);
      }
      const data = sctx.getImageData(0, 0, scratch.width, scratch.height).data;
      const histogram = new Uint32Array(256);
      const lum = new Uint8Array(data.length / 4);
      for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
        lum[j] = Math.round(0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!);
        histogram[lum[j]!] += 1;
      }
      let mode = 0;
      for (let v = 1; v < 256; v += 1) if (histogram[v]! > histogram[mode]!) mode = v;
      let sum = 0;
      for (const v of lum) if (v > mode) sum += v - mode;
      return sum;
    };
    const remaining = (probe: MorphProbe): number | null => {
      if (!s.finals) {
        const start = new Map(probe.marks(0).map((m) => [m.id, [m.x, m.y] as [number, number]]));
        s.finals = new Map();
        s.ends = probe.marks(probe.live()!.durationMs + 2000).map((m) => [m.id, [m.x, m.y]]);
        s.span = 0;
        for (const m of probe.marks(probe.live()!.durationMs)) {
          const from = start.get(m.id);
          if (!from) continue;
          s.finals.set(m.id, [m.x, m.y]);
          s.span += Math.hypot(m.x - from[0], m.y - from[1]);
        }
      }
      if (s.span <= 0) return null;
      let left = 0;
      for (const m of probe.marks()) {
        const end = s.finals.get(m.id);
        if (end) left += Math.hypot(m.x - end[0], m.y - end[1]);
      }
      return left / s.span;
    };
    let frameTime = 0;
    let queued = false;
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      queued = false;
      if (!s.recording) return;
      const probe = w.__atlasMapMorph;
      const live = probe?.live() ?? null;
      const overlay = document.querySelector('[data-testid="map-layout-morph"]');
      const traveling = live?.mode === "ghost" && probe;
      const map = (
        window as unknown as {
          __atlasMap?: {
            camera: () => { x: number; y: number; scale: number;
                    } | null;
            nodes: () => Array<{ id: string; x: number; y: number; hidden: boolean;
                    }>;
                };
            }).__atlasMap;
            const camera = document.querySelector('[data-testid="ontology-map"]') ? (map?.camera() ?? null) : null;
      const stats = document.querySelector<HTMLCanvasElement>('[data-testid="topology-map-view"] canvas')?.dataset.frame;
      const drawn = stats ? (JSON.parse(stats) as { arrived?: boolean; arrivalT?: number;
            }) : null;
      s.frames.push({
        t: frameTime,
        wall: performance.now(),
        at: live?.at ?? null,
        phase: live?.phase ?? null,
        opacity: overlay ? Number(getComputedStyle(overlay).opacity) : null,
        views: [...document.querySelectorAll('[data-testid="topology-map-view"]')].map((el) => el.getAttribute("data-map-view") ?? ""),
        ink: s.ink ? ink() : null,
        remaining: traveling ? remaining(probe) : null,
        ghosts: traveling ? probe.marks().length : 0,
        camera: camera
          ? `${camera.x.toFixed(2)},${camera.y.toFixed(2)},${camera.scale.toFixed(4)}`
                    : stats
                        ? JSON.stringify((JSON.parse(stats) as {
                            offset?: unknown;
                            R?: unknown;
                        }).offset ?? null)
                        : null,
                lifted: live?.lifted ?? null,
                velocity: s.velocity && traveling ? probe.velocity() : null,
                arrived: drawn?.arrived ?? (drawn?.arrivalT === undefined ? null : drawn.arrivalT >= 1),
                positions: camera
                        ? Object.fromEntries((map?.nodes() ?? [])
                            .filter((n) => !n.hidden)
                            .slice(0, 60)
                            .map((n) => [n.id, [n.x, n.y] as [
                                number,
                                number
                            ]]))
                        : null,
            });
        };
        const raf = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (callback: FrameRequestCallback) => raf((time) => {
            frameTime = time;
            callback(time);
            if (queued)
                return;
            queued = true;
            channel.port2.postMessage(0);
        });
    });
}
async function openAt(page: Page, view: View, reduced = false, synth: number | null = SYNTH, relief = false): Promise<void> {
    await page.setViewportSize({ width: 1400, height: 860 });
    if (reduced)
        await page.emulateMedia({ reducedMotion: "reduce" });
    await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
    await page.addInitScript(({ initial, tilted }: {
        initial: View;
        tilted: boolean;
    }) => {
        const flag = (key: string, on: boolean) => window.localStorage.setItem(`atlas.appearance.${key}`, on ? "on" : "off");
        flag("hex-relief", tilted);
        flag("hex-board", initial === "hex");
        flag("view3d", initial === "3d");
    }, { initial: view, tilted: relief });
    await installSampler(page);
    await openMapOnApp(page, `/ko/topology/?${synth === null ? "" : `synth=${synth}&`}guides=off&e2e=1`, { waitUntil: "domcontentloaded" });
  await settled(page, view);
}

async function settled(page: Page, view: View): Promise<void> {
  if (view === "hex") await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true");
  else if (view === "3d")
        await waitForTreeStill(page);
    else
        await waitForMapSettled(page);
}

/** Picks `view` from the View menu, opening it unless `standOff` left it open. */
async function pick(page: Page, view: View): Promise<void> {
  const menu = page.getByTestId("topology-view-3d-menu");
  if (!(await menu.isVisible())) await page.getByTestId("topology-view-3d").click();
  await waitForAnimationsDone(menu);
  await page.getByTestId(`topology-view-3d-choice-${view}`).click();
}

/**
 * The View menu lists Hex and the 3D tree only while one is current, and keeps that row while it
 * stays open, so a pick into one from Flat starts on it: an unasked switch (as another window
 * makes) puts `view` on screen, the menu opens on it, and ArrowUp steps back to Flat, leaving the
 * menu open with `view`'s row for `pick` or the arrow keys.
 */
async function standOff(page: Page, view: "hex" | "3d"): Promise<void> {
  await page.evaluate((target) => {
    window.localStorage.setItem("atlas.appearance.hex-board", target === "hex" ? "on" : "off");
    window.localStorage.setItem("atlas.appearance.view3d", target === "3d" ? "on" : "off");
    window.localStorage.removeItem("atlas.appearance.map-arrangement");
    window.dispatchEvent(new StorageEvent("storage", { key: "atlas.appearance.view3d" }));
  }, view);
  await settled(page, view);
  await page.getByTestId("topology-view-3d").click();
  const menu = page.getByTestId("topology-view-3d-menu");
  await waitForAnimationsDone(menu);
  await expect(page.getByTestId(`topology-view-3d-choice-${view}`)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("topology-view-3d-choice-flat")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("map-layout-morph")).toHaveCount(0);
  await settled(page, "flat");
  await expect(menu).toBeVisible();
}
async function startRecording(page: Page, ink: boolean, velocity = false): Promise<number> {
    return page.evaluate(({ withInk, withVelocity }) => {
        const w = window as unknown as SamplerWindow;
        Object.assign(w.__morph, { frames: [], finals: null, ends: [], span: 0, ink: withInk, velocity: withVelocity, recording: true });
        return w.__atlasMapMorph?.records().length ?? 0;
    }, { withInk: ink, withVelocity: velocity });
}
async function stopRecording(page: Page): Promise<Frame[]> {
    return page.evaluate(() => {
        const s = (window as unknown as SamplerWindow).__morph;
        s.recording = false;
        return s.frames;
    });
}
async function morphDone(page: Page, before: number): Promise<MorphRecord> {
    await page.waitForFunction((count) => {
        const records = (window as unknown as SamplerWindow).__atlasMapMorph?.records() ?? [];
        return records.length > count && records.at(-1)!.doneMs !== null && !document.querySelector('[data-testid="map-layout-morph"]');
    }, before, { polling: "raf" });
    return page.evaluate(() => (window as unknown as SamplerWindow).__atlasMapMorph!.records().at(-1)!);
}
async function inTravel(page: Page): Promise<void> {
    await page.waitForFunction(() => {
        const live = (window as unknown as SamplerWindow).__atlasMapMorph?.live();
        return live?.phase === "travel" && live.progress > 0.1;
    }, undefined, { polling: "raf" });
}
/** Every `open_vault_layout` the page sent, counted by the faked runtime. */
const layoutsAsked = (page: Page) =>
    page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.filter((call) => call.command === "open_vault_layout").length);
/**
 * On screen at another view, with the menu ready for a pick into `to`, whose layout nobody has asked for:
 * the menu reaches Hex and the tree only past a look at them, so a file changes after it.
 */
async function openBeforeFirstLayout(page: Page, to: View): Promise<void> {
    if (to === "flat") {
        await openAt(page, "hex");
        return;
    }
    await openAt(page, "flat", false, null);
    await standOff(page, to);
    const asked = await layoutsAsked(page);
    await writeDesktopFile(page, "capabilities/gift-wrap.md", "---\nkind: capability\ntitle: Gift wrap\ndomain: domains/order\n---\n\n# Gift wrap\n");
    await expect.poll(() => layoutsAsked(page), "the changed folder asked for its Flat layout").toBeGreaterThan(asked);
    await settled(page, "flat");
}
async function inWait(page: Page): Promise<void> {
    await page.waitForFunction(() => (window as unknown as SamplerWindow).__atlasMapMorph?.live()?.phase === "wait", undefined, { polling: "raf" });
}
function medianFrameMs(frames: readonly Frame[]): number {
    const gaps = frames
        .slice(1)
        .map((f, i) => f.t - frames[i]!.t)
        .filter((gap) => gap > 0)
        .sort((a, b) => a - b);
    return gaps[Math.floor(gaps.length / 2)] ?? 16.7;
}
test.describe("map layout morph", () => {
    const DIRECTIONS: Array<[
        View,
        View,
        boolean?
    ]> = [
        ["flat", "hex"],
        ["flat", "3d"],
        ["hex", "flat"],
        ["flat", "hex", true]
    ];
    for (const [from, to, relief = false] of DIRECTIONS) {
        test(`${from} to ${to}${relief ? " in relief" : ""} carries each concept on the camera clock without a blank frame`, async ({ page }) => {
            test.setTimeout(120000);
            await openAt(page, from, false, SYNTH, relief);
            if (to !== "flat") await standOff(page, to);
            const before = await startRecording(page, true);
            await pick(page, to);
            const run = await morphDone(page, before);
            await settled(page, to);
            const frames = await stopRecording(page);
            expect(run.mode).toBe("ghost");
            expect(run.count).toBeGreaterThan(0);
            expect(run.plannedMs).toBeGreaterThanOrEqual(GLIDE_MIN_MS);
            expect(run.plannedMs).toBeLessThanOrEqual(GLIDE_MAX_MS + 1);
            const travel = frames.filter((f) => f.phase === "travel" && f.remaining !== null && f.at !== null);
            const travelMs = run.travelEndMs! - run.travelStartMs;
            expect(travelMs, `travel ${travelMs} ms against a plan of ${run.plannedMs} ms`).toBeGreaterThanOrEqual(run.plannedMs);
            expect(Math.max(0, ...travel.map((f) => f.at! - run.travelStartMs)), `travel still running past its plan of ${run.plannedMs} ms`).toBeLessThan(run.plannedMs);
            const shares: number[] = [];
            let previous = { at: run.travelStartMs, remaining: 1 };
            for (const f of travel) {
                const interval = f.at! - previous.at;
                if (interval > 0)
                    shares.push(((previous.remaining - f.remaining!) * 16.7) / interval);
                previous = { at: f.at!, remaining: f.remaining! };
            }
            const ninety = travel.find((f) => f.remaining! <= 0.1);
            expect(ninety, "the painted travel never covered ninety percent").toBeDefined();
            expect(ninety!.at! - run.travelStartMs, "ninety percent of the painted travel").toBeLessThanOrEqual(NINETY_BY_MS);
            expect(shares.length).toBeGreaterThan(2);
            expect(shares[0]!).toBeGreaterThan(0);
            expect(shares[0]!).toBeLessThanOrEqual(FIRST_SHARE_CEILING);
            expect(Math.max(...shares)).toBeLessThanOrEqual(MAX_SHARE_CEILING);
            const start = frames.findIndex((f) => f.phase !== null);
            const startInk = frames[Math.max(0, start - 1)]!.ink!;
            const endInk = frames.at(-1)!.ink!;
            const floor = INK_FLOOR * Math.min(startInk, endInk);
            const dips = frames.slice(start).filter((f) => f.ink! < floor).map((f) => `${Math.round(f.t - run.travelStartMs)} ms: ${f.ink} (${f.phase})`);
            expect(dips, `ink fell under ${Math.round(floor)} (start ${startInk}, end ${endInk})`).toEqual([]);
            const arrival = to === "hex" ? to : to === "3d" ? "tree" : "map";
            const handoff = frames.findIndex((f, i) => i > start && f.views.includes(arrival) && f.camera !== null);
            expect(handoff, "the incoming view never drew").toBeGreaterThan(start);
            expect([...new Set(frames.slice(handoff).map((f) => f.camera))], "the incoming camera moved after the handoff").toHaveLength(1);
            const landed = frames.at(-1)!.positions ?? {};
            const drift = frames
                .slice(handoff)
                .flatMap((f) => Object.entries(f.positions ?? {}).map(([id, [x, y]]) => (landed[id] ? Math.hypot(x - landed[id][0], y - landed[id][1]) : 0)));
            expect(Math.max(0, ...drift), "the incoming map moved its concepts after the handoff").toBeLessThanOrEqual(ARRIVAL_DRIFT_CEILING_PX);
            const replayed = frames.slice(handoff).filter((f) => f.arrived === false).map((f) => Math.round(f.t - run.travelStartMs));
            expect(replayed, "the incoming view replayed its own arrival after the handoff").toEqual([]);
        });
    }
    test("a selected concept leads the glide and moves on the first travel frame", async ({ page }) => {
        await openAt(page, "flat", false, null);
        const selection = () => page.evaluate(() => (window as unknown as {
            __atlasMap: {
                selection: () => {
                    nodeId: string | null;
                };
            };
        }).__atlasMap.selection().nodeId);
        const target = { id: "domain:order" };
        const label = await page.evaluate((nodeId) => (window as unknown as {
            __atlasMap: {
                nodes: () => Array<{
                    id: string;
                    label: string;
                }>;
            };
        }).__atlasMap.nodes().find((node) => node.id === nodeId)!.label, target.id);
        const palette = page.getByRole("dialog", { name: "이 지도에서 검색" });
        await page.getByTestId("topology-concept-search").click();
        await expect(palette).toBeVisible();
        await page.keyboard.type(label);
        await expect(palette.locator('[role="option"][aria-selected="true"]')).toContainText(label);
        await page.keyboard.press("Enter");
        await expect.poll(selection).toBe(target.id);
        await waitForMapSettled(page);
        await standOff(page, "hex");
        await expect.poll(selection, "the round trip through Hex kept the selection").toBe(target.id);
        const before = await startRecording(page, false);
        await pick(page, "hex");
        await page.waitForFunction(() => {
            const live = (window as unknown as SamplerWindow).__atlasMapMorph?.live();
            return live?.phase === "travel" && live.elapsedMs > 0;
        }, undefined, { polling: "raf" });
        const first = await page.evaluate((id) => {
            const probe = (window as unknown as SamplerWindow).__atlasMapMorph!;
            const at = (ms: number) => probe.marks(ms).find((m) => m.id === id);
            const [start, now] = [at(0), at(probe.live()!.elapsedMs)];
            return { delay: probe.delays()[id], moved: start && now ? Math.hypot(now.x - start.x, now.y - start.y) : -1 };
        }, target.id);
        await morphDone(page, before);
        await stopRecording(page);
        expect(first.delay).toBe(0);
        expect(first.moved).toBeGreaterThan(0);
    });
    test("a pick whose commit stalls still travels the planned time once frames resume", async ({ page }) => {
        await openAt(page, "flat");
        await standOff(page, "hex");
        await page.evaluate((stallMs) => {
            const observer = new MutationObserver(() => {
                if (!document.querySelector('[data-testid="map-layout-morph"]'))
                    return;
                observer.disconnect();
                const until = performance.now() + stallMs;
                while (performance.now() < until)
                    ;
                (window as unknown as {
                    __pickStallEnd?: number;
                }).__pickStallEnd = performance.now();
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }, PICK_STALL_MS);
        const before = await startRecording(page, false);
        await pick(page, "hex");
        const run = await morphDone(page, before);
        const frames = await stopRecording(page);
        const stallEnd = await page.evaluate(() => (window as unknown as {
            __pickStallEnd?: number;
        }).__pickStallEnd);
        expect(stallEnd, "the pick's commit never stalled").toBeDefined();
        expect(run.mode).toBe("ghost");
        expect(run.travelEndMs! - stallEnd!, `travel after the stall against a plan of ${run.plannedMs} ms`).toBeGreaterThanOrEqual(run.plannedMs - 2 * medianFrameMs(frames));
    });
    test("an incoming view that stalls on mount still gets the whole fade once it has drawn", async ({ page }) => {
        await openAt(page, "flat");
        await standOff(page, "hex");
        await page.evaluate((stallMs) => {
            const observer = new MutationObserver(() => {
                if (!document.querySelector('[data-testid="hex-board-map"]'))
                    return;
                observer.disconnect();
                const until = performance.now() + stallMs;
                while (performance.now() < until)
                    ;
                (window as unknown as {
                    __incomingStalled?: boolean;
                }).__incomingStalled = true;
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }, INCOMING_STALL_MS);
        const before = await startRecording(page, false);
        await pick(page, "hex");
        const run = await morphDone(page, before);
        const frames = await stopRecording(page);
        expect(await page.evaluate(() => (window as unknown as {
            __incomingStalled?: boolean;
        }).__incomingStalled)).toBe(true);
        expect(run.mode).toBe("ghost");
        const steps: string[] = [];
        for (let i = 1; i < frames.length; i += 1) {
            const [a, b] = [frames[i - 1]!, frames[i]!];
            if (a.opacity === null)
                continue;
            const interval = a.at !== null && b.at !== null ? b.at - a.at : b.wall - a.wall;
            if (interval <= 0)
                continue;
            const drop = ((a.opacity - (b.opacity ?? 0)) * 16.7) / interval;
            if (drop > FADE_STEP_CEILING)
                steps.push(`${Math.round(interval)} ms: ${a.opacity.toFixed(2)} → ${(b.opacity ?? 0).toFixed(2)}`);
        }
        expect(steps, "the fade jumped after the stall").toEqual([]);
    });
    test("reduced motion crossfades every pick on the fast clock and moves nothing", async ({ page }) => {
        test.setTimeout(180000);
        await openAt(page, "flat", true);
        for (const view of ["hex", "flat", "3d", "flat"] as const) {
            if (view !== "flat") await standOff(page, view);
            const before = await startRecording(page, false);
            await pick(page, view);
            const run = await morphDone(page, before);
            await settled(page, view);
            const frames = await stopRecording(page);
            expect(run.mode, `the pick of ${view}`).toBe("fade");
            expect(frames.filter((f) => f.ghosts > 0), `ghosts moved on the way to ${view}`).toEqual([]);
            const fadeMs = MOTION.fast.duration * 1000;
            const fadeSteps = frames.filter((f) => f.phase === "fade" && f.at !== null).map((f) => f.at! - run.fadeStartMs!);
            expect(run.doneMs! - run.fadeStartMs!, `the fade into ${view} ended before --motion-fast`).toBeGreaterThanOrEqual(fadeMs);
            expect(Math.max(0, ...fadeSteps), `the fade into ${view} was still running after --motion-fast`).toBeLessThan(fadeMs);
        }
    });
    test("a view change no pick asked cuts once its layout answers, without publishing a snapshot", async ({ page }) => {
        await openAt(page, "flat");
        const counts = await page.evaluate(() => {
            const probe = (window as unknown as SamplerWindow).__atlasMapMorph!;
            return { publishes: probe.publishes(), records: probe.records().length };
        });
        await page.evaluate(() => {
            window.localStorage.setItem("atlas.appearance.hex-board", "on");
            window.dispatchEvent(new StorageEvent("storage", { key: "atlas.appearance.hex-board", newValue: "on" }));
        });
        await settled(page, "hex");
        await expect(page.getByTestId("map-layout-morph")).toHaveCount(0);
        const after = await page.evaluate(() => {
            const probe = (window as unknown as SamplerWindow).__atlasMapMorph!;
            return { publishes: probe.publishes(), modes: probe.records().map((record) => record.mode) };
        });
        expect(after.publishes).toBe(counts.publishes);
        expect(after.modes.slice(counts.records), "the cut held the drawn frame and moved nothing").toEqual(["cut"]);
    });
    // One map interrupted four times, each travel the other way: a cause settles only its own
    // travel, and hiding the document comes last because it stays hidden.
    test("pointerdown, resize, dpr and hidden mid-travel each settle the concepts at once", async ({ page }) => {
        test.setTimeout(180000);
        await openAt(page, "flat");
        const cdp = await page.context().newCDPSession(page);
        const causes = [["pointerdown", "hex"], ["resize", "flat"], ["dpr", "hex"], ["hidden", "flat"]] as const;
        for (const [cause, to] of causes) {
            await test.step(`${cause} mid-travel to ${to}`, async () => {
                if (to !== "flat") await standOff(page, to);
                const before = await startRecording(page, false);
                await pick(page, to);
                await inTravel(page);
                if (cause === "pointerdown") {
                    const box = (await page.getByTestId("topology-map-surface").boundingBox())!;
                    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 40);
                    await page.mouse.down();
                    await page.mouse.up();
                }
                else if (cause === "resize") {
                    await page.setViewportSize({ width: 1320, height: 860 });
                }
                else if (cause === "hidden") {
                    await page.evaluate(() => {
                        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
                        document.dispatchEvent(new Event("visibilitychange"));
                    });
                }
                else {
                    // The size the resize step left, so only the pixel ratio changes.
                    await cdp.send("Emulation.setDeviceMetricsOverride", { ...page.viewportSize()!, deviceScaleFactor: 3, mobile: false });
                }
                const run = await morphDone(page, before);
                await stopRecording(page);
                expect(run.settledBy).toBe(cause);
                expect(run.travelEndMs! - run.travelStartMs).toBeLessThan(run.plannedMs);
                if (cause !== "hidden") await settled(page, to);
            });
        }
    });
    test("a pick in flight turns the concepts around from where they are", async ({ page }) => {
        await openAt(page, "flat");
        await standOff(page, "hex");
        const before = await startRecording(page, false, true);
        await page.keyboard.press("ArrowDown");
        await page.waitForFunction((leftMs) => {
            const live = (window as unknown as SamplerWindow).__atlasMapMorph?.live();
            return live?.phase === "travel" && live.elapsedMs > leftMs;
        }, TURN_AFTER_MS, { polling: "raf" });
        const outbound = await page.evaluate(() => {
            const probe = (window as unknown as SamplerWindow).__atlasMapMorph!;
            const at = (ms: number) => Object.fromEntries(probe.marks(ms).map((m) => [m.id, [m.x, m.y] as [
                    number,
                    number
                ]]));
            return { from: at(0), to: at(probe.live()!.durationMs) };
        });
        await page.keyboard.press("ArrowUp");
        await page.waitForFunction((count) => ((window as unknown as SamplerWindow).__atlasMapMorph?.records().length ?? 0) >= count + 2, before, { polling: "raf" });
        // The turn back into Flat travels once its layout answers.
        await inTravel(page);
        const restart = await page.evaluate(() => Object.fromEntries((window as unknown as SamplerWindow).__atlasMapMorph!.marks(0).map((m) => [m.id, [m.x, m.y] as [
                number,
                number
            ]])));
        await morphDone(page, before + 1);
        const frames = await stopRecording(page);
        const withVelocity = frames.filter((f) => f.velocity !== null);
        const turn = withVelocity.findIndex((f) => f.lifted === true);
        expect(turn, "the second travel never started lifted").toBeGreaterThan(0);
        const [last, next] = [withVelocity[turn - 1]!, withVelocity[turn]!];
        const dt = (next.at! - last.at!) / 1000;
        const kinked = Object.keys(last.velocity!).filter((id) => {
            const [a, b] = [last.velocity![id]!, next.velocity![id]];
            const speed = Math.hypot(a.vx, a.vy);
            if (!b || speed < 200)
                return false;
            return Math.hypot(b.vx - a.vx, b.vy - a.vy) > 0.25 * speed + SPRING.canvas.stiffness * TURN_REACH_PX * dt;
        });
        expect(Object.keys(last.velocity!).length).toBeGreaterThan(0);
        expect(kinked, "concepts lost their velocity at the turn").toEqual([]);
        const far = Object.keys(restart).filter((id) => {
            const [from, to] = [outbound.from[id], outbound.to[id]];
            return from && to && Math.hypot(to[0] - from[0], to[1] - from[1]) > 50;
        });
        expect(far.length).toBeGreaterThan(0);
        const gap = (id: string, point: [
            number,
            number
        ]) => Math.hypot(restart[id]![0] - point[0], restart[id]![1] - point[1]);
        expect(far.filter((id) => gap(id, outbound.from[id]!) < 5), "concepts restarted from where the first travel began").toEqual([]);
        expect(far.filter((id) => gap(id, outbound.to[id]!) >= 5).length, "the first travel snapped to its end before turning").toBeGreaterThan(0);
    });
    test("leaving the map mid-travel frees the overlay and returns to a drawn map", async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await openAt(page, "flat");
        await standOff(page, "hex");
        await pick(page, "hex");
        await inTravel(page);
        await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-library").click();
        await expect(page).toHaveURL(/\/library/);
        await expect(page.getByTestId("map-layout-morph")).toHaveCount(0);
        await page.goBack();
        await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true");
        expect(errors).toEqual([]);
    });
    for (const [to, arrival] of [["flat", "map"], ["hex", "hex"], ["3d", "tree"]] as const) {
        test(`a pick into ${to} holds the outgoing frame and places nothing until its layout answers`, async ({ page }) => {
            await openBeforeFirstLayout(page, to);
            await holdDesktopReads(page, [FLAT_LAYOUTS]);
            const asked = await layoutsAsked(page);
            const before = await startRecording(page, true);
            await pick(page, to);
            await inWait(page);
            await expect.poll(() => layoutsAsked(page), "the pick never asked for its layout").toBeGreaterThan(asked);
            await page.waitForFunction((count) => (window as unknown as SamplerWindow).__morph.frames.filter((f) => f.phase === "wait").length >= count, HELD_FRAMES, { polling: "raf" });
            await releaseDesktopReads(page);
            const run = await morphDone(page, before);
            await settled(page, to);
            const frames = await stopRecording(page);
            expect(run.mode).toBe("ghost");
            const start = frames.findIndex((f) => f.phase !== null);
            const startInk = frames[Math.max(0, start - 1)]!.ink!;
            const held = frames.filter((f) => f.phase === "wait");
            expect(held.length).toBeGreaterThanOrEqual(HELD_FRAMES);
            const unheld = held.filter((f) => f.opacity !== 1 || f.ink! < INK_FLOOR * startInk).map((f) => `opacity ${f.opacity}, ink ${f.ink} of ${startInk}`);
            expect(unheld, "a frame of the wait did not show the outgoing view").toEqual([]);
            expect(held.filter((f) => f.ghosts > 0 || f.views.length > 0), "a concept was placed before the layout answered").toEqual([]);
            const lastHeld = frames.findLastIndex((f) => f.phase === "wait");
            expect(frames.slice(0, lastHeld).filter((f) => f.phase === "travel" || f.views.includes(arrival)), "the travel or the incoming view began during the wait").toEqual([]);
        });
        test(`a pick into ${to} sends one layout request, which the incoming view shares`, async ({ page }) => {
            await openBeforeFirstLayout(page, to);
            const asked = await layoutsAsked(page);
            const before = await startRecording(page, false);
            await pick(page, to);
            const run = await morphDone(page, before);
            await settled(page, to);
            await stopRecording(page);
            expect(run.mode).toBe("ghost");
            expect((await layoutsAsked(page)) - asked, "layout requests for one pick").toBe(1);
        });
        test(`a pick into ${to} whose layout is cancelled fades instead of travelling`, async ({ page }) => {
            await openBeforeFirstLayout(page, to);
            await holdDesktopReads(page, [FLAT_LAYOUTS]);
            const before = await startRecording(page, false);
            await pick(page, to);
            await inWait(page);
            await refuseDesktopLayouts(page, "cancelled");
            await releaseDesktopReads(page);
            await expect
                .poll(() => page.evaluate(() => (window as unknown as SamplerWindow).__atlasMapMorph!.live()?.phase), "the refused layout left the outgoing frame waiting")
                .toMatch(/^(hold|fade)$/);
            // The incoming view's own request is refused too: it offers Arrange again, which draws it.
            await expect(page.getByTestId("map-arrange-again")).toBeVisible();
            await refuseDesktopLayouts(page, null);
            await page.getByTestId("map-arrange-again").click();
            const run = await morphDone(page, before);
            await settled(page, to);
            const frames = await stopRecording(page);
            expect(run.mode).toBe("fade");
            expect(frames.filter((f) => f.ghosts > 0 || f.phase === "travel"), "concepts travelled without a layout").toEqual([]);
        });
    }
    for (const [to, arrival] of [["hex", "hex"], ["3d", "tree"]] as const) {
        test(`a switch into ${to} made in Settings or another window keeps the outgoing frame until its layout answers`, async ({ page }) => {
            await openAt(page, "flat", false, null);
            await holdDesktopReads(page, [FLAT_LAYOUTS]);
            const asked = await layoutsAsked(page);
            const before = await startRecording(page, true);
            // Samples every frame, as a page with nothing animating asks for none.
            await page.evaluate(() => {
                const tick = () => {
                    if ((window as unknown as SamplerWindow).__morph.recording) window.requestAnimationFrame(tick);
                };
                window.requestAnimationFrame(tick);
            });
            await page.evaluate((target) => {
                window.localStorage.setItem("atlas.appearance.hex-board", target === "hex" ? "on" : "off");
                window.localStorage.setItem("atlas.appearance.view3d", target === "3d" ? "on" : "off");
                window.dispatchEvent(new StorageEvent("storage", { key: "atlas.appearance.view3d" }));
            }, to);
            await expect.poll(() => layoutsAsked(page), "the switch never asked for its layout").toBeGreaterThan(asked);
            await page.waitForFunction(
                ({ view, count }) => (window as unknown as SamplerWindow).__morph.frames.filter((f) => f.views.includes(view)).length >= count,
                { view: arrival, count: HELD_FRAMES },
                { polling: "raf" },
            );
            const heldCount = await page.evaluate(() => (window as unknown as SamplerWindow).__morph.frames.length);
            await releaseDesktopReads(page);
            await settled(page, to);
            await expect(page.getByTestId("map-layout-morph")).toHaveCount(0);
            const frames = await stopRecording(page);
            const startInk = frames[0]!.ink!;
            const held = frames.slice(0, heldCount).filter((f) => f.views.includes(arrival));
            expect(held.length).toBeGreaterThanOrEqual(HELD_FRAMES);
            const blank = held.filter((f) => f.opacity !== 1 || f.ink! < INK_FLOOR * startInk).map((f) => `opacity ${f.opacity}, ink ${f.ink} of ${startInk}`);
            expect(blank, "a frame before the layout answered showed neither view").toEqual([]);
            expect(frames.filter((f) => f.ghosts > 0 || f.phase === "travel"), "a cut moved concepts").toEqual([]);
            const runs = await page.evaluate(() => (window as unknown as SamplerWindow).__atlasMapMorph!.records());
            expect(runs.slice(before).map((r) => r.mode)).toEqual(["cut"]);
        });
    }
});
