import { existsSync, readFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { SITE_FOLDER } from "../../../scripts/lib/web/built-folders.mjs";
import { comparePositions, failuresOf } from "../../../scripts/perf/compare-map-positions.mjs";
import { startStaticExportServer } from "../../../scripts/web/serve-built-folder.mjs";
import { seedFirstRunSeen } from "../first-run-seed";
import { waitForMapSettled } from "../settle";
// The `window.__atlasMap` type is declared in exactly one place.
import "../atlas-map-probe";

/**
 * `/sample` on the built site draws positions the app's Rust layout wrote ahead of time
 * (`src/views/sample-map/lib/layout/storefront.<locale>.json`): every concept where the file puts it,
 * no Flat layout code among what the page loads, and no map at all from a file written for another
 * sample. It serves the site folder itself, so it reads the build whichever project runs it.
 */
const ROOT = path.resolve(import.meta.dirname, "../../..");
const LAYOUT_FOLDER = path.join(ROOT, "src/views/sample-map/lib/layout");
/** A window the positions are written for: the map asks for exactly that frame's area. */
const FRAME = { width: 1512, height: 982 } as const;
/** Written only by the Flat layout (`flat-graph/layout.ts`): a chunk holding it holds the layout. */
const FLAT_LAYOUT_MARK = "title-left";
const SETTLE_LIMIT_MS = 60_000;

interface PositionsFile {
  model: string;
  frames: Record<string, { positions: [string, number, number][] }>;
}

const readPositions = (locale: string): PositionsFile =>
  JSON.parse(readFileSync(path.join(LAYOUT_FOLDER, `storefront.${locale}.json`), "utf8")) as PositionsFile;

/** The server's untyped `fallback = null` default reads as `null` to TypeScript; it takes a file name. */
const startServer = startStaticExportServer as (options: { root: string; port: number; fallback?: string }) => Server;

let server: Server | null = null;
let origin = "";

/** Every script the page fetched, by address, with its text. */
function recordScripts(page: Page): Map<string, string> {
  const scripts = new Map<string, string>();
  page.on("response", async (response) => {
    if (response.request().resourceType() !== "script") return;
    scripts.set(response.url(), await response.text().catch(() => ""));
  });
  return scripts;
}

async function openSettled(page: Page, locale: string): Promise<void> {
  await seedFirstRunSeen(page);
  await page.setViewportSize(FRAME);
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await page.goto(`${origin}/${locale}/sample/?e2e=1`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => {
      const dial = window.__atlasMap?.dial?.();
      return Boolean(dial && dial.owns && "placement" in dial && dial.placement.state === "settled");
    },
    undefined,
    { polling: "raf", timeout: SETTLE_LIMIT_MS },
  );
  await waitForMapSettled(page, { timeout: SETTLE_LIMIT_MS });
}

/** Every drawn concept's world position, mapped back from canvas pixels through the camera. */
function drawnPositions(page: Page) {
  return page.evaluate(() => {
    const map = window.__atlasMap!;
    const camera = map.camera()!;
    return map.nodes().map((node) => ({
      id: node.id,
      x: (node.x - camera.width / 2) / camera.scale + camera.x,
      y: (node.y - camera.height / 2) / camera.scale + camera.y,
    }));
  });
}

test.describe("the sample map from the build", () => {
  test.skip(!process.env.PLAYWRIGHT_STATIC, "it reads the built site folder; the dev server builds nothing");

  test.beforeAll(async () => {
    const root = path.join(ROOT, SITE_FOLDER);
    if (!existsSync(path.join(root, "index.html"))) throw new Error(`${SITE_FOLDER} is missing: run \`pnpm build:site\` first`);
    server = startServer({ root, port: 0 });
    await new Promise<void>((resolve, reject) => {
      server!.once("listening", resolve);
      server!.once("error", reject);
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  test.afterAll(async () => {
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
  });

  for (const locale of ["en", "ko"] as const) {
    test(`draws every concept of /${locale}/sample where the committed positions put it, with no layout code loaded`, async ({ page }) => {
      const scripts = recordScripts(page);
      await openSettled(page, locale);

      const written = readPositions(locale).frames[`${FRAME.width}x${FRAME.height}`]!.positions;
      const drawn = await drawnPositions(page);
      await expect(page.getByTestId("ontology-map")).toHaveAttribute("data-source-node-count", String(written.length));
      const compared = comparePositions(
        { concepts: written.map(([id, x, y]) => ({ id, x, y })) },
        { concepts: drawn },
      );
      expect(failuresOf(compared), `p95 ${compared.p95}, largest ${compared.largest?.by} median nearest-neighbour distances`).toEqual([]);

      const withLayout = [...scripts].filter(([, text]) => text.includes(FLAT_LAYOUT_MARK)).map(([url]) => url);
      expect(withLayout, "a script /sample loaded holds the Flat layout").toEqual([]);
    });
  }

  test("a positions file written for another sample draws no map and says the sample did not load", async ({ page }) => {
    const { model } = readPositions("en");
    await page.route(/\/assets\/.+\.js$/, async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      // The digest names the picture the file answers; another one is a file for another sample.
      return route.fulfill({ response, body: body.replaceAll(model, "0".repeat(model.length)) });
    });
    await seedFirstRunSeen(page);
    await page.goto(`${origin}/en/sample/`, { waitUntil: "domcontentloaded" });

    await expect(page.getByTestId("sample-map-failed")).toBeVisible({ timeout: SETTLE_LIMIT_MS });
    await expect(page.getByTestId("ontology-map-canvas")).toHaveCount(0);
  });

  test("the first load of /sample carries no positions: they arrive with the map", async () => {
    const document = readFileSync(path.join(ROOT, SITE_FOLDER, "en/sample/index.html"), "utf8");
    const firstLoad = [...document.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((match) => match[1]!);
    expect(firstLoad.length).toBeGreaterThan(0);
    const { model } = readPositions("en");
    const carrying = firstLoad.filter((file) => readFileSync(path.join(ROOT, SITE_FOLDER, file), "utf8").includes(model));
    expect(carrying, "a script of the first load holds the positions").toEqual([]);
  });
});
