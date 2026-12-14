#!/usr/bin/env node
/**
 * Captures the app screens the READMEs, the Overview and the link-preview cards show, once per locale
 * (`public/gateway/<screen>.<locale>.webp`). A script, not a hand-taken screenshot: these screens
 * exist only inside the desktop app and each picture is promised to be a real screen, so the real
 * static export runs in a browser with the Tauri bridge answered by Node against real files: this
 * repository's `docs/ontology`, its harness files (`AGENTS.md`, `.claude/`, `.codex/`) and
 * `git log -- docs/ontology`. Only a small sample library, the project-source binding and one saved
 * automation are added in memory.
 *
 * Nothing is written but the pictures and the store's data file; every path the app sees is under a
 * fake root such as `/work/ontology-atlas`, so no private path reaches a picture. The pictures are
 * 1336×860 CSS pixels at device scale 2, dark, in the page's own language (the Korean set on `/ko/...`).
 *
 * Usage (against a static export; the dev server's compile waits make captures flaky):
 *
 *   pnpm build
 *   node scripts/web/serve-built-folder.mjs --port=3198 --dir=src-tauri/target/desktop-frontend --fallback=index.html &
 *   pnpm gateway:capture -- --base-url=http://127.0.0.1:3198 [--only=library,hero-window] [--locales=ko,en] [--out=public/gateway]
 *
 * `--only=store` makes the Overview's example: a small online store in a temporary folder with two
 * real Git commits, shot as `store-map-before`, `store-map` and `store-concept`, and its second
 * commit's files as `src/views/download/model/store-example/<locale>.json`
 * (`gateway-capture/store-screens.mjs`, which fails the run unless the app marks exactly the three
 * concepts that commit changed). `--only=hero-window` is the map of this repository in a 1240×664
 * window with Meaning write safety open, for the link-preview cards.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { chromium } from "@playwright/test";

import { FAKE_ORGANIZATION_ROOT, REPO } from "./gateway-capture/capture-context.mjs";
import { makeBridge } from "./gateway-capture/native-bridge.mjs";
import { ringedOnPicture } from "./gateway-capture/map-picture.mjs";
import { ORGANIZATION_FIXTURE_DAY, organizationAnswers, organizationFolder } from "./gateway-capture/organization-folder.mjs";
import { buildOverlay } from "./gateway-capture/sample-library.mjs";
import { captureStore } from "./gateway-capture/store-screens.mjs";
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
/** Where the store's data file goes: beside the pictures when `--out` names a scratch folder. */
const STORE_EXAMPLE_DIR = args.out ? path.join(OUT_DIR, "store-example") : path.join(REPO, "src/views/download/model/store-example");
const ONLY = args.only ? new Set(args.only.split(",")) : null;
const VERBOSE = args.verbose === "true";

// A UTC day (the capture browser's clock) on which this repository has commits.
const BRIEFING_ANCHOR = "2026-11-10";

/** The hero window's concept: its code changed in commits after it was written. */
const CHANGED_CONCEPT = "capability:meaning-write-safety";
/** The hero window, the app picture the link-preview cards hold (`scripts/brand/build-og-cards.mjs`). */
const HERO_VIEWPORT = { width: 1240, height: 664 };
/** The least amber-ringed concepts the hero window must hold, or its claim shows nothing. */
const HERO_LEAST_MARKS = 2;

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
    // The map of this repository with the concept list folded and Meaning write safety open, whose
    // panel says its code changed after the document.
    name: "hero-window",
    explicit: true,
    viewport: HERO_VIEWPORT,
    route: "/topology/?e2e=1",
    async prepare(page) {
      await page.waitForFunction(() => (window.__atlasMap?.nodes?.() ?? []).length > 0, undefined, { polling: "raf", timeout: 120_000 });
      const fold = page.getByTestId("topology-index-fold");
      if (await fold.isVisible()) await fold.click();
      await selectOnRestingMap(page, CHANGED_CONCEPT);
      await page.getByTestId("map-detail-panel-code-changed").waitFor();
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(500);
      const ringed = await ringedOnPicture(page, await page.screenshot());
      if (ringed.length < HERO_LEAST_MARKS) throw new Error(`hero-window: ${ringed.length} amber-ringed concepts in the window, fewer than ${HERO_LEAST_MARKS}`);
    },
  },
];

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

/**
 * A page in a fresh context (its own storage) with `bridge`'s folder open in the app. `scale`
 * is the device pixels of one CSS pixel; `day` pins the page's clock.
 */
async function openFolder(browser, { locale, bridge, scale = 2, day = null }) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: scale,
    colorScheme: "dark",
    locale: BROWSER_LOCALE[locale] ?? locale,
    reducedMotion: "reduce",
    timezoneId: "UTC",
  });
  if (day) await context.clock.setFixedTime(new Date(`${day}T09:00:00Z`));
  await installRuntime(context, bridge);
  const page = await context.newPage();
  // A control a redesign removed fails the run here instead of waiting for ever.
  page.setDefaultTimeout(30_000);
  if (VERBOSE) page.on("console", (message) => console.log(`[page] ${message.text()}`));
  await page.goto(`${BASE_URL}/${locale}/?guides=off`);
  await page.waitForLoadState("networkidle");
  await page.getByTestId("first-run-open").click();
  await page.getByTestId("app-nav-rail").waitFor({ timeout: 60_000 });
  return page;
}

/** Opens the folder in a fresh context with `bridge` and shoots `shots`. */
async function shootInContext({ locale, folder, shots, bridge, browser }) {
  // The crate's answers were printed on its fixture day; a later clock would date them again.
  const page = await openFolder(browser, { locale, bridge, day: folder === "organization" ? ORGANIZATION_FIXTURE_DAY : null });
  for (const screen of shots) {
    const viewport = screen.viewport ?? VIEWPORT;
    await page.setViewportSize(viewport);
    await page.goto(`${BASE_URL}/${locale}${screen.route}`);
    await page.waitForLoadState("networkidle");
    await screen.prepare(page);
    // The pointer rests off the picture so no hover state is captured.
    await page.mouse.move(viewport.width - 2, viewport.height - 2);
    const file = screen.out ? path.join(REPO, screen.out) : path.join(OUT_DIR, `${screen.name}.${locale}.webp`);
    if (screen.out && !screen.out.endsWith(".webp")) await page.screenshot({ path: file });
    else await writeWebp(browser, await page.screenshot(), file);
    console.log(`captured ${path.relative(REPO, file)}`);
  }
  await page.context().close();
}

/** The Overview's example store (`store-screens.mjs`), written as pictures and one data file. */
async function shootStore(browser, locale, unstubbed) {
  const { pictures, example } = await captureStore({
    locale,
    open: (repository, options) => openFolder(browser, { locale, bridge: makeBridge(new Map(), unstubbed, { repository }), ...options }),
    url: (route) => `${BASE_URL}/${locale}${route}`,
  });
  for (const [name, png] of Object.entries(pictures)) {
    const file = path.join(OUT_DIR, `${name}.${locale}.webp`);
    await writeWebp(browser, png, file);
    console.log(`captured ${path.relative(REPO, file)}`);
  }
  mkdirSync(STORE_EXAMPLE_DIR, { recursive: true });
  const file = path.join(STORE_EXAMPLE_DIR, `${locale}.json`);
  writeFileSync(file, `${JSON.stringify(example, null, 2)}\n`);
  console.log(`wrote ${path.relative(REPO, file)}`);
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
    if (ONLY?.has("store")) await shootStore(browser, locale, unstubbed);
    for (const folder of new Set(wanted.map((screen) => screen.folder ?? "code"))) {
      const shots = wanted.filter((screen) => (screen.folder ?? "code") === folder && (!screen.locales || screen.locales.includes(locale)));
      if (shots.length) await shootInContext({ locale, folder, shots, bridge: bridgeFor(folder, locale), browser });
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
