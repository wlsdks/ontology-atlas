import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { test, type Page } from "@playwright/test";

import { APP_FOLDER, SITE_FOLDER } from "../../../scripts/lib/web/built-folders.mjs";
import { startStaticExportServer } from "../../../scripts/web/serve-built-folder.mjs";
import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime, seedKnownDesktopFolders } from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";
import { dogfoodVaultFiles } from "../map/dogfood-vault-files";
import { waitForMapSettled } from "../settle";
// The `window.__atlasMap` type is declared in exactly one place.
import "../atlas-map-probe";

/**
 * Writes every concept's world position on the settled Flat map, for
 * `node scripts/perf/compare-map-positions.mjs before.json after.json`: this repository's vault
 * through the faked app runtime, and the website's `/en/sample` and `/ko/sample`, each at 1512x982
 * and 390x844. It serves the built folders itself, on ports the system picks, and stops them after:
 *
 *   pnpm build:unless-built
 *   ATLAS_POSITIONS_DIR=<folder> pnpm exec playwright test --config tests/e2e/perf/playwright.config.ts flat-layout-positions
 *
 * One file per vault, locale and viewport: `<vault>-<locale>-<width>x<height>.json`. Without
 * `ATLAS_POSITIONS_DIR` it skips, so `pnpm perf:ui-move`, which runs this folder's probes, is unchanged.
 */
const OUTPUT_DIR = process.env.ATLAS_POSITIONS_DIR;
const ROOT = path.resolve(import.meta.dirname, "../../..");
const VIEWPORTS = [
  { width: 1512, height: 982 },
  { width: 390, height: 844 },
] as const;
const CASES = [
  { vault: "repo-vault", locale: "en", surface: "app", address: "/en/topology/?e2e=1&guides=off" },
  { vault: "sample", locale: "en", surface: "site", address: "/en/sample/?e2e=1" },
  { vault: "sample", locale: "ko", surface: "site", address: "/ko/sample/?e2e=1" },
] as const;
/** Hang ceiling for one map to open and settle, not a budget. */
const SETTLE_LIMIT_MS = 120_000;

/** The server's untyped `fallback = null` default reads as `null` to TypeScript; it takes a file name. */
const startServer = startStaticExportServer as (options: { root: string; port: number; fallback?: string }) => Server;

const origins: Record<"app" | "site", string> = { app: "", site: "" };
const servers: Server[] = [];

/** Serves a built folder; the app folder answers a path it lacks with its one document, as Tauri does. */
async function serve(folder: string, asApp: boolean): Promise<string> {
  const root = path.join(ROOT, folder);
  if (!existsSync(root)) throw new Error(`${folder} is missing: run \`pnpm build:unless-built\` first`);
  const server = startServer({ root, port: 0, ...(asApp ? { fallback: "index.html" } : {}) });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function commitOf(): string {
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
}

/** The Flat map's placement has settled: no provisional picture of a folder still being read. */
async function waitForSettledPlacement(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const dial = window.__atlasMap?.dial?.();
      return Boolean(dial && dial.owns && "placement" in dial && dial.placement.state === "settled");
    },
    undefined,
    { polling: "raf", timeout: SETTLE_LIMIT_MS },
  );
}

/** Every world node, mapped back from the probe's canvas pixels through the camera it drew with. */
function readWorldPositions(page: Page) {
  return page.evaluate(() => {
    const map = window.__atlasMap;
    const camera = map?.camera();
    if (!map || !camera) throw new Error("no map probe: the page needs ?e2e=1");
    const concepts = map.nodes().map((node) => ({
      id: node.id,
      kind: node.kind,
      label: node.label,
      x: (node.x - camera.width / 2) / camera.scale + camera.x,
      y: (node.y - camera.height / 2) / camera.scale + camera.y,
    }));
    return { camera, concepts };
  });
}

test.describe("flat layout positions", () => {
  test.skip(!OUTPUT_DIR, "ATLAS_POSITIONS_DIR is not set: this probe writes the positions compare-map-positions reads");

  test.beforeAll(async () => {
    origins.app = await serve(APP_FOLDER, true);
    origins.site = await serve(SITE_FOLDER, false);
    mkdirSync(OUTPUT_DIR!, { recursive: true });
  });

  test.afterAll(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
  });

  for (const item of CASES) {
    for (const viewport of VIEWPORTS) {
      const name = `${item.vault}-${item.locale}-${viewport.width}x${viewport.height}`;
      test(name, async ({ page }) => {
        test.setTimeout(SETTLE_LIMIT_MS * 2);
        const consoleErrors: string[] = [];
        page.on("console", (message) => {
          if (message.type() === "error") consoleErrors.push(message.text());
        });
        page.on("pageerror", (error) => consoleErrors.push(`uncaught: ${error.message}`));
        await page.setViewportSize(viewport);
        await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
        if (item.surface === "app") {
          await installDesktopRailRuntime(page, dogfoodVaultFiles(), undefined, { replaceFixture: true });
          await seedKnownDesktopFolders(page, [{ path: DESKTOP_VAULT_ROOT }]);
        } else {
          await seedFirstRunSeen(page);
        }
        await page.goto(`${origins[item.surface]}${item.address}`, { waitUntil: "domcontentloaded" });
        await waitForSettledPlacement(page);
        await waitForMapSettled(page, { timeout: SETTLE_LIMIT_MS });
        const { camera, concepts } = await readWorldPositions(page);
        writeFileSync(
          path.join(OUTPUT_DIR!, `${name}.json`),
          `${JSON.stringify({ vault: item.vault, locale: item.locale, viewport, address: item.address, commit: commitOf(), camera, consoleErrors, concepts }, null, 2)}\n`,
        );
      });
    }
  }
});
