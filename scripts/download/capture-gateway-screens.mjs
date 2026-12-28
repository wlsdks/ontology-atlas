#!/usr/bin/env node
/**
 * Captures the app screens the READMEs, the Overview and the link-preview cards show, once per locale.
 * A script, not a hand-taken screenshot: these screens exist only inside the desktop app and each
 * picture is promised to be a real screen, so the built app runs in a browser with its Rust side answered
 * by Node. Nothing is written but the pictures and, for the Overview, where in them a visitor presses.
 * Every path the app sees is a made-up one, so no private path reaches a picture. All are dark, in the
 * page's own language (the Korean set on `/ko/...`), and a text or mark a picture promises and does not
 * show fails the run.
 *
 * Usage (against the built page; the dev server's compile waits make captures flaky):
 *
 *   pnpm build
 *   node scripts/web/serve-built-folder.mjs --port=3198 --dir=src-tauri/target/desktop-frontend --fallback=index.html &
 *   pnpm gateway:capture -- [--only=work,download,store] [--locales=ko,en] [--base-url=http://127.0.0.1:3198] [--out=<scratch folder>]
 *
 * Without `--only` it makes the pictures the website and the READMEs share per language:
 *
 * - `work`: four sample tasks in a small online store (`gateway-capture/work/`), answered by the
 *   stand-ins the browser specs keep. Each piece is cut here, so the page loads only what it shows, into
 *   `public/gateway/`; the places a visitor presses go to `src/views/download/model/work-pieces/`. Also
 *   the README's two whole windows, into `docs/assets/readme/`.
 * - `download`: the same store on `/download`: the finished task in the app's smallest window with its
 *   Large text, the first screen's ways to start and a first task typed, into `public/gateway/`.
 * - `store`: that kind of store as a map with one part selected, `public/gateway/store-map*.<locale>.webp`,
 *   from a real repository in a temporary folder (`gateway-capture/store-screens.mjs`).
 * - `git`: the Git screen on the same repository, a few commits later (`gateway-capture/git-store.mjs`).
 *
 * `map` (this repository's own `docs/ontology`) and the `fde-*` screens (`map-screen.mjs`) are the
 * README's English pictures, made only when named.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { chromium } from "@playwright/test";

import { FAKE_ORGANIZATION_ROOT, REPO } from "./gateway-capture/capture-context.mjs";
import { GIT_STORE_DAY, GIT_STORE_LEFT_OUT, makeGitStore } from "./gateway-capture/git-store.mjs";
import { makeBridge } from "./gateway-capture/native-bridge.mjs";
import { ORGANIZATION_FIXTURE_DAY, organizationAnswers, organizationFolder } from "./gateway-capture/organization-folder.mjs";
import { captureStoreMap } from "./gateway-capture/store-screens.mjs";
import { loadCaptureScenes } from "./gateway-capture/work/load-capture-scenes.mjs";
import { FDE_SCREENS, MAP_SCREEN } from "./map-screen.mjs";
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
/** Where the README's windows and the places of the pieces go: beside the pieces when `--out` names a scratch folder. */
const README_DIR = args.out ? OUT_DIR : path.join(REPO, "docs/assets/readme");
const PIECES_DIR = args.out ? path.join(OUT_DIR, "work-pieces") : path.join(REPO, "src/views/download/model/work-pieces");
const ONLY = args.only ? new Set(args.only.split(",")) : null;
const VERBOSE = args.verbose === "true";

/**
 * Each screen: where to go and what to wait for before the shutter. `prepare` runs after the
 * route settles and may press what the picture needs (a tab, a row).
 */
const SCREENS = [
  {
    name: "git",
    route: "/git/",
    folder: "git",
    async prepare(page, { subject }) {
      await page.getByTestId("git-file-row").first().waitFor();
      await page.getByTestId("git-commit-title").fill(subject);
      await page.getByTestId("git-file-row").filter({ hasText: GIT_STORE_LEFT_OUT }).getByRole("checkbox").click();
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(3000);
    },
  },
];

async function installRuntime(context, bridge) {
  await context.exposeBinding("__atlasCaptureBridge", async (_source, command, input) => {
    try {
      const value = await bridge(command, input);
      return { ok: true, value: value?.binary ? { base64: value.binary.toString("base64") } : value };
    } catch (error) {
      // A layout refusal carries the code the app's command rejects with (`layout-program.mjs`).
      return { ok: false, message: error instanceof Error ? error.message : String(error), code: error?.code ?? null };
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
        if (command === "open_vault_start" || command === "open_vault_resync") {
          // The channel stays in the page: the binding carries the folder's path or open, and the messages back.
          const { messages: channel, ...asked } = input;
          const answer = await window.__atlasCaptureBridge(command, asked);
          if (!answer.ok) throw answer.message;
          const target = channel ?? window.__atlasCaptureChannel;
          if (channel) window.__atlasCaptureChannel = channel;
          for (const message of answer.value.messages) target?.onmessage(message);
          return command === "open_vault_start" ? { openId: answer.value.openId, revision: 1 } : null;
        }
        const layout = command === "open_vault_layout";
        // The layout request is raw bytes, which the binding carries as base64.
        const sent = layout ? { base64: btoa(Array.from(input, (byte) => String.fromCharCode(byte)).join("")) } : input;
        const answer = await window.__atlasCaptureBridge(command, sent);
        if (!answer.ok) throw layout && answer.code ? answer.code : new Error(answer.message);
        if (layout) {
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
  // An empty chat would fill a third of the picture.
  await context.addInitScript(() => localStorage.setItem("atlas.talk.open", "off"));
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
async function shootInContext({ locale, folder, shots, bridge, browser, shown }) {
  // The crate's answers were printed on its fixture day; a later clock would date them again.
  const page = await openFolder(browser, { locale, bridge, day: { organization: ORGANIZATION_FIXTURE_DAY, git: GIT_STORE_DAY }[folder] ?? null });
  for (const screen of shots) {
    const viewport = screen.viewport ?? VIEWPORT;
    await page.setViewportSize(viewport);
    await page.goto(`${BASE_URL}/${locale}${screen.route}`);
    await page.waitForLoadState("networkidle");
    await screen.prepare(page, shown);
    // The pointer rests off the picture so no hover state is captured.
    await page.mouse.move(viewport.width - 2, viewport.height - 2);
    const file = screen.out ? path.join(REPO, screen.out) : path.join(OUT_DIR, `${screen.name}.${locale}.webp`);
    if (screen.out && !screen.out.endsWith(".webp")) await page.screenshot({ path: file });
    else await writeWebp(browser, await page.screenshot(), file);
    console.log(`captured ${path.relative(REPO, file)}`);
  }
  await page.context().close();
}

async function shootStoreMap(browser, locale, unstubbed) {
  const pictures = await captureStoreMap({
    locale,
    open: (repository, options) => openFolder(browser, { locale, bridge: makeBridge(new Map(), unstubbed, { repository }), ...options }),
    url: (route) => `${BASE_URL}/${locale}${route}`,
  });
  for (const [name, png] of Object.entries(pictures)) {
    const file = path.join(OUT_DIR, `${name}.${locale}.webp`);
    await writeWebp(browser, png, file);
    console.log(`captured ${path.relative(REPO, file)}`);
  }
}

/** The Overview's four tasks (`work/capture-work.ts`): its pieces, where they are pressed, and the README's two windows. */
async function shootWork(browser, locale) {
  const { captureWork } = await loadCaptureScenes();
  const { pieces, windows } = await captureWork(browser, { baseUrl: BASE_URL, locale });
  const files = [
    ...Object.entries(pieces.pictures).map(([name, png]) => [png, path.join(OUT_DIR, `${name}.${locale}.webp`)]),
    ...Object.entries(windows).map(([name, png]) => [png, path.join(README_DIR, `${name}${locale === "en" ? "" : `.${locale}`}.webp`)]),
  ];
  for (const [png, file] of files) {
    await writeWebp(browser, png, file);
    console.log(`captured ${path.relative(REPO, file)}`);
  }
  const file = path.join(PIECES_DIR, `${locale}.json`);
  const { sizes, rows, answers } = pieces;
  writeFileSync(file, `${JSON.stringify({ sizes, rows, answers }, null, 2)}\n`);
  console.log(`wrote ${path.relative(REPO, file)}`);
}

/** The three pictures of `/download` (`work/download-shots.ts`). They are drawn at a third of their pixels or less, so they compress harder. */
async function shootDownload(browser, locale) {
  const { captureDownload } = await loadCaptureScenes();
  const { pictures } = await captureDownload(browser, { baseUrl: BASE_URL, locale });
  for (const [name, png] of Object.entries(pictures)) {
    const file = path.join(OUT_DIR, `${name}.${locale}.webp`);
    await writeWebp(browser, png, file, 0.84);
    console.log(`captured ${path.relative(REPO, file)}`);
  }
}

/** The app's own icon, which the installed file shows, at twice the 80px `/download` draws it. */
async function writeAppIcon(browser) {
  const file = path.join(OUT_DIR, "download-app-icon.webp");
  await writeWebp(browser, readFileSync(path.join(REPO, "src-tauri/icons/icon.png")), file, 0.9, 160);
  console.log(`captured ${path.relative(REPO, file)}`);
}

async function main() {
  for (const folder of [OUT_DIR, README_DIR, PIECES_DIR]) mkdirSync(folder, { recursive: true });
  const unstubbed = new Set();
  const browser = await chromium.launch();

  const bridgeFor = (folder) =>
    folder === "organization"
      ? makeBridge(organizationFolder(), unstubbed, { folder: FAKE_ORGANIZATION_ROOT, answers: organizationAnswers() })
      : makeBridge(new Map(), unstubbed);
  const wanted = [...SCREENS, MAP_SCREEN, ...FDE_SCREENS].filter((screen) => (ONLY ? ONLY.has(screen.name) : !screen.explicit));

  if (!ONLY || ONLY.has("work")) await Promise.all(LOCALES.map((locale) => shootWork(browser, locale)));
  if (!ONLY || ONLY.has("download")) await Promise.all([writeAppIcon(browser), ...LOCALES.map((locale) => shootDownload(browser, locale))]);
  if (!ONLY || ONLY.has("store")) await Promise.all(LOCALES.map((locale) => shootStoreMap(browser, locale, unstubbed)));
  for (const locale of LOCALES) {
    for (const folder of new Set(wanted.map((screen) => screen.folder ?? "code"))) {
      const shots = wanted.filter((screen) => (screen.folder ?? "code") === folder && (!screen.locales || screen.locales.includes(locale)));
      if (shots.length && folder === "git") {
        const shown = makeGitStore(locale);
        try {
          await shootInContext({ locale, folder, shots, bridge: makeBridge(new Map(), unstubbed, { repository: shown.repository }), browser, shown });
        } finally {
          shown.remove();
        }
      } else if (shots.length) await shootInContext({ locale, folder, shots, bridge: bridgeFor(folder), browser });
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
