import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { dogfoodEvidenceVault } from "../../hex-board-vaults";
import { openMapOnApp } from "../open-map-on-app";
import { waitForMapSettled } from "../../settle";
import { hexTiltProblems } from "../../gesture-kit/gesture-checks";
import { takeMapStage } from "../../gesture-kit/gesture-stage";
import { dragTrace, TRACKPAD_120, withShift } from "../../gesture-kit/gesture-trace";
import { readHexBoardPose } from "../../gesture-kit/map-pose";
import { returnsToStart } from "../../gesture-kit/run-relations";
import { pointsOnPrisms, prismAt, type Face, type Point } from "../../../helpers/map-motion/hex-board-judge";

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

/** Clicks three tops and three walls with the mouse; each must choose the prism the last frame drew on top there. */
async function clickPass(page: Page, seed: number): Promise<string[]> {
  const canvas = page.getByTestId("hex-board-map").locator("canvas");
  const box = (await canvas.boundingBox())!;
  const onCanvas = (p: Point) =>
    page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName === "CANVAS", [box.x + p[0], box.y + p[1]] as Point);
  const points = await pointsOnPrisms(await faces(page), seed, 3, onCanvas);
  expect(points).toHaveLength(6);

  const focus = async () => (JSON.parse((await canvas.getAttribute("data-frame")) ?? "{}") as { focus: string | null }).focus;
  const misses: string[] = [];
  for (const p of points) {
    const expected = prismAt(p, await faces(page));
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

// Every frame of a tilt and a pan, the far band's clicks and the board at rest are judged in
// `src/widgets/ontology-map/ui/hex-motion/tilt-and-pick.test.tsx`.
test("a mouse tilts the hex board by chip and Shift-drag, and a click picks the prism drawn under it", async ({ page }) => {
  test.setTimeout(300_000);
  await page.clock.install();
  await openBoard(page, { reduced: true, relief: false, pick: "hex" });
  const map = page.getByTestId("hex-board-map");
  await still(page);
  await expect(map).toHaveAttribute("data-hex-relief", "off");
  await expect(map).toHaveAttribute("data-hex-relief-pitch", "0.000");

  await page.getByTestId("hex-board-relief").click();
  await expect(map).toHaveAttribute("data-hex-relief-pitch", "0.750");
  await expect(map).toHaveAttribute("data-hex-relief", "on");
  await expect(page.getByTestId("hex-board-relief")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("hex-board-relief-legend")).toHaveText(LEGEND);
  expect(await page.evaluate(() => localStorage.getItem("atlas.appearance.hex-relief"))).toBe("on");
  await still(page);

  expect(await clickPass(page, 20261003), "clicks that picked a prism other than the one drawn under them").toEqual([]);

  const box = (await map.locator("canvas").boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const stage = await takeMapStage(page, readHexBoardPose);
  const tilt = (y: number) => stage.play(withShift(dragTrace(centre, [{ x: 0, y }], TRACKPAD_120)));
  const down = await tilt(200);
  expect(hexTiltProblems(down, 0)).toEqual([]);
  await expect(map).toHaveAttribute("data-hex-relief", "off");
  const up = await tilt(-200);
  expect(hexTiltProblems(up, 0.75)).toEqual([]);
  await expect(map).toHaveAttribute("data-hex-relief", "on");
  expect(returnsToStart([down, up], ["x", "y", "scale", "pitch"])).toEqual([]);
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
