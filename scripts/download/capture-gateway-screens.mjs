#!/usr/bin/env node
/**
 * Captures the app screens the Overview and the READMEs show, once per locale
 * (`public/gateway/<screen>.<locale>.webp`). A script, not a hand-taken screenshot: these screens
 * exist only inside the desktop app and the Overview promises each picture is a real screen (its
 * hero window, loop and organization row), so the real static export runs in a browser with the
 * Tauri bridge answered by Node against real files: this repository's `docs/ontology`, its harness
 * files (`AGENTS.md`, `.claude/`, `.codex/`) and `git log -- docs/ontology`. Only a small sample
 * library, the project-source binding and one saved automation are added in memory.
 *
 * Nothing is written but the pictures; every path the app sees is under the fake root
 * `/work/ontology-atlas`, so no private path reaches a picture. The pictures are 1336×860 CSS pixels
 * at device scale 2, dark, in the page's own language (the Korean set on `/ko/...`).
 *
 * Usage (against a static export; the dev server's compile waits make captures flaky):
 *
 *   pnpm build
 *   node scripts/web/serve-built-folder.mjs --port=3198 --dir=src-tauri/target/desktop-frontend --fallback=index.html &
 *   pnpm gateway:capture -- --base-url=http://127.0.0.1:3198 [--only=library,hero-window] [--locales=ko,en] [--out=public/gateway]
 *
 * The Overview's pictures (`--only=hero-window,start-map,concept-file,start-path`, ko and en):
 * `hero-window` is the map of this repository in a 1240×664 window with Meaning write safety open,
 * and the same shot cut to its panel for a phone (`hero-window-narrow`); the run fails unless the
 * window holds at least two amber-ringed concepts and the panel's line that the code changed after
 * the document, and unless the phone cut holds the panel's kind line, title, definition, code line
 * and that line whole. `start-map` is the whole map, `concept-file` the concept open as its
 * Markdown, `start-path` the first run's Code door answered with a code folder that has no map
 * yet. `--only=organization-map` shoots the organization row's picture: a crop of the Organization
 * Map of an organization folder, English only, opened with the clock pinned to the crate fixture's
 * day, failing when the open document's mark is not found or falls outside its crop.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { chromium } from "@playwright/test";

import { FAKE_ORGANIZATION_ROOT, REPO } from "./gateway-capture/capture-context.mjs";
import { makeBridge } from "./gateway-capture/native-bridge.mjs";
import {
  checkMark,
  ORGANIZATION_FIXTURE_DAY,
  organizationAnswers,
  organizationFolder,
} from "./gateway-capture/organization-folder.mjs";
import { buildOverlay } from "./gateway-capture/sample-library.mjs";
import { FDE_SCREENS, MAP_SCREEN, NEURAL_SCREEN, selectOnRestingMap } from "./map-screen.mjs";
import { writeWebp } from "./webp.mjs";

const VIEWPORT = { width: 1336, height: 860 };

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((arg) => arg.startsWith("--"))
    .map((arg) => {
      const [key, ...rest] = arg.slice(2).split("=");
      return [key, rest.join("=") || "true"];
    }),
);
const BASE_URL = args["base-url"] ?? "http://127.0.0.1:3198";
const OUT_DIR = path.resolve(REPO, args.out ?? "public/gateway");
/** Where the hero motion's facts go: beside the pictures when `--out` names a scratch folder. */
const MOTION_FACTS_DIR = args.out ? OUT_DIR : path.join(REPO, "src/views/download/model/hero-motion");
const ONLY = args.only ? new Set(args.only.split(",")) : null;
const VERBOSE = args.verbose === "true";

// A UTC day (the capture browser's clock) on which this repository has commits.
const BRIEFING_ANCHOR = "2026-11-10";

/** The organization row's picture in CSS pixels; `ORGANIZATION_PICTURE` in `gateway-screens.ts` draws it. */
const ORGANIZATION_CROP = { width: 630, height: 489 };
/** How far inside the crop the open document's mark must sit, so its whole shape shows. */
const MARK_MARGIN = 24;
const REFUND_THRESHOLD = "organization/decisions/refund-threshold";
/** The hero's concept: its code changed in commits after it was written. */
const CHANGED_CONCEPT = "capability:meaning-write-safety";
const CHANGED_CONCEPT_FILE = "capabilities/meaning-write-safety.md";
/** The hero window, the width the Overview shows it at most (`HERO_PICTURES.window` in `gateway-screens.ts`). */
const HERO_VIEWPORT = { width: 1240, height: 664 };
/** The phone's cut of the hero: the open panel, at 1:1 on a 390px screen. */
const HERO_NARROW = { width: 342, height: 400 };
/** The least amber-ringed concepts the hero window must hold, or its claim shows nothing. */
const HERO_LEAST_MARKS = 2;
/** The code folder the first run's Code door is answered with: code, and no map yet. */
const FAKE_CODE_FOLDER = "/work/checkout-service";
const FAKE_CODE_ENTRIES = [
  { name: ".github", kind: "directory" },
  { name: "src", kind: "directory" },
  { name: "tests", kind: "directory" },
  { name: "README.md", kind: "file" },
  { name: "package.json", kind: "file" },
];

/** A press on empty map at 1100×760 and how far right it pans, measured on the crate fixture. */
const ORGANIZATION_PAN = { from: { x: 300, y: 660 }, byX: 150 };

/**
 * Each screen: where to go and what to wait for before the shutter. `prepare` runs after the
 * route settles and may press what the picture needs (a tab, a row).
 */
const SCREENS = [
  {
    name: "library",
    route: "/library/",
    async prepare(page) {
      await page.getByTestId("library-sources-back").click().catch(() => {});
      await page.waitForTimeout(2500);
    },
  },
  {
    name: "harness",
    route: "/architecture/?view=overview",
    async prepare(page) {
      await page.waitForTimeout(6000);
    },
  },
  {
    name: "projects",
    route: "/project/fallback/?slug=ontology-atlas",
    async prepare(page) {
      await page.waitForTimeout(3000);
    },
  },
  {
    name: "git",
    route: "/git/",
    async prepare(page) {
      await page.waitForTimeout(3000);
    },
  },
  {
    name: "changes",
    route: "/changes/",
    async prepare(page) {
      // The header's vault menu also opens a dialog; the date picker is the period bar's.
      await page.locator('[data-briefing-surface] section button[aria-haspopup="dialog"]').first().click();
      await page.locator("input[type=date]").fill(BRIEFING_ANCHOR);
      await page.keyboard.press("Escape");
      // Closing the dialog returns focus to its button; the picture shows no focus ring.
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(2500);
    },
  },
  {
    // The hero: the map of this repository in the window the Overview shows, the concept list
    // folded, Meaning write safety open, whose panel says its code changed after the document.
    name: "hero-window",
    explicit: true,
    viewport: HERO_VIEWPORT,
    route: "/topology/?e2e=1",
    async prepare(page) {
      await page.waitForFunction(() => (window.__atlasMap?.nodes?.() ?? []).length > 0, undefined, { polling: "raf", timeout: 120_000 });
      const fold = page.getByTestId("topology-index-fold");
      if (await fold.isVisible()) await fold.click();
      await stillMap(page);
      const rest = await heroMarks(page);
      const restShot = await page.screenshot();
      const ringed = await ringedOnPicture(page, restShot, rest.drawn);
      console.log(`hero-motion: ringed on the resting map: ${ringed.map((node) => node.label ?? node.id).join(", ")}`);
      await selectOnRestingMap(page, CHANGED_CONCEPT);
      await page.getByTestId("map-detail-panel-code-changed").waitFor();
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(500);
      const open = await heroMarks(page);
      const checked = await checkHeroWindow(page);
      return { ...checked, motion: { facts: heroMotionFacts(rest, open, ringed), restShot } };
    },
  },
  {
    // The organization row's picture (`organization-map.en.webp`): Refund threshold open on the
    // Organization Map, its Who decides marked Accounts differ. The crop is the window's right part,
    // the panel's quotes whole, and must hold the open document's mark, which a pan brings inside.
    name: "organization-map",
    folder: "organization",
    holdsMark: true,
    locales: ["en"],
    explicit: true,
    viewport: { width: 1100, height: 760 },
    route: "/organization-map/?e2e=1",
    prepare: (page) => openOnOrganizationMap(page, REFUND_THRESHOLD),
    clip: (viewport) => ({ x: viewport.width - ORGANIZATION_CROP.width, y: 0, ...ORGANIZATION_CROP }),
  },
  {
    // Loop row 2: the map of this repository's ontology, which agents drafted, amber where its code moved on.
    name: "start-map",
    explicit: true,
    route: "/topology/?e2e=1",
    async prepare(page) {
      await page.waitForFunction(() => (window.__atlasMap?.nodes?.() ?? []).length > 0, undefined, { polling: "raf", timeout: 120_000 });
      await page.waitForTimeout(4000);
    },
  },
  {
    // Loop row 3: the hero's concept open as its Markdown file, frontmatter and first paragraph.
    name: "concept-file",
    explicit: true,
    route: `/docs/?slug=${encodeURIComponent(CHANGED_CONCEPT_FILE.replace(/\.md$/, ""))}`,
    async prepare(page) {
      // Edit shows the file as it is on disk: its frontmatter, then its text.
      await page.getByTestId("docs-editor-mode").getByRole("tab").nth(1).click({ timeout: 60_000 });
      await page.getByText("kind: capability").first().waitFor();
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(2500);
    },
  },
  {
    // Loop row 4: the first run's Code door, its picker answered with a code folder that has no map
    // yet, so Atlas asks before creating one and shows the full path.
    name: "start-path",
    explicit: true,
    firstRun: true,
    codeFolder: true,
    async prepare(page) {
      await page.getByTestId("first-run-code-project").click();
      // Code first explains what it will do; Continue opens the folder picker.
      await page.getByTestId("code-explainer-continue").click();
      const dialog = page.getByTestId("build-from-code-confirm");
      await dialog.waitFor();
      const path = (await page.getByTestId("build-from-code-path").textContent()) ?? "";
      if (!path.startsWith(FAKE_CODE_FOLDER)) throw new Error(`start-path: the dialog shows ${path}, not a path in ${FAKE_CODE_FOLDER}`);
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(1000);
    },
  },
];

/**
 * Fails the hero unless the window holds at least two amber-ringed concepts and the open panel's
 * line that the code changed after the document; returns the phone's cut, which must hold the
 * panel's kind line, title, definition, code line and that line whole.
 */
async function checkHeroWindow(page) {
  const found = await page.evaluate((viewport) => {
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')?.getBoundingClientRect();
    const panel = document.querySelector('[data-testid="map-detail-panel"]')?.getBoundingClientRect();
    const inside = (node) =>
      canvas && node.x >= canvas.left && node.x <= canvas.left + canvas.width && node.y >= 0 && node.y <= viewport.height &&
      !(panel && node.x >= panel.left && node.x <= panel.right && node.y >= panel.top && node.y <= panel.bottom);
    const marks = (window.__atlasMap?.nodes?.() ?? []).filter((node) => node.stale && !node.hidden && inside(node)).length;
    const rect = (selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
    };
    return {
      marks,
      panel: rect('[data-testid="map-detail-panel"]'),
      parts: {
        kind: rect('[data-testid="map-detail-panel-meta"]'),
        title: rect('[data-testid="map-detail-panel"] h2, [data-testid="map-detail-panel"] [role="heading"]'),
        definition: rect('[data-testid="map-detail-panel-definition"]'),
        code: rect('[data-testid="map-detail-panel-code"]'),
        changed: rect('[data-testid="map-detail-panel-code-changed"]'),
      },
    };
  }, HERO_VIEWPORT);
  if (found.marks < HERO_LEAST_MARKS) throw new Error(`hero-window: ${found.marks} amber-ringed concepts in the window, fewer than ${HERO_LEAST_MARKS}`);
  for (const [part, box] of Object.entries(found.parts)) {
    if (!box) throw new Error(`hero-window: the panel shows no ${part} line`);
    if (box.bottom > HERO_VIEWPORT.height || box.top < 0) throw new Error(`hero-window: the panel's ${part} line is outside the window`);
  }
  const { parts } = found;
  // Centred on the panel's text column: the panel is wider than a phone's cut, its border is not.
  const left = Math.min(...Object.values(parts).map((box) => box.left));
  const right = Math.max(...Object.values(parts).map((box) => box.right));
  const x = Math.round(Math.min(Math.max((left + right) / 2 - HERO_NARROW.width / 2, 0), HERO_VIEWPORT.width - HERO_NARROW.width));
  const y = Math.round(Math.min(Math.max(parts.kind.top - 16, 0), HERO_VIEWPORT.height - HERO_NARROW.height));
  const narrow = { x, y, ...HERO_NARROW };
  for (const [part, box] of Object.entries(parts)) {
    const whole = box.left >= narrow.x && box.right <= narrow.x + narrow.width && box.top >= narrow.y && box.bottom <= narrow.y + narrow.height;
    if (!whole) throw new Error(`hero-window-narrow: the panel's ${part} line ${JSON.stringify(box)} is not whole in ${JSON.stringify(narrow)}`);
  }
  console.log(`hero-window: ${found.marks} amber-ringed concepts; narrow cut ${JSON.stringify(narrow)}`);
  return { crops: [{ file: "hero-window-narrow", clip: narrow }] };
}

/**
 * What the Overview's hero motion needs to move over the two pictures, in window pixels: the
 * amber-ringed concepts and the hero's concept on the resting map, the camera step from the resting
 * map to the open one (one scale and one shift, checked against every ringed concept), what of the
 * resting window stays put while the map moves, and the open panel with its line that the code
 * changed after the document.
 */
function heroMotionFacts(rest, open, ringed) {
  if (!rest.target || !open.target || !open.panel || !open.changed) throw new Error("hero-motion: the concept, its panel or its changed line is missing");
  if (!ringed.some((node) => node.id === CHANGED_CONCEPT)) throw new Error(`hero-motion: ${CHANGED_CONCEPT} wears no amber ring on the resting map`);
  const scale = open.camera.scale / rest.camera.scale;
  const shift = { x: open.target.x - scale * rest.target.x, y: open.target.y - scale * rest.target.y };
  for (const node of rest.stale) {
    const moved = open.stale.find((item) => item.id === node.id);
    if (!moved) continue;
    const error = Math.hypot(scale * node.x + shift.x - moved.x, scale * node.y + shift.y - moved.y);
    if (error > 2) throw new Error(`hero-motion: the camera step misplaces ${node.id} by ${error.toFixed(1)}px`);
  }
  const round = (value) => Math.round(value * 1000) / 1000;
  // A surface in both pictures stays put; one only the resting map draws gives way as the map opens.
  const same = (a, b) => Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2 && Math.abs(a.width - b.width) <= 2 && Math.abs(a.height - b.height) <= 2;
  return {
    window: HERO_VIEWPORT,
    stale: ringOrder(ringed, CHANGED_CONCEPT).map(({ x, y }) => ({ x, y })),
    target: { x: rest.target.x, y: rest.target.y },
    camera: { scale: round(scale), x: round(shift.x), y: round(shift.y) },
    panel: open.panel,
    changed: open.changed,
    chrome: rest.chrome.filter((rect) => open.chrome.some((other) => same(rect, other))),
    restChrome: rest.chrome.filter((rect) => !open.chrome.some((other) => same(rect, other))),
  };
}

/**
 * The ringed concepts in the order the play sets them down: cluster by cluster, each cluster round
 * its own centre, the pressed concept's cluster last and the pressed concept the very last.
 * Clusters are single-link groups within 90px. O(n²) over a dozen or two concepts.
 */
function ringOrder(ringed, lastId) {
  const clusters = [];
  for (const node of ringed) {
    const near = clusters.filter((cluster) => cluster.some((other) => Math.hypot(other.x - node.x, other.y - node.y) <= 90));
    const merged = [node, ...near.flat()];
    for (const cluster of near) clusters.splice(clusters.indexOf(cluster), 1);
    clusters.push(merged);
  }
  const centre = (cluster) => ({ x: cluster.reduce((sum, node) => sum + node.x, 0) / cluster.length, y: cluster.reduce((sum, node) => sum + node.y, 0) / cluster.length });
  const holdsLast = (cluster) => cluster.some((node) => node.id === lastId);
  const ordered = clusters.sort((a, b) => Number(holdsLast(a)) - Number(holdsLast(b)) || centre(a).x - centre(b).x);
  return ordered.flatMap((cluster) => {
    const middle = centre(cluster);
    const around = [...cluster].sort((a, b) => Math.atan2(a.y - middle.y, a.x - middle.x) - Math.atan2(b.y - middle.y, b.x - middle.x));
    return [...around.filter((node) => node.id !== lastId), ...around.filter((node) => node.id === lastId)];
  });
}

/**
 * The concepts the resting picture draws an amber ring round, read from its pixels, so the play
 * rings exactly what the map drew whatever view drew it: each warm amber pixel near a concept counts
 * for the nearest one, and a concept is ringed when its pixels surround it on at least three sides.
 */
async function ringedOnPicture(page, shot, drawn) {
  return page.evaluate(
    async ({ data, nodes }) => {
      // The app's content policy refuses a data: fetch, so the bytes are decoded here.
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      context.drawImage(bitmap, 0, 0);
      const { width, height } = canvas;
      const pixels = context.getImageData(0, 0, width, height).data;
      const scale = width / window.innerWidth;
      const reach = 14 * scale;
      const sides = nodes.map(() => new Set());
      const counts = nodes.map(() => 0);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const at = (y * width + x) * 4;
          const red = pixels[at];
          const green = pixels[at + 1];
          const blue = pixels[at + 2];
          if (!(red > 150 && green > 100 && blue < 120 && red - blue > 70 && red >= green)) continue;
          let best = -1;
          let bestDistance = reach;
          for (let index = 0; index < nodes.length; index += 1) {
            const distance = Math.hypot(nodes[index].x * scale - x, nodes[index].y * scale - y);
            if (distance < bestDistance) {
              bestDistance = distance;
              best = index;
            }
          }
          if (best < 0) continue;
          counts[best] += 1;
          const node = nodes[best];
          sides[best].add(`${Math.sign(Math.round(x - node.x * scale))}${Math.sign(Math.round(y - node.y * scale))}`);
        }
      }
      return nodes.filter((_, index) => counts[index] >= 12 && sides[index].size >= 4);
    },
    { data: shot.toString("base64"), nodes: drawn },
  );
}

/** The map's marks in window pixels: every amber-ringed concept on screen, the hero's concept, and the open panel. */
function heroMarks(page) {
  return page.evaluate((id) => {
    const box = document.querySelector('[data-testid="ontology-map-canvas"]')?.getBoundingClientRect();
    const panel = document.querySelector('[data-testid="map-detail-panel"]')?.getBoundingClientRect();
    const nodes = window.__atlasMap?.nodes?.() ?? [];
    const at = (node) => ({ id: node.id, label: node.label, x: Math.round(box.left + node.x), y: Math.round(box.top + node.y) });
    return {
      stale: nodes.filter((node) => node.stale && !node.hidden).map(at),
      drawn: nodes
        .filter((node) => !node.hidden && (node.alpha ?? 1) > 0.5)
        .map(at)
        .filter((node) => node.x >= 0 && node.x <= window.innerWidth && node.y >= 0 && node.y <= window.innerHeight),
      target: nodes.filter((node) => node.id === id).map(at)[0] ?? null,
      panel: panel ? { x: Math.round(panel.left), y: Math.round(panel.top), width: Math.round(panel.width), height: Math.round(panel.height) } : null,
      changed: (() => {
        const line = document.querySelector('[data-testid="map-detail-panel-code-changed"]')?.getBoundingClientRect();
        return line ? { x: Math.round(line.left), y: Math.round(line.top), width: Math.round(line.width), height: Math.round(line.height) } : null;
      })(),
      camera: window.__atlasMap?.camera?.() ?? null,
      chrome: chromeOver(document.querySelector('[data-testid="ontology-map-canvas"]')),
    };

    // What stays put when the camera moves: the window left of the map and every surface drawn over
    // it (toolbar, legend, folded concept list), outermost only.
    function chromeOver(canvas) {
      const map = canvas.getBoundingClientRect();
      const rects = map.left > 0 ? [{ x: 0, y: 0, width: map.left, height: window.innerHeight }] : [];
      for (const element of document.body.querySelectorAll("*")) {
        if (element === canvas || element.contains(canvas)) continue;
        const style = getComputedStyle(element);
        const alpha = (color) => (color.startsWith("rgba") ? Number(color.slice(color.lastIndexOf(",") + 1, -1)) : color.startsWith("rgb") ? 1 : 0);
        const surface = alpha(style.backgroundColor) > 0.2 || (parseFloat(style.borderTopWidth) > 0 && alpha(style.borderTopColor) > 0.05);
        if (!surface || style.visibility === "hidden" || shownOpacity(element) < 0.05) continue;
        const rect = element.getBoundingClientRect();
        const inside = rect.left >= map.left - 1 && rect.right <= map.right + 1 && rect.top >= map.top - 1 && rect.bottom <= map.bottom + 1;
        if (!inside || rect.width < 8 || rect.height < 8 || rect.width * rect.height > (map.width * map.height) / 6) continue;
        if (clippedAway(element, rect)) continue;
        rects.push({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
      }
      // A closed drawer keeps its parts laid out but cut away by an ancestor that clips.
      function clippedAway(element, rect) {
        for (let node = element.parentElement; node instanceof Element; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (style.overflowX === "visible" && style.overflowY === "visible" && style.clipPath === "none") continue;
          const clip = node.getBoundingClientRect();
          const width = Math.min(rect.right, clip.right) - Math.max(rect.left, clip.left);
          const height = Math.min(rect.bottom, clip.bottom) - Math.max(rect.top, clip.top);
          if (width <= 1 || height <= 1 || style.clipPath !== "none") return true;
        }
        return false;
      }
      function shownOpacity(element) {
        let opacity = 1;
        for (let node = element; node instanceof Element; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
        return opacity;
      }
      const within = (inner, outer) =>
        inner !== outer && inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
      return rects
        .filter((rect) => !rects.some((other) => within(rect, other)))
        .map((rect) => ({ x: Math.floor(rect.x), y: Math.floor(rect.y), width: Math.ceil(rect.width), height: Math.ceil(rect.height) }));
    }
  }, CHANGED_CONCEPT);
}

/** Waits until the map's camera has not moved for a run of frames. */
async function stillMap(page) {
  await page.waitForFunction(
    () => {
      const camera = window.__atlasMap?.camera?.();
      if (!camera) return false;
      const key = [camera.x, camera.y, camera.scale].map((value) => value.toFixed(2)).join();
      const state = (window.__heroStill ??= { key: null, run: 0 });
      state.run = key === state.key ? state.run + 1 : 0;
      state.key = key;
      return state.run >= 30;
    },
    undefined,
    { polling: "raf", timeout: 60_000 },
  );
}

/** Waits for the Organization Map to rest, presses `slug`'s mark, and returns where it rests after. */
async function openOnOrganizationMap(page, slug) {
  const map = page.getByTestId("organization-map-page");
  await map.waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="organization-map-page"]')?.getAttribute("data-organization-map-state") === "ready", undefined, { timeout: 60_000 });
  const asleep = () => page.waitForFunction(() => window.__organizationMap?.isAsleep() === true, undefined, { polling: "raf", timeout: 60_000 });
  const pointOf = () => page.evaluate((target) => window.__organizationMap?.pointOf(target) ?? null, slug);
  await asleep();
  const point = await pointOf();
  if (!point) throw new Error(`${slug} is not on the Organization Map`);
  await page.mouse.click(point.x, point.y);
  await page.getByTestId("organization-map-panel").waitFor();
  await asleep();
  // Drag the empty bottom-left of the map right, so the mark sits inside the window's right part.
  await page.mouse.move(ORGANIZATION_PAN.from.x, ORGANIZATION_PAN.from.y);
  await page.mouse.down();
  await page.mouse.move(ORGANIZATION_PAN.from.x + ORGANIZATION_PAN.byX, ORGANIZATION_PAN.from.y, { steps: 12 });
  await page.mouse.up();
  await asleep();
  return { mark: await pointOf() };
}

async function installRuntime(context, bridge) {
  await context.exposeBinding("__atlasCaptureBridge", async (_source, command, input) => {
    try {
      const value = await bridge(command, input);
      return { ok: true, value: value?.binary ? { base64: value.binary.toString("base64") } : value };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });
  await context.addInitScript(() => {
    const callbacks = new Map();
    let nextCallback = 1;
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      transformCallback(callback) {
        const id = nextCallback++;
        callbacks.set(id, callback);
        return id;
      },
      async invoke(command, input = {}) {
        const answer = await window.__atlasCaptureBridge(command, input);
        if (!answer.ok) throw new Error(answer.message);
        if (command === "read_vault_text_files") {
          const bytes = Uint8Array.from(atob(answer.value.base64), (char) => char.charCodeAt(0));
          return bytes.buffer;
        }
        if (command !== "read_vault_binary_file") return answer.value;
        const raw = atob(answer.value.base64);
        const stamped = new Uint8Array(8 + raw.length);
        new DataView(stamped.buffer).setBigUint64(0, BigInt(answer.value.lastModified), true);
        for (let index = 0; index < raw.length; index += 1) stamped[8 + index] = raw.charCodeAt(index);
        return stamped.buffer;
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
  });
}

const LOCALES = args.locales ? args.locales.split(",") : ["ko", "en"];
const BROWSER_LOCALE = { ko: "ko-KR", en: "en-US" };

/** Opens the folder in a fresh context with `bridge` and shoots `shots`; a shot's `prepare` may return crops cut from the same frame. */
async function shootInContext({ locale, folder, shots, bridge, browser }) {
  // A fresh context per locale and folder: its own storage, overlay and opened folder.
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 2,
    colorScheme: "dark",
    locale: BROWSER_LOCALE[locale] ?? locale,
    reducedMotion: "reduce",
    timezoneId: "UTC",
  });
  // The crate's answers were printed on its fixture day; a later clock would date them again.
  if (folder === "organization") await context.clock.setFixedTime(new Date(`${ORGANIZATION_FIXTURE_DAY}T09:00:00Z`));
  await installRuntime(context, bridge);
  const page = await context.newPage();
  // A control a redesign removed fails the run here instead of waiting for ever.
  page.setDefaultTimeout(30_000);
  if (VERBOSE) page.on("console", (message) => console.log(`[page] ${message.text()}`));

  await page.goto(`${BASE_URL}/${locale}/?guides=off`);
  await page.waitForLoadState("networkidle");
  // A first-run shot is the screen this page opens on; every other shot opens the folder first.
  for (const screen of [...shots.filter((shot) => shot.firstRun), ...shots.filter((shot) => !shot.firstRun)]) {
    const viewport = screen.viewport ?? VIEWPORT;
    await page.setViewportSize(viewport);
    if (!screen.firstRun) {
      if (!(await page.getByTestId("app-nav-rail").isVisible())) {
        await page.getByTestId("first-run-open").click();
        await page.getByTestId("app-nav-rail").waitFor({ timeout: 60_000 });
      }
      await page.goto(`${BASE_URL}/${locale}${screen.route}`);
      await page.waitForLoadState("networkidle");
    }
    const prepared = await screen.prepare(page);
    // The pointer rests off the picture so no hover state is captured.
    await page.mouse.move(viewport.width - 2, viewport.height - 2);
    const clip = screen.clip?.(viewport);
    if (clip && screen.holdsMark) checkMark(screen.name, clip, prepared?.mark, MARK_MARGIN);
    const file = screen.out ? path.join(REPO, screen.out) : path.join(OUT_DIR, `${screen.file ?? screen.name}.${locale}.webp`);
    if (screen.out?.endsWith(".webp")) {
      await writeWebp(browser, await page.screenshot(), file);
    } else if (screen.out) {
      await page.screenshot({ path: file });
    } else {
      await writeWebp(browser, await page.screenshot(clip ? { clip } : {}), file);
    }
    console.log(`captured ${path.relative(REPO, file)}`);
    if (prepared?.motion) {
      const { facts, restShot } = prepared.motion;
      await writeWebp(browser, restShot, path.join(OUT_DIR, `hero-map.${locale}.webp`));
      const factsFile = path.join(MOTION_FACTS_DIR, `${locale}.json`);
      mkdirSync(MOTION_FACTS_DIR, { recursive: true });
      writeFileSync(factsFile, `${JSON.stringify(facts, null, 2)}\n`);
      console.log(`captured hero-map.${locale}.webp and ${path.relative(REPO, factsFile)}`);
    }
    for (const crop of prepared?.crops ?? []) {
      const cropFile = path.join(OUT_DIR, `${crop.file}.${locale}.webp`);
      await writeWebp(browser, await page.screenshot({ clip: crop.clip }), cropFile);
      console.log(`captured ${path.relative(REPO, cropFile)}`);
    }
  }
  await context.close();
}

/** The first run's Code door answered with a code folder that holds code and no map; everything else as `bridge`. */
function codeFolderBridge(bridge) {
  return async (command, input = {}) => {
    if (command === "pick_vault_directory") return FAKE_CODE_FOLDER;
    if (command === "list_vault_directory" && (input.rootPath ?? input.vaultPath) === FAKE_CODE_FOLDER) return FAKE_CODE_ENTRIES;
    return bridge(command, input);
  };
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const unstubbed = new Set();
  const browser = await chromium.launch();

  const bridgeFor = (folder, locale) =>
    folder === "organization"
      ? makeBridge(organizationFolder(), unstubbed, { folder: FAKE_ORGANIZATION_ROOT, answers: organizationAnswers() })
      : makeBridge(buildOverlay(locale), unstubbed);
  const wanted = [...SCREENS, MAP_SCREEN, NEURAL_SCREEN, ...FDE_SCREENS].filter((screen) => (ONLY ? ONLY.has(screen.name) : !screen.explicit));

  for (const locale of LOCALES) {
    for (const folder of [...new Set(wanted.map((screen) => screen.folder ?? "code"))]) {
      const screens = wanted.filter((screen) => (screen.folder ?? "code") === folder && (!screen.locales || screen.locales.includes(locale)));
      // A shot that answers the folder picker its own way gets its own context.
      const groups = [screens.filter((screen) => !screen.codeFolder), ...screens.filter((screen) => screen.codeFolder).map((screen) => [screen])].filter((group) => group.length);
      for (const shots of groups) {
        const bridge = bridgeFor(folder, locale);
        await shootInContext({ locale, folder, shots, bridge: shots[0].codeFolder ? codeFolderBridge(bridge) : bridge, browser });
      }
    }
  }

  await browser.close();
  if (unstubbed.size) console.log(`unstubbed native commands: ${[...unstubbed].sort().join(", ")}`);
}

main().catch((error) => {
  console.error(error);
  // A failed run leaves the browser open; exit so the failure is the run's end, not a hang.
  process.exit(1);
});
