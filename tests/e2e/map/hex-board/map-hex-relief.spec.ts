import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { dogfoodEvidenceVault } from "../../hex-board-vaults";
import { openMapOnApp } from "../open-map-on-app";
import { waitForMapSettled, waitFrames } from "../../settle";
import { hexPanProblems, hexTiltProblems } from "../../gesture-kit/gesture-checks";
import { takeMapStage } from "../../gesture-kit/gesture-stage";
import { dragTrace, MOUSE_60, TRACKPAD_120, withShift, type HandProfile } from "../../gesture-kit/gesture-trace";
import { readHexBoardPose } from "../../gesture-kit/map-pose";
import { checkRandomPaths } from "../../gesture-kit/random-paths";
import { partsReachTheWhole, returnsToStart, stepCountsAgree } from "../../gesture-kit/run-relations";

type Pt = [number, number];
interface Face {
  id: string;
  top: Pt[];
  walls: Pt[][];
}
type ReliefProbe = Window & {
  __atlasHexRelief?: {
    setPitch(p: number, opts?: { animate?: boolean }): void;
    state(): { pitch: number; target: number; animating: boolean; frames: number };
    paintedFaces(): Face[];
  };
};

const LEGEND = "▲ 높이와 숫자 = 이것에 의존한다고 적은 개념 수 (직접)";

/** The View menu no longer offers Hex, so `hex` opens the board from a stored choice, seeded once per tab. */
async function openBoard(page: Page, { reduced, relief, pick }: { reduced: boolean; relief: boolean; pick: "hex" | "flat" }) {
  if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1512, height: 982 });
  await page.addInitScript(({ on, hex }: { on: boolean; hex: boolean }) => {
    if (sessionStorage.getItem("relief-seeded")) return;
    sessionStorage.setItem("relief-seeded", "1");
    localStorage.setItem("atlas.appearance.hex-relief", on ? "on" : "off");
    localStorage.setItem("atlas.appearance.hex-board", hex ? "on" : "off");
  }, { on: relief, hex: pick === "hex" });
  const vault = dogfoodEvidenceVault();
  await installDesktopRailRuntime(page, vault.files, undefined, { replaceFixture: true, gitPathChanges: vault.changes });
  await page.goto("/ko/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  await page.getByTestId("first-run-open").click();
  await expect(page.getByTestId("topology-view-3d")).toBeVisible({ timeout: 90_000 });
  if (pick === "hex") await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true", { timeout: 60_000 });
}

/**
 * The glide from Flat starts on a board already laid out: an unasked switch (as another window
 * makes) shows it, the menu opens on it, and ArrowUp steps back to Flat with the menu left open on
 * the Hex row.
 */
async function standOffHex(page: Page) {
  await page.evaluate(() => {
    window.localStorage.setItem("atlas.appearance.hex-board", "on");
    window.dispatchEvent(new StorageEvent("storage", { key: "atlas.appearance.hex-board", newValue: "on" }));
  });
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true", { timeout: 60_000 });
  await page.getByTestId("topology-view-3d").click();
  await expect(page.getByTestId("topology-view-3d-choice-hex")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("hex-board-map")).toHaveCount(0);
  await expect(page.getByTestId("map-layout-morph")).toHaveCount(0);
  await waitForMapSettled(page);
}

async function still(page: Page) {
  let last = "";
  let same = 0;
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(() => {
          const s = (window as ReliefProbe).__atlasHexRelief?.state();
          const frame = document.querySelector<HTMLCanvasElement>('[data-testid="hex-board-map"] canvas')?.dataset.frame ?? "";
          return JSON.stringify([s?.pitch, s?.animating, frame]);
        });
        same = now === last ? same + 1 : 0;
        last = now;
        return same >= 2;
      },
      { intervals: [250, 250, 250, 250, 250, 250, 250, 250] },
    )
    .toBe(true);
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true");
}

async function faces(page: Page): Promise<Face[]> {
  await page.evaluate(() => (window as ReliefProbe).__atlasHexRelief!.paintedFaces());
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(() => (window as ReliefProbe).__atlasHexRelief!.paintedFaces());
}

function inside([x, y]: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function lastPainted(p: Pt, painted: Face[]): string | null {
  for (let i = painted.length - 1; i >= 0; i -= 1) {
    const f = painted[i]!;
    if (inside(p, f.top) || f.walls.some((w) => inside(p, w))) return f.id;
  }
  return null;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

async function clickPass(page: Page, seed: number): Promise<string[]> {
  const canvas = page.getByTestId("hex-board-map").locator("canvas");
  const box = (await canvas.boundingBox())!;
  const random = rng(seed);
  const painted = await faces(page);
  expect(painted.length).toBeGreaterThan(20);
  const onCanvas = (p: Pt) =>
    page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName === "CANVAS", [box.x + p[0], box.y + p[1]] as Pt);
  const points: Pt[] = [];
  const shuffled = [...painted].sort(() => random() - 0.5);
  for (const f of shuffled) {
    if (points.length >= 20) break;
    const c: Pt = [f.top.reduce((s, v) => s + v[0], 0) / 6, f.top.reduce((s, v) => s + v[1], 0) / 6];
    if (await onCanvas(c)) points.push(c);
  }
  for (const f of shuffled.filter((f) => f.walls.length > 0)) {
    if (points.length >= 40) break;
    const w = f.walls[Math.floor(random() * f.walls.length)]!;
    const a = 0.2 + random() * 0.6;
    const b = 0.2 + random() * 0.6;
    const top: Pt = [w[0]![0] + (w[1]![0] - w[0]![0]) * a, w[0]![1] + (w[1]![1] - w[0]![1]) * a];
    const base: Pt = [w[3]![0] + (w[2]![0] - w[3]![0]) * a, w[3]![1] + (w[2]![1] - w[3]![1]) * a];
    const p: Pt = [top[0] + (base[0] - top[0]) * b, top[1] + (base[1] - top[1]) * b];
    if (await onCanvas(p)) points.push(p);
  }
  expect(points).toHaveLength(40);

  const focus = async () => (JSON.parse((await canvas.getAttribute("data-frame")) ?? "{}") as { focus: string | null }).focus;
  const misses: string[] = [];
  for (const p of points) {
    const now = await faces(page);
    const expected = lastPainted(p, now);
    await page.mouse.click(box.x + p[0], box.y + p[1]);
    if (expected) await expect.poll(focus, { timeout: 2_000 }).not.toBeNull().catch(() => {});
    const chosen = await focus();
    if (chosen !== expected) misses.push(`${p.map(Math.round).join(",")}: drawn ${expected}, picked ${chosen}`);
    if (chosen) {
      await page.keyboard.press("Escape");
      await expect.poll(focus).toBeNull();
    }
    await still(page);
  }
  return misses;
}


test("the hex board tilts into relief by chip and Shift-drag, and a click picks the prism drawn under it", async ({ page }) => {
  test.setTimeout(300_000);
  await page.clock.install();
  await openBoard(page, { reduced: true, relief: false, pick: "hex" });
  const map = page.getByTestId("hex-board-map");
  await still(page);
  await expect(map).toHaveAttribute("data-hex-relief", "off");
  await expect(map).toHaveAttribute("data-hex-relief-pitch", "0.000");

  await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="hex-board-map"]')!;
    const seen: string[] = [];
    (window as unknown as { __pitches: string[] }).__pitches = seen;
    new MutationObserver(() => seen.push(root.dataset.hexReliefPitch ?? "")).observe(root, { attributes: true, attributeFilter: ["data-hex-relief-pitch"] });
  });
  await page.getByTestId("hex-board-relief").click();
  await expect(map).toHaveAttribute("data-hex-relief-pitch", "0.750");
  const pitches = await page.evaluate(() => (window as unknown as { __pitches: string[] }).__pitches);
  expect(pitches[0], "reduced motion lands on the first frame").toBe("0.750");
  await expect(map).toHaveAttribute("data-hex-relief", "on");
  await expect(page.getByTestId("hex-board-relief")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("hex-board-relief-legend")).toHaveText(LEGEND);
  expect(await page.evaluate(() => localStorage.getItem("atlas.appearance.hex-relief"))).toBe("on");
  await still(page);

  const canvas = map.locator("canvas");
  const box = (await canvas.boundingBox())!;
  expect(await clickPass(page, 20261003), "names band: clicks that picked a prism other than the one drawn under them").toEqual([]);
  await page.getByTestId("hex-board-regions-only").click();
  await expect(map).toHaveAttribute("data-hex-band", "regions");
  await still(page);
  expect(await clickPass(page, 20261004), "far band: clicks that picked a prism other than the one drawn under them").toEqual([]);
  await page.getByTestId("hex-board-regions-only").click();
  await still(page);

  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const stage = await takeMapStage(page, readHexBoardPose);
  const tilt = (y: number, profile: HandProfile) => stage.play(withShift(dragTrace(centre, [{ x: 0, y }], profile)));
  for (const [name, profile] of Object.entries({ TRACKPAD_120, MOUSE_60 })) {
    const down = await tilt(200, profile);
    expect(hexTiltProblems(down, 0), `${name} down`).toEqual([]);
    await expect(map).toHaveAttribute("data-hex-relief-pitch", "0.000");
    await expect(map).toHaveAttribute("data-hex-relief", "off");
    const up = await tilt(-200, profile);
    expect(hexTiltProblems(up, 0.75), `${name} up`).toEqual([]);
    await expect(map).toHaveAttribute("data-hex-relief-pitch", "0.750");
    await expect(map).toHaveAttribute("data-hex-relief", "on");
    expect(returnsToStart([down, up], ["x", "y", "scale", "pitch"]), name).toEqual([]);
  }

  const pan = (x: number, y: number, steps?: number) => stage.play(dragTrace(centre, [{ x, y }], TRACKPAD_120, steps));
  const whole = await pan(60, -120);
  expect(hexPanProblems(whole), "a pan of the tilted board").toEqual([]);
  expect(returnsToStart([whole, await pan(-60, 120)], ["x", "y"])).toEqual([]);
  expect(partsReachTheWhole(whole, [await pan(30, -60), await pan(30, -60)], ["x", "y"])).toEqual([]);
  await pan(-60, 120);
  const bySteps = new Map([[24, whole]]);
  for (const steps of [4, 48]) {
    bySteps.set(steps, await pan(60, -120, steps));
    await pan(-60, 120);
  }
  expect(stepCountsAgree(bySteps, ["x", "y"])).toEqual([]);
  await checkRandomPaths({
    name: "Hex pan in relief",
    seed: 20261218,
    reachPx: 160,
    runs: 8,
    problemsOf: async (offsets) => {
      const out = await stage.play(dragTrace(centre, offsets, TRACKPAD_120, 8));
      const last = offsets.at(-1)!;
      await pan(-last.x, -last.y, 8);
      return hexPanProblems(out);
    },
  });
  await page.clock.resume();
  await still(page);

  const frames = await page.evaluate(() => (window as ReliefProbe).__atlasHexRelief!.state().frames);
  await waitFrames(page, 90);
  expect(await page.evaluate(() => (window as ReliefProbe).__atlasHexRelief!.state().frames), "frames painted in 90 animation frames at rest").toBe(frames);
});

type Miss = { dx: number; dy: number };

async function landing(page: Page, at: "end" | "aim" = "end"): Promise<Map<string, Miss>> {
  await standOffHex(page);
  await page.getByTestId("topology-view-3d-choice-hex").click();
  const finals = await page.waitForFunction(
    (sample) => {
      const morph = (window as unknown as { __atlasMapMorph?: { live(): { durationMs: number } | null; marks(at?: number): { id: string; x: number; y: number }[]; aims(): { id: string; x: number; y: number }[] } }).__atlasMapMorph;
      const live = morph?.live();
      if (!live || !(live.durationMs > 0)) return null;
      return sample === "aim" ? morph!.aims() : morph!.marks(live.durationMs);
    },
    at,
    { polling: "raf", timeout: 30_000 },
  );
  const ghost = new Map(((await finals.jsonValue()) as { id: string; x: number; y: number }[]).map((m) => [m.id, m]));
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true", { timeout: 60_000 });
  await still(page);
  const mirror = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-hex-id][data-mark]")].map((el) => {
      const [x, y] = el.dataset.mark!.split(",").map(Number) as [number, number];
      return { id: el.dataset.hexId!, x, y };
    }),
  );
  return new Map(mirror.filter((m) => ghost.has(m.id)).map((m) => [m.id, { dx: ghost.get(m.id)!.x - m.x, dy: ghost.get(m.id)!.y - m.y }]));
}

const distances = (misses: Map<string, Miss>) => new Map([...misses].map(([id, miss]) => [id, Math.hypot(miss.dx, miss.dy)]));

test("the glide from Flat lands on the relief's drawn tops as closely as on the top-down board", async ({ page }) => {
  test.setTimeout(240_000);
  await openBoard(page, { reduced: false, relief: false, pick: "flat" });
  await waitForMapSettled(page);
  const flat = await landing(page, "aim");
  await page.getByTestId("topology-view-3d").click();
  await page.getByTestId("topology-view-3d-choice-flat").click();
  await expect(page.getByTestId("hex-board-map")).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("atlas.appearance.hex-relief", "on"));
  await waitForMapSettled(page);
  const relief = await landing(page, "aim");
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-relief-pitch", "0.750");
  expect(relief.size).toBeGreaterThan(20);
  const worse = [...relief].filter(([id, r]) => {
    const f = flat.get(id);
    return !f || Math.hypot(r.dx - f.dx, r.dy - f.dy) > Math.SQRT2;
  }).map(([id, r]) => `${id}: misses by (${r.dx.toFixed(1)}, ${r.dy.toFixed(1)}) px in relief, (${flat.get(id)?.dx.toFixed(1)}, ${flat.get(id)?.dy.toFixed(1)}) px top-down`);
  expect(worse, "the glide aims at the relief's drawn tops less closely than at the top-down board").toEqual([]);
});

test("the glide into a 10,000-concept board lands on its raised slabs as closely as top-down", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1512, height: 982 });
  await installDesktopRailRuntime(page);
  await openMapOnApp(page, "/en/topology/?synth=10000&synthDeps=1&guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  await waitForMapSettled(page);
  const flat = distances(await landing(page));
  await page.getByTestId("topology-view-3d").click();
  await page.getByTestId("topology-view-3d-choice-flat").click();
  await expect(page.getByTestId("hex-board-map")).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("atlas.appearance.hex-relief", "on"));
  await waitForMapSettled(page);
  const relief = distances(await landing(page));
  expect((JSON.parse((await page.locator('[data-testid="hex-board-map"] canvas').getAttribute("data-frame"))!) as { slabs: boolean }).slabs).toBe(true);
  expect(relief.size).toBeGreaterThan(1000);
  const median = (values: number[]) => [...values].sort((x, y) => x - y)[values.length >> 1]!;
  const reliefMedian = median([...relief.values()]);
  const flatMedian = median([...flat.values()]);
  console.log(`[hex-relief-slab-glide] median ${reliefMedian.toFixed(1)} px in relief, ${flatMedian.toFixed(1)} px top-down`);
  expect(reliefMedian, "median ghost distance from the drawn slabs").toBeLessThanOrEqual(1.3 * flatMedian + 1);
});

for (const size of [{ width: 1512, height: 982 }, { width: 1040, height: 720 }]) {
  test(`the relief legend line stays clear of the map scope at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.addInitScript(() => localStorage.setItem("atlas.appearance.hex-relief", "on"));
    await installDesktopRailRuntime(page);
    await openMapOnApp(page, "/en/topology/?synth=500&synthDeps=1&view=hex&guides=off&e2e=1");
    await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true", { timeout: 60_000 });
    await expect(page.getByTestId("topology-scope-readout")).toBeVisible();
    await expect(page.getByTestId("sample-node-hint")).toHaveCount(0);
    const line = page.getByTestId("hex-board-relief-legend");
    await expect(line).toBeVisible();
    const b = (await line.boundingBox())!;
    const p = (await page.getByTestId("topology-scope-readout").boundingBox())!;
    const overlap = b.x < p.x + p.width && p.x < b.x + b.width && b.y < p.y + p.height && p.y < b.y + b.height;
    expect(overlap, `legend line ${JSON.stringify(b)} under the scope ${JSON.stringify(p)}`).toBe(false);
  });
}
