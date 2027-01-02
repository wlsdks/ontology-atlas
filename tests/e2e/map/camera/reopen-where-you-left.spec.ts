import { expect, test, type Page } from "@playwright/test";

import {
  chooseDesktopFolder,
  DESKTOP_VAULT_ROOT,
  installDesktopRailRuntime,
  lastPlaceWrites,
  mountDesktopVault,
  releaseDesktopReads,
  seedKnownDesktopFolders,
  type LastPlaceRecordShape,
} from "../../desktop-rail-arrival-harness";
import { waitForDomeEntered, waitForMapStill } from "../../settle";
import { storefrontSampleFiles } from "../storefront-sample-files";

/**
 * The app reopens a folder where the person left its map: the place on the address and the camera
 * of the view drawn (`docs/specs/2026-12-21-reopen-where-you-left.md`, criteria 3-7). A load of the
 * bare `/en/` stands in for a restart: the run's memory is gone, and the faked runtime reads back
 * what the page wrote to `last-places.json`.
 */

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const BARE = "/en/?e2e=1&guides=off";
const MAP_CANVAS = '[data-testid="ontology-map-canvas"]';
const HEX_CANVAS = '[data-testid="hex-board-map"] canvas';
type View = "flat" | "hex" | "neural";

/** One frame as drawn: the flat or Neural camera (with the dome's pose once it is up), or the Hex board's. */
type Frame =
  | { kind: "map"; x: number; y: number; scale: number; yaw: number | null; pitch: number | null }
  | { kind: "hex"; ox: number; oy: number; R: number; cx: number; cy: number };

/**
 * Records every frame from the first one that draws the folder: `__frames` in the page. Before the
 * map has concepts on screen there is nothing to see, so nothing to compare.
 */
function recordFrames(): void {
  const frames: unknown[] = [];
  (window as unknown as { __frames: unknown[] }).__frames = frames;
  type Probe = {
    camera: () => { x: number; y: number; scale: number } | null;
    nodes: () => { hidden: boolean }[];
    dome: () => { active: boolean; yaw: number; pitch: number } | null;
  };
  type HexProbe = { frame: () => { offset: [number, number]; cellPx: number } | null };
  const tick = () => {
    const w = window as unknown as { __atlasMap?: Probe; __atlasHexBoard?: HexProbe };
    const hex = w.__atlasHexBoard?.frame();
    const room = document.querySelector("[data-hex-room]")?.getAttribute("data-hex-room");
    if (hex && room) {
      const [x, y, width, height] = room.split(",").map(Number);
      frames.push({ kind: "hex", ox: hex.offset[0], oy: hex.offset[1], R: hex.cellPx, cx: x! + width! / 2, cy: y! + height! / 2 });
    } else if (w.__atlasMap) {
      const camera = w.__atlasMap.camera();
      if (camera && (frames.length > 0 || w.__atlasMap.nodes().some((node) => !node.hidden))) {
        const dome = w.__atlasMap.dome();
        const pose = dome?.active ? { yaw: dome.yaw, pitch: dome.pitch } : { yaw: null, pitch: null };
        frames.push({ kind: "map", x: camera.x, y: camera.y, scale: camera.scale, ...pose });
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const framesOf = (page: Page) => page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames.slice());
const recordOf = async (page: Page): Promise<LastPlaceRecordShape | null> => {
  const writes = await lastPlaceWrites(page);
  return writes.at(-1)?.record ?? null;
};
const search = (page: Page) => new URL(page.url()).searchParams;

/** The view the next load draws, as the person's preference keeps it. */
async function preferView(page: Page, view: View): Promise<void> {
  await page.addInitScript((wanted: View) => {
    window.localStorage.setItem("atlas.appearance.hex-board", wanted === "hex" ? "on" : "off");
    window.localStorage.setItem("atlas.appearance.view3d", wanted === "neural" ? "on" : "off");
    // Neural is the 3D flag with its arrangement (`map-view-preferences.ts`).
    if (wanted === "neural") window.localStorage.setItem("atlas.appearance.map-arrangement", "coupling");
    else window.localStorage.removeItem("atlas.appearance.map-arrangement");
  }, view);
}

async function setUp(page: Page, view: View, lastPlaces?: Record<string, unknown>): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 860 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true, lastPlaces });
  await preferView(page, view);
  await page.addInitScript(recordFrames);
}

/** The map of `view` drawn and at rest. */
async function mapAtRest(page: Page, view: View): Promise<void> {
  if (view === "hex") {
    await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true", { timeout: 60_000 });
    return;
  }
  await expect.poll(() => page.evaluate(() => (window as unknown as { __frames: unknown[] }).__frames.length), { timeout: 60_000 }).toBeGreaterThan(0);
  if (view === "neural") await waitForDomeEntered(page, 60_000);
  await waitForMapStill(page, { what: "camera" });
}

/** A point on the canvas no concept or tile covers, nearest its middle. */
async function bareGround(page: Page, view: View): Promise<{ x: number; y: number }> {
  // A concept still on its way would stand under the press, and be dragged in place of the map.
  if (view === "flat") await waitForMapStill(page);
  const point = await page.evaluate(
    ({ selector, hex }) => {
      const canvas = document.querySelector(selector)!;
      const box = canvas.getBoundingClientRect();
      const taken = (x: number, y: number) => {
        if (document.elementFromPoint(box.left + x, box.top + y) !== canvas) return true;
        if (hex) {
          return [...document.querySelectorAll<HTMLElement>("[data-hex-id][data-mark]")].some((el) => {
            const [mx, my, r] = el.dataset.mark!.split(",").map(Number);
            return Math.hypot(mx! - x, my! - y) < r! * 1.3;
          });
        }
        const map = (window as unknown as { __atlasMap: { nodes: () => { x: number; y: number; radius: number; hidden: boolean }[]; nodeAt: (x: number, y: number) => unknown; dome: () => { grip: { x: number; y: number; halfWidth: number; halfHeight: number } | null } | null } }).__atlasMap;
        const grip = map.dome()?.grip;
        if (grip && ((x - grip.x) / grip.halfWidth) ** 2 + ((y - grip.y) / grip.halfHeight) ** 2 < 1.2) return true;
        return map.nodeAt(x, y) !== null || map.nodes().some((node) => !node.hidden && Math.hypot(node.x - x, node.y - y) < node.radius + 14);
      };
      const points: { x: number; y: number }[] = [];
      for (let y = 60; y < box.height - 60; y += 12) for (let x = 60; x < box.width - 60; x += 12) if (!taken(x, y)) points.push({ x, y });
      points.sort((a, b) => Math.hypot(a.x - box.width / 2, a.y - box.height / 2) - Math.hypot(b.x - box.width / 2, b.y - box.height / 2));
      return points[0] ? { x: box.left + points[0].x, y: box.top + points[0].y } : null;
    },
    { selector: view === "hex" ? HEX_CANVAS : MAP_CANVAS, hex: view === "hex" },
  );
  expect(point, "no bare ground to press").not.toBeNull();
  return point!;
}

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1) await page.mouse.move(from.x + (by.x * step) / 12, from.y + (by.y * step) / 12);
  await page.mouse.up();
}

/** Turns the dome: a drag that starts on it. */
async function turnDome(page: Page): Promise<void> {
  const grip = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    const g = (window as unknown as { __atlasMap: { dome: () => { grip: { x: number; y: number } | null } | null } }).__atlasMap.dome()?.grip;
    return g ? { x: canvas.left + g.x, y: canvas.top + g.y } : null;
  });
  expect(grip, "no dome to turn").not.toBeNull();
  await drag(page, grip!, { x: 90, y: -40 });
}

/**
 * Expands the order domain the way an in-app press does: a new address in this run, which the
 * router takes from the history it listens to. The default Flat map (the dial) draws no chip a
 * single press opens, so the address change is the press's effect without its pixel hunt.
 */
async function expandOrder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const url = new URL(location.href);
    url.searchParams.set("open", "domain:order");
    history.pushState(history.state, "", url);
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  });
  await expect.poll(() => search(page).get("open") ?? "", { timeout: 10_000 }).toContain("domain:order");
}

/** Selects a drawn domain by clicking it, as a person does; returns its id. */
async function clickADomain(page: Page): Promise<string> {
  // An expansion moves every dot: a place read before it ends is not where the press lands.
  await waitForMapStill(page);
  const target = await page.evaluate(() => {
    const box = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    const nodes = (window as unknown as { __atlasMap: { nodes: () => { id: string; kind: string; x: number; y: number; hidden: boolean }[] } }).__atlasMap.nodes();
    const node = nodes.find((n) => n.kind === "domain" && !n.hidden && n.x > 80 && n.y > 80 && n.x < box.width - 80 && n.y < box.height - 80);
    return node ? { id: node.id, x: box.left + node.x, y: box.top + node.y } : null;
  });
  expect(target, "no domain drawn to click").not.toBeNull();
  await page.mouse.click(target!.x, target!.y);
  await expect.poll(() => search(page).get("p"), { timeout: 10_000 }).toBe(target!.id);
  return target!.id;
}

/** Within criterion 3's tolerance of the stored camera: 2 CSS px on each axis, 1% of scale, 0.01 rad. */
function frameProblems(frame: Frame, record: LastPlaceRecordShape, view: View): string[] {
  const problems: string[] = [];
  if (view === "hex") {
    const kept = record.cameras.hex!;
    if (frame.kind !== "hex") return ["a flat frame drawn in Hex"];
    const dx = frame.ox + kept.bx * frame.R - frame.cx;
    const dy = frame.oy + kept.by * frame.R - frame.cy;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) problems.push(`the kept board point is ${dx.toFixed(1)}, ${dy.toFixed(1)} px off the room's centre`);
    return problems;
  }
  const kept = view === "neural" ? record.cameras.neural! : record.cameras.flat!;
  if (frame.kind !== "map") return ["a Hex frame drawn on the map"];
  const dx = (frame.x - kept.x) * frame.scale;
  const dy = (frame.y - kept.y) * frame.scale;
  if (Math.abs(dx) > 2 || Math.abs(dy) > 2) problems.push(`centre ${dx.toFixed(1)}, ${dy.toFixed(1)} px off`);
  if (Math.abs(frame.scale / kept.scale - 1) > 0.01) problems.push(`scale ${frame.scale} against ${kept.scale}`);
  if (view === "neural" && frame.yaw !== null) {
    const neural = record.cameras.neural!;
    if (Math.abs(frame.yaw - neural.yaw) > 0.01) problems.push(`yaw ${frame.yaw} against ${neural.yaw}`);
    if (Math.abs(frame.pitch! - neural.pitch) > 0.01) problems.push(`pitch ${frame.pitch} against ${neural.pitch}`);
  }
  return problems;
}

for (const view of ["flat", "hex", "neural"] as const) {
  test(`${view}: a restart opens the same expanded parent and camera from the first frame, and Fit then a restart opens the usual framing`, async ({ page }) => {
    test.setTimeout(240_000);
    await setUp(page, "flat");
    await mountDesktopVault(page, "en");
    await page.goto(BARE);
    await mapAtRest(page, "flat");
    await expandOrder(page);
    await waitForMapStill(page, { what: "camera" });

    // The person's view, at its usual framing with the parent open: a fresh load, as Fit's next launch is.
    if (view !== "flat") await preferView(page, view);
    await page.goto(BARE);
    await mapAtRest(page, view);
    expect(search(page).get("open") ?? "", "the expanded parent came back").toContain("domain:order");
    const usual = (await framesOf(page)).at(-1)!;

    // Drag, zoom (and turn the dome), then wait out the write.
    const canvas = view === "hex" ? HEX_CANVAS : MAP_CANVAS;
    if (view === "neural") await turnDome(page);
    await drag(page, await bareGround(page, view), { x: 140, y: 70 });
    const box = (await page.locator(canvas).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.5);
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => Boolean((await recordOf(page))?.cameras[view]), { timeout: 10_000 }).toBe(true);
    // measurement window: criterion 3 waits 200 ms after the gesture, past the 150 ms write rule.
    await page.waitForTimeout(200);
    if (view !== "hex") await waitForMapStill(page, { what: view === "neural" ? "dome" : "camera" });
    const stored = (await recordOf(page))!;
    expect(stored.place.open ?? "", "the stored place keeps the expanded parent").toContain("domain:order");

    await page.goto(BARE);
    await mapAtRest(page, view);
    expect(search(page).get("open") ?? "", "the parent is still expanded after the restart").toContain("domain:order");
    const frames = await framesOf(page);
    expect(frames.length, "frames were drawn").toBeGreaterThan(0);
    if (view === "neural") expect(frames.some((frame) => frame.kind === "map" && frame.yaw !== null), "the dome drew").toBe(true);
    const off = frames.flatMap((frame, at) => frameProblems(frame, stored, view).map((problem) => `frame ${at}: ${problem}`));
    expect(off, "every frame from the first stands on the stored camera").toEqual([]);

    // Fit, then a restart: the view's usual framing.
    await page.getByTestId("topology-fit-control").click();
    await expect.poll(async () => (await recordOf(page))?.cameras[view] ?? null, { timeout: 10_000 }).toBeNull();
    await page.goto(BARE);
    await mapAtRest(page, view);
    const again = (await framesOf(page)).at(-1)!;
    if (view === "hex") {
      expect(again.kind === "hex" && usual.kind === "hex" && Math.abs(again.ox - usual.ox) <= 2 && Math.abs(again.oy - usual.oy) <= 2 && Math.abs(again.R / usual.R - 1) <= 0.01, "Hex opens at rest").toBe(true);
    } else {
      expect(again.kind === "map" && usual.kind === "map", "the map drew").toBe(true);
      if (again.kind === "map" && usual.kind === "map") {
        expect(Math.abs((again.x - usual.x) * again.scale), "centre x at the usual framing").toBeLessThanOrEqual(2);
        expect(Math.abs((again.y - usual.y) * again.scale), "centre y at the usual framing").toBeLessThanOrEqual(2);
        expect(Math.abs(again.scale / usual.scale - 1), "scale at the usual framing").toBeLessThanOrEqual(0.01);
      }
    }
  });
}

/** A stored record for the default folder, as Rust keeps it. */
function stored(place: Record<string, string>, cameras: LastPlaceRecordShape["cameras"] = {}): Record<string, unknown> {
  return { [DESKTOP_VAULT_ROOT]: { v: 1, savedAt: Date.now(), place, cameras } };
}

/** Every address the page commits, in order (`__committed`), so an early stored key cannot hide. */
async function recordAddresses(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const committed: string[] = [location.href];
    (window as unknown as { __committed: string[] }).__committed = committed;
    for (const name of ["pushState", "replaceState"] as const) {
      const original = history[name].bind(history);
      history[name] = (data: unknown, unused: string, url?: string | URL | null) => {
        if (url != null) committed.push(new URL(url, location.href).href);
        return original(data, unused, url);
      };
    }
  });
}
const committedAddresses = (page: Page) => page.evaluate(() => (window as unknown as { __committed: string[] }).__committed.slice());

test("a folder still being read commits no stored key, and its place applies once it is read", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1400, height: 860 });
  const files = storefrontSampleFiles();
  await installDesktopRailRuntime(page, files, undefined, {
    replaceFixture: true,
    lastPlaces: stored({ p: "capability:cart", open: "domain:order" }),
  });
  await mountDesktopVault(page, "en");
  // The relaunch: every note's read held, so the folder is open and granted but not yet read.
  await page.addInitScript((paths: string[]) => (window as unknown as { __holdReads: (held: string[]) => void }).__holdReads(paths), Object.keys(files));
  await recordAddresses(page);
  await page.goto(BARE);
  await expect(page.getByTestId("vault-route-identity-pending").or(page.getByTestId("root-entry-neutral-frame")).first()).toBeVisible({ timeout: 30_000 });
  // measurement window: the held folder has had time to commit a stored key, were it to.
  await page.waitForTimeout(1_500);
  const early = (await committedAddresses(page)).filter((href) => ["p", "open"].some((key) => new URL(href).searchParams.has(key)));
  expect(early, "no address carried a stored key while the folder was being read").toEqual([]);
  await releaseDesktopReads(page);
  await expect.poll(() => search(page).get("p"), { timeout: 60_000 }).toBe("capability:cart");
  expect(search(page).get("open"), "the whole place applies once the folder is read").toBe("domain:order");
});

test("with two folders the launch asks first, and the chosen folder's place applies only after the choice", async ({ page }) => {
  test.setTimeout(180_000);
  const other = "/Users/probe/other-vault";
  await page.setViewportSize({ width: 1400, height: 860 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, {
    replaceFixture: true,
    folders: { [DESKTOP_VAULT_ROOT]: storefrontSampleFiles(), [other]: storefrontSampleFiles() },
    lastPlaces: stored({ p: "capability:cart" }),
  });
  await seedKnownDesktopFolders(page, [
    { path: DESKTOP_VAULT_ROOT, hoursAgo: 1 },
    { path: other, hoursAgo: 2 },
  ]);
  await recordAddresses(page);
  await page.goto(BARE);
  const rows = page.getByTestId("recent-vault-row");
  await expect(rows).toHaveCount(2, { timeout: 60_000 });
  expect(search(page).get("p"), "the chooser's address stays bare").toBeNull();
  expect((await committedAddresses(page)).some((href) => new URL(href).searchParams.has("p")), "no stored key before the choice").toBe(false);
  await rows.filter({ hasText: "atlas-vault" }).getByTestId("recent-vault-open").click();
  await expect.poll(() => search(page).get("p"), { timeout: 60_000 }).toBe("capability:cart");
});

test("a stored selection opens framed, Escape returns to the stored free camera, and an explicit address wins", async ({ page }) => {
  test.setTimeout(180_000);
  await setUp(page, "flat");
  await mountDesktopVault(page, "en");
  await page.goto(BARE);
  await mapAtRest(page, "flat");
  // A free camera of the person's own, then a selection: both kept.
  await drag(page, await bareGround(page, "flat"), { x: 120, y: 60 });
  await expect.poll(async () => Boolean((await recordOf(page))?.cameras.flat), { timeout: 10_000 }).toBe(true);
  await waitForMapStill(page, { what: "camera" });
  await expandOrder(page);
  const chosen = await clickADomain(page);
  await expect.poll(async () => (await recordOf(page))?.place.p ?? null, { timeout: 10_000 }).toBe(chosen);
  const record = (await recordOf(page))!;
  expect(record.place.open ?? "", "the stored place holds an expanded parent for the explicit address to leave out").toContain("domain:order");

  await page.goto(BARE);
  await expect.poll(() => search(page).get("p"), { timeout: 60_000 }).toBe(chosen);
  await expect(page.getByTestId("map-detail-panel")).toBeVisible({ timeout: 30_000 });
  // The panel can stand before the map is laid out.
  await mapAtRest(page, "flat");
  await page.locator(MAP_CANVAS).focus();
  await page.keyboard.press("Escape");
  await expect.poll(() => search(page).get("p"), { timeout: 10_000 }).toBeNull();
  await waitForMapStill(page, { what: "camera" });
  const back = (await framesOf(page)).at(-1)!;
  expect(frameProblems(back, record, "flat"), "Escape returns to the stored free camera").toEqual([]);

  await page.goto("/en/?e2e=1&guides=off&p=capability%3Acheckout");
  await expect.poll(() => search(page).get("p"), { timeout: 60_000 }).toBe("capability:checkout");
  await mapAtRest(page, "flat");
  expect(search(page).get("open"), "no stored key joins an explicit address").toBeNull();
});

test("a stored place that lost a concept drops only what is gone, without a toast, and a camera off the world is rescued", async ({ page }) => {
  test.setTimeout(180_000);
  await setUp(page, "flat");
  await mountDesktopVault(page, "en");
  // Rust's file, as a relaunch reads it: a selection, an open entry and a realm the folder no longer holds.
  await page.evaluate((record) => window.sessionStorage.setItem("__desktopFake:lastPlaces", JSON.stringify(record)), stored(
    { p: "capability:gone-away", open: "domain:order,domain:gone-away", realm: "domain:gone-away", lens: "workarounds" },
    { flat: { x: 900_000, y: -900_000, scale: 1 } },
  ));
  await page.goto(BARE);
  await mapAtRest(page, "flat");
  await expect.poll(() => search(page).get("realm"), { timeout: 30_000 }).toBeNull();
  await expect.poll(() => search(page).get("p"), { timeout: 30_000 }).toBeNull();
  expect(search(page).get("open"), "the open entry still in the folder stays").toBe("domain:order");
  expect(search(page).get("lens"), "the lens applies").toBe("workarounds");
  await expect(page.getByText(/Concept not found/)).toHaveCount(0);
  const onScreen = await page.evaluate(() => {
    const box = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    return (window as unknown as { __atlasMap: { nodes: () => { x: number; y: number; hidden: boolean }[] } }).__atlasMap
      .nodes()
      .filter((node) => !node.hidden && node.x >= 0 && node.y >= 0 && node.x <= box.width && node.y <= box.height).length;
  });
  expect(onScreen, "at least one concept is on screen").toBeGreaterThan(0);
});

test("a wheel gesture sends one write within 150 ms and a frame of its end, with the camera target; a selection sends one within the same 150 ms", async ({ page }) => {
  test.setTimeout(120_000);
  await setUp(page, "flat");
  await mountDesktopVault(page, "en");
  await page.goto(BARE);
  await mapAtRest(page, "flat");
  const box = (await page.locator(MAP_CANVAS).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const before = (await lastPlaceWrites(page)).length;
  // The rule's time runs on the frames the machine gives: how late they came between two moments is
  // the machine's share, and on an idle one it is nothing.
  await page.evaluate(() => {
    const w = window as unknown as { __frameTimes: number[] };
    w.__frameTimes = [performance.now()];
    const tick = () => {
      w.__frameTimes.push(performance.now());
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const lateFrames = async (from: number, to: number) => {
    const times = await page.evaluate(() => (window as unknown as { __frameTimes: number[] }).__frameTimes);
    return times.reduce((late, time, index) => (index > 0 && time > from && times[index - 1]! < to ? late + Math.max(0, time - times[index - 1]! - 17) : late), 0);
  };
  // Sent from inside the page: on a busy machine four round trips can lie more than 150 ms apart,
  // and a wheel that rested that long is rightly two gestures.
  const lastInput = await page.locator(MAP_CANVAS).evaluate((canvas) => {
    const area = canvas.getBoundingClientRect();
    const at = { clientX: area.left + area.width / 2, clientY: area.top + area.height / 2 };
    for (let notch = 0; notch < 4; notch += 1) canvas.dispatchEvent(new WheelEvent("wheel", { ...at, deltaY: -60, bubbles: true, cancelable: true }));
    return performance.now();
  });
  const target = await page.evaluate(() => (window as unknown as { __atlasMap: { cameraTarget: () => { x: number; y: number; scale: number } } }).__atlasMap.cameraTarget());
  await expect.poll(async () => (await lastPlaceWrites(page)).length, { timeout: 5_000 }).toBe(before + 1);
  // measurement window: "exactly one write" needs a span after the first in which a second could land.
  await page.waitForTimeout(300);
  const writes = (await lastPlaceWrites(page)).slice(before);
  expect(writes, "exactly one write for the gesture").toHaveLength(1);
  expect(writes[0]!.at - lastInput, "the write leaves 150 ms after the last input, within a frame").toBeLessThanOrEqual(150 + 17 + (await lateFrames(lastInput, writes[0]!.at)));
  expect(writes[0]!.record.cameras.flat, "it carries the camera target").toEqual(target);

  await waitForMapStill(page, { what: "camera" });
  // The time of the address's last change: a selection can expand its parents a moment later.
  await page.evaluate(() => {
    const w = window as unknown as { __addressAt: number };
    let href = location.href;
    const watch = () => {
      if (location.href !== href) {
        href = location.href;
        w.__addressAt = performance.now();
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  const chosen = await clickADomain(page);
  await expect.poll(async () => (await lastPlaceWrites(page)).length, { timeout: 5_000 }).toBe(before + 2);
  // measurement window: "one write" needs a span after it in which a second could land.
  await page.waitForTimeout(300);
  const writes2 = (await lastPlaceWrites(page)).slice(before + 1);
  expect(writes2, "one write for the selection and what it expands").toHaveLength(1);
  expect(writes2[0]!.record.place.p).toBe(chosen);
  const addressAt = await page.evaluate(() => (window as unknown as { __addressAt: number }).__addressAt);
  expect(writes2[0]!.at - addressAt, "a selection is sent within the write rule's rest of its last change").toBeLessThanOrEqual(150 + 17 + (await lateFrames(addressAt, writes2[0]!.at)));
});

/** A second folder of three concepts none of the sample's ids name. */
const SECOND_ROOT = "/Users/probe/second-folder";
const SECOND_FOLDER = {
  "second.md": "---\nuid: 20000000-0000-4000-8000-000000000001\nkind: project\nslug: second\ntitle: Second Folder Project\ncontains: [domains/ledger]\n---\n\n# Second Folder Project\n",
  "domains/ledger.md": "---\nuid: 20000000-0000-4000-8000-000000000002\nkind: domain\nslug: domains/ledger\ntitle: Ledger\ncapabilities: [capabilities/post-entry]\n---\n\n# Ledger\n",
  "capabilities/post-entry.md": "---\nuid: 20000000-0000-4000-8000-000000000003\nkind: capability\nslug: capabilities/post-entry\ntitle: Post Entry\ndomain: domains/ledger\n---\n\n# Post Entry\n",
};

test("a switch opens the next folder at its own place: none of the last folder's keys stay, toast, or are stored as its", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1400, height: 860 });
  const secondRecord = { v: 1, savedAt: Date.now(), place: { open: "domain:ledger" }, cameras: {} };
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, {
    replaceFixture: true,
    folders: { [DESKTOP_VAULT_ROOT]: storefrontSampleFiles(), [SECOND_ROOT]: SECOND_FOLDER },
    lastPlaces: { [SECOND_ROOT]: secondRecord },
  });
  await preferView(page, "flat");
  await page.addInitScript(recordFrames);
  await mountDesktopVault(page, "en");
  await page.goto(BARE);
  await mapAtRest(page, "flat");
  await expandOrder(page);
  const chosen = await clickADomain(page);
  await expect.poll(async () => (await recordOf(page))?.place.p ?? null, { timeout: 10_000 }).toBe(chosen);

  await chooseDesktopFolder(page, SECOND_ROOT);
  await page.getByTestId("vault-switch-chip").click();
  await page.getByTestId("vault-switch-pick-other").click();
  await expect(page.getByTestId("vault-switch-chip")).toContainText("second-folder", { timeout: 30_000 });
  await expect.poll(() => search(page).get("open"), { timeout: 30_000 }).toBe("domain:ledger");
  expect(search(page).get("p"), "the last folder's selection left with it").toBeNull();
  await mapAtRest(page, "flat");
  // A move in the second folder is stored as its own.
  await drag(page, await bareGround(page, "flat"), { x: 80, y: 40 });
  await expect.poll(async () => (await lastPlaceWrites(page)).some((write) => write.rootPath === SECOND_ROOT), { timeout: 10_000 }).toBe(true);
  await expect(page.getByText(/Concept not found/)).toHaveCount(0);
  const leaked = (await lastPlaceWrites(page))
    .filter((write) => write.rootPath === SECOND_ROOT)
    .filter((write) => write.record.place.p === chosen || (write.record.place.open ?? "").includes("domain:order"));
  expect(leaked, "no write stores the first folder's keys as the second's").toEqual([]);

  await chooseDesktopFolder(page, DESKTOP_VAULT_ROOT);
  await page.getByTestId("vault-switch-chip").click();
  await page.getByTestId("vault-switch-pick-other").click();
  await expect(page.getByTestId("vault-switch-chip")).not.toContainText("second-folder", { timeout: 30_000 });
  await expect.poll(() => search(page).get("p"), { message: "the first folder opens on the concept chosen in it", timeout: 30_000 }).toBe(chosen);
  await expect(page.getByText(/Concept not found/)).toHaveCount(0);
});

test("from the menu's Map, a switch and a switch back each open the folder where it was left, whatever screen it was made on", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1400, height: 860 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, {
    replaceFixture: true,
    folders: { [DESKTOP_VAULT_ROOT]: storefrontSampleFiles(), [SECOND_ROOT]: SECOND_FOLDER },
  });
  await preferView(page, "hex");
  await mountDesktopVault(page, "en");
  const map = page.getByTestId("app-nav-rail-item-map");
  const elsewhere = page.getByTestId("app-nav-rail-item-changes");
  const open = async (root: string, name: string) => {
    await chooseDesktopFolder(page, root);
    await page.getByTestId("vault-switch-chip").click();
    await page.getByTestId("vault-switch-pick-other").click();
    await expect(page.getByTestId("vault-switch-chip")).toContainText(name, { timeout: 30_000 });
  };
  await elsewhere.click();
  await map.click();
  await expect(page).toHaveURL(/\/topology\//);
  await page.getByTestId("topology-index-row").nth(1).click();
  await expect.poll(() => search(page).get("p"), { timeout: 15_000 }).not.toBeNull();
  const chosen = search(page).get("p");

  await open(SECOND_ROOT, "second-folder");
  await expect.poll(() => search(page).get("p"), { timeout: 30_000 }).toBeNull();
  await page.getByTestId("topology-index-row").first().click();
  await expect.poll(() => search(page).get("p"), { timeout: 15_000 }).not.toBeNull();
  const second = search(page).get("p");
  await elsewhere.click();
  await open(DESKTOP_VAULT_ROOT, "atlas");
  await map.click();
  await expect.poll(() => search(page).get("p"), { message: "the first folder's concept", timeout: 30_000 }).toBe(chosen);

  await open(SECOND_ROOT, "second-folder");
  await expect.poll(() => search(page).get("p"), { message: "the second folder's concept", timeout: 30_000 }).toBe(second);
  await expect(page.getByText(/Concept not found/)).toHaveCount(0);
});
