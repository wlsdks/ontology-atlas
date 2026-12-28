import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { atlasSampleFiles, installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { openBusyHubs, openDogfoodFlat, pressAt, readDial } from "./domain-star";

/**
 * Records what the simulated map (`tests/helpers/map-motion/simulated-map.tsx`) cannot compute
 * outside a browser: how wide the app's own font sets a text, and where the chrome stands round the
 * map at the window sizes the motion is judged at. The record goes stale when the font, the map's type
 * weights or anything that takes room from the map changes: the rail's width, the status bar, the
 * sheet's gap, the toolbar, INDEX, the key or the chat. `map-flat-graph-star-motion.spec.ts` then
 * fails before it judges a motion and prints `RECORD_SURROUNDINGS`, the command that records it again.
 *
 * Without `RECORD_MAP_SURROUNDINGS` it skips.
 */
const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/map-vault");
const FLAT_CHROME = path.join(FIXTURES, "flat-map-chrome.json");
/** Large enough that the canvas's rounding of a width is far below a thousandth of the text size. */
const MEASURED_AT_PX = 1000;
/** A kerning step below this many thousandths of the text size moves a 13 px name by under 0.02 px. */
const LEAST_KERN = 2;
const SETTLE_LIMIT_MS = 180_000;

type Measured = { font: string; text: string; width: number };

/** Keeps every text the page measures, with the font it was measured in. */
const keepMeasures = (page: Page) => page.addInitScript(() => {
  const kept = new Map<string, Measured>();
  (window as unknown as { __measured: Map<string, Measured> }).__measured = kept;
  const measure = CanvasRenderingContext2D.prototype.measureText;
  CanvasRenderingContext2D.prototype.measureText = function measureKept(text: string) {
    const metrics = measure.call(this, text);
    kept.set(`${this.font}\0${text}`, { font: this.font, text, width: metrics.width });
    return metrics;
  };
});

/** Each weight's advances and kerning steps, in thousandths of the text size, and the texts the page measured. */
const readWidths = (page: Page) => page.evaluate(({ atPx, leastKern }) => {
  const kept = [...(window as unknown as { __measured: Map<string, Measured> }).__measured.values()].filter((m) => m.text.length > 1 && /Pretendard/i.test(m.font));
  const split = (font: string) => /^(?:(\d+|bold) )?([\d.]+)px (.+)$/.exec(font)!;
  const weights = [...new Set(kept.map((m) => split(m.font)[1] ?? "400"))].sort();
  const family = split(kept[0]!.font)[3]!;
  const letters = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ..."·…–—’“”←→↑↓▲"];
  const ctx = document.createElement("canvas").getContext("2d")!;
  const byWeight = Object.fromEntries(weights.map((weight) => {
    ctx.font = `${weight} ${atPx}px ${family}`;
    const advance = Object.fromEntries(letters.map((ch) => [ch, Math.round(ctx.measureText(ch).width * 10) / 10]));
    const kern: Record<string, number> = {};
    for (const a of letters) for (const b of letters) {
      const step = Math.round(ctx.measureText(a + b).width - ctx.measureText(a).width - ctx.measureText(b).width);
      if (Math.abs(step) >= leastKern) kern[a + b] = step;
    }
    return [weight === "bold" ? "700" : weight, { advance, kern }];
  }));
  // Measured again here: the page may have measured an arrow before the font's file for it had come.
  const widthNow = (m: Measured) => {
    ctx.font = m.font;
    return ctx.measureText(m.text).width;
  };
  return { byWeight, kept: kept.map((m) => ({ weight: split(m.font)[1] === "bold" ? "700" : split(m.font)[1] ?? "400", px: Number(split(m.font)[2]), text: m.text, width: widthNow(m) })) };
}, { atPx: MEASURED_AT_PX, leastKern: LEAST_KERN });

/** The chrome the map's camera and names read, in window coordinates, and the lanes the tokens give this window. */
const readChrome = (page: Page, map = "[data-testid=\"ontology-map-canvas\"]") => page.evaluate((selector) => {
  const canvas = document.querySelector(selector)!;
  // The Hex board's own footer is the board's, not the page's: `readHexFooter` records it.
  const footer = document.querySelector("[data-testid=\"hex-board-footer\"]");
  const box = (element: Element) => {
    const b = element.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  };
  const c = box(canvas);
  const over = (b: typeof c) => b.width > 0 && b.height > 0 && b.x < c.x + c.width && b.x + b.width > c.x && b.y < c.y + c.height && b.y + b.height > c.y;
  const shown = (element: Element) => {
    const style = getComputedStyle(element);
    return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) >= 0.05 && !element.closest("[aria-hidden=\"true\"], .sr-only, details:not([open])");
  };
  const roles = ["data-map-fit-obstacle", "data-map-name-obstacle", "data-topology-camera-obstacle", "data-talk-room"] as const;
  const boxes: { roles: Record<string, string>; box: typeof c; takesPointer: boolean; controls: (typeof c)[]; testId: string | null }[] = [];
  for (const element of document.querySelectorAll("body *")) {
    if (element === canvas || element.contains(canvas) || footer?.contains(element) || !shown(element) || !over(box(element))) continue;
    const own = Object.fromEntries(roles.flatMap((role) => (element.hasAttribute(role) ? [[role, element.getAttribute(role)!]] : [])));
    const b = box(element);
    const held = boxes.some((o) => o.box.x <= b.x && o.box.y <= b.y && o.box.x + o.box.width >= b.x + b.width && o.box.y + o.box.height >= b.y + b.height);
    if (Object.keys(own).length === 0 && (held || b.width < 40 || b.height < 40)) continue;
    const controls = own["data-map-name-obstacle"] === "controls"
      ? [...element.querySelectorAll("*")].filter((e) => getComputedStyle(e).pointerEvents !== "none" && getComputedStyle(e.parentElement!).pointerEvents === "none" && shown(e)).map(box).filter(over)
      : [];
    boxes.push({ roles: own, box: b, takesPointer: getComputedStyle(element).pointerEvents !== "none", controls, testId: element.getAttribute("data-testid") });
  }
  const root = getComputedStyle(document.documentElement);
  const lanes = Object.fromEntries(["left", "right", "top", "bottom"].map((side) => [side, Number(root.getPropertyValue(`--map-safe-inset-${side}`))]));
  return { canvas: c, lanes, boxes };
}, map);

/** The chrome with nothing selected, with `domainId` selected and with one of its members. */
async function readStates(page: Page, domainId: string): Promise<Record<string, unknown>> {
  expect(await page.evaluate(() => window.__atlasMap!.selection().nodeId), "nothing is chosen at rest").toBeNull();
  const states: Record<string, unknown> = { rest: await readChrome(page) };
  for (const kind of ["domain", "capability"] as const) {
    const dial = await readDial(page);
    const cluster = dial.clusters.find((c) => c.domainId === domainId)!;
    const disc = dial.discs.find((d) => (kind === "domain" ? d.id === domainId : cluster.capabilityIds.includes(d.id)))!;
    await pressAt(page, disc.id, disc);
    // Beside an open dock no panel mounts, so the chrome is at rest once nothing in it animates.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity));
    states[kind] = await readChrome(page);
  }
  return states;
}

/** Writes one case beside the others of `flat-map-chrome.json`, in the order the windows are listed here. */
function writeChrome(name: string, states: Record<string, unknown>): void {
  const chrome = { ...JSON.parse(readFileSync(FLAT_CHROME, "utf8")), [name]: states };
  writeFileSync(FLAT_CHROME, `${JSON.stringify(chrome, null, 1)}\n`);
}

// Each case opens a page of its own: the app opens a map as it was left, with the concept chosen, the
// conversation and INDEX as they stood, so a second case on one page would record the first one's.
for (const { viewport, dock } of [
  { viewport: { width: 1410, height: 840 }, dock: false },
  { viewport: { width: 1410, height: 840 }, dock: true },
  { viewport: { width: 1280, height: 800 }, dock: false },
  { viewport: { width: 1280, height: 800 }, dock: true },
]) {
  const name = `${viewport.width}x${viewport.height} dock ${dock ? "open" : "closed"}`;
  test(`records the chrome round the Flat map at ${name}`, async ({ page }) => {
    test.skip(!process.env.RECORD_MAP_SURROUNDINGS, "a recorder, run by hand");
    test.setTimeout(SETTLE_LIMIT_MS);
    await openDogfoodFlat(page, viewport, dock);
    writeChrome(name, await readStates(page, "domain:meaning-layer"));
  });
}

test("records how wide the app's font sets a text", async ({ page }) => {
  test.skip(!process.env.RECORD_MAP_SURROUNDINGS, "a recorder, run by hand");
  test.setTimeout(SETTLE_LIMIT_MS);
  await keepMeasures(page);
  await openDogfoodFlat(page, { width: 1280, height: 800 }, false);
  await readStates(page, "domain:meaning-layer");
  const { byWeight, kept } = await readWidths(page);
  // Whole texts as the browser set them, which `text-widths.test.ts` holds the sum of advances to.
  const samples = kept.sort((a, b) => a.text.localeCompare(b.text, "en") || a.px - b.px).map((m) => ({ ...m, width: Math.round(m.width * 1000) / 1000 }));
  writeFileSync(path.join(FIXTURES, "product-text-widths.json"), `${JSON.stringify({ unitsPerSize: MEASURED_AT_PX, byWeight, samples })}\n`);
});

for (const viewport of [{ width: 1512, height: 949 }, { width: 1920, height: 1080 }]) {
  test(`records the chrome round the Flat map of busy hubs at ${viewport.width}`, async ({ page }) => {
    test.skip(!process.env.RECORD_MAP_SURROUNDINGS, "a recorder, run by hand");
    test.setTimeout(SETTLE_LIMIT_MS);
    await openBusyHubs(page, viewport);
    writeChrome(`${viewport.width}x${viewport.height} dock closed`, await readStates(page, "domain:orders"));
  });
}

/** The Hex board's footer and its two rows, the toggles and the legend. */
const readHexFooter = (page: Page) => page.getByTestId("hex-board-footer").evaluate((footer) =>
  [footer, ...footer.children].map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  }));

test("records the chrome round the Hex board", async ({ page }) => {
  test.skip(!process.env.RECORD_MAP_SURROUNDINGS, "a recorder, run by hand");
  test.setTimeout(SETTLE_LIMIT_MS);
  const viewport = { width: 1512, height: 982 };
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    localStorage.setItem("atlas.appearance.hex-board", "on");
    localStorage.setItem("atlas.appearance.hex-relief", "off");
  });
  await page.setViewportSize(viewport);
  await installDesktopRailRuntime(page, atlasSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, "/en/topology/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  const board = page.getByTestId("hex-board-map");
  const still = () => page.waitForFunction(() => document.querySelector("[data-testid=\"hex-board-map\"]")?.getAttribute("data-hex-ready") === "true" && document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity));
  await expect(board).toHaveAttribute("data-hex-relief-pitch", "0.000");
  await still();
  const read = async () => ({ ...(await readChrome(page, "[data-testid=\"hex-board-map\"] canvas")), footer: await readHexFooter(page) });
  const topDown = await read();
  await page.getByTestId("hex-board-relief").click();
  await expect(board).toHaveAttribute("data-hex-relief-pitch", "0.750");
  await still();
  const places = { [`${viewport.width}x${viewport.height}`]: { topDown, relief: await read() } };
  writeFileSync(path.join(FIXTURES, "hex-board-chrome.json"), `${JSON.stringify(places, null, 1)}\n`);
});
