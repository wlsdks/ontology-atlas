import { writeFileSync } from "node:fs";
import path from "node:path";

import { test, type Page } from "@playwright/test";

import { openDogfoodFlat, pressAt, readDial } from "./domain-star";

/**
 * Records what the simulated map (`tests/helpers/map-motion/simulated-map.tsx`) cannot compute
 * outside a browser: how wide the app's own font sets a text, and where the chrome stands round the
 * map at the two window sizes the motion is judged at. Run it again after the font, the map's type
 * weights or the chrome round the map change:
 *
 *   pnpm build:unless-built
 *   PLAYWRIGHT_STATIC=1 PLAYWRIGHT_SURFACE=app PLAYWRIGHT_PROBES=1 RECORD_MAP_SURROUNDINGS=1 pnpm exec playwright test flat-map-surroundings
 *
 * Without `RECORD_MAP_SURROUNDINGS` it skips.
 */
const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/map-vault");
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

/** Each weight's advances and kerning steps, in thousandths of the text size, and some texts as the page measured them. */
const readWidths = (page: Page) => page.evaluate(({ atPx, leastKern }) => {
  const kept = [...(window as unknown as { __measured: Map<string, Measured> }).__measured.values()].filter((m) => m.text.length > 1 && /Pretendard/i.test(m.font));
  const split = (font: string) => /^(?:(\d+|bold) )?([\d.]+)px (.+)$/.exec(font)!;
  const weights = [...new Set(kept.map((m) => split(m.font)[1] ?? "400"))].sort();
  const family = split(kept[0]!.font)[3]!;
  const letters = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ..."·…–—’“”←→↑↓"];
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
  return { byWeight, kept: kept.map((m) => ({ weight: split(m.font)[1] === "bold" ? "700" : split(m.font)[1] ?? "400", px: Number(split(m.font)[2]), text: m.text, width: m.width })) };
}, { atPx: MEASURED_AT_PX, leastKern: LEAST_KERN });

/** The chrome the map's camera and names read, in window coordinates, and the lanes the tokens give this window. */
const readChrome = (page: Page) => page.evaluate(() => {
  const canvas = document.querySelector("[data-testid=\"ontology-map-canvas\"]")!;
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
  const roles = ["data-map-fit-obstacle", "data-map-name-obstacle", "data-topology-camera-obstacle"] as const;
  const boxes: { roles: Record<string, string>; box: typeof c; takesPointer: boolean; controls: (typeof c)[]; testId: string | null }[] = [];
  for (const element of document.querySelectorAll("body *")) {
    if (element === canvas || element.contains(canvas) || !shown(element) || !over(box(element))) continue;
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
});

test("records the app's text widths and the chrome round the Flat map", async ({ page }) => {
  test.skip(!process.env.RECORD_MAP_SURROUNDINGS, "a recorder, run by hand");
  test.setTimeout(SETTLE_LIMIT_MS);
  await keepMeasures(page);
  const chrome: Record<string, Record<string, unknown>> = {};
  let widths: Awaited<ReturnType<typeof readWidths>> | null = null;
  for (const { viewport, dock } of [
    { viewport: { width: 1410, height: 840 }, dock: false },
    { viewport: { width: 1410, height: 840 }, dock: true },
    { viewport: { width: 1280, height: 800 }, dock: false },
    { viewport: { width: 1280, height: 800 }, dock: true },
  ]) {
    await openDogfoodFlat(page, viewport, dock);
    const states: Record<string, unknown> = { rest: await readChrome(page) };
    for (const kind of ["domain", "capability"] as const) {
      const dial = await readDial(page);
      const cluster = dial.clusters.find((c) => c.domainId === "domain:meaning-layer")!;
      const disc = dial.discs.find((d) => (kind === "domain" ? d.id === cluster.domainId : cluster.capabilityIds.includes(d.id)))!;
      await pressAt(page, disc.id, disc);
      // Beside an open dock no panel mounts, so the chrome is at rest once nothing in it animates.
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity));
      states[kind] = await readChrome(page);
    }
    chrome[`${viewport.width}x${viewport.height} dock ${dock ? "open" : "closed"}`] = states;
    if (!dock) widths = await readWidths(page);
  }
  const { byWeight, kept } = widths!;
  // Whole texts as the browser set them, which `text-widths.test.ts` holds the sum of advances to.
  const samples = kept.sort((a, b) => a.text.localeCompare(b.text, "en") || a.px - b.px).map((m) => ({ ...m, width: Math.round(m.width * 1000) / 1000 }));
  writeFileSync(path.join(FIXTURES, "product-text-widths.json"), `${JSON.stringify({ unitsPerSize: MEASURED_AT_PX, byWeight, samples })}\n`);
  writeFileSync(path.join(FIXTURES, "flat-map-chrome.json"), `${JSON.stringify(chrome, null, 1)}\n`);
});
