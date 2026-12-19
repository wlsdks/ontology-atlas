import { expect, test, type Page } from "@playwright/test";

import type { PlaceId, WorkaroundPlace, WorkaroundReport, WorkaroundWeek } from "../../src/shared/lib/workarounds";
import { FIRST_RUN_STARTER_DISMISSED_KEY } from "../../src/features/first-run-starter/model/first-run-starter-dismiss";
import type { AtlasMapNode } from "./atlas-map-probe";
import { installDesktopRailRuntime } from "./desktop-rail-arrival-harness";
import { answerWorkarounds, serveFakeWorkarounds } from "./fake-workarounds-commands";
import { openMapOnApp } from "./map/open-map-on-app";
import { storefrontSampleFiles } from "./map/storefront-sample-files";

/**
 * Criterion 5 of `docs/specs/2026-12-19-weeds-lens.md`: entered from Hex, the lens switches the map
 * to Flat, the five ranks show on the canvas and in the list in one order, concepts with no count
 * dim, every mapped top-five mark is in view, and nothing in the folder is written. The count is
 * the fake's (`fake-workarounds-commands.ts`), placed on the sample's own concepts. A plain browser
 * at `?lens=workarounds` gets the map's app-only page, which `gateway/app-address-in-a-browser.spec.ts`
 * proves for the map's address whatever its query.
 */

test.use({ viewport: { width: 1512, height: 950 } });

/** What the map's canvas says it drew for the lens: each counted concept's number and rank. */
interface LensMarksProbe {
  lensMarks?: () => { conceptId: string; count: number; rank: number | null }[] | null;
}

const MONDAYS = ["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"];
const OFF_MAP: PlaceId = "folder:src/legacy/checkout-glue";
const COUNTS = [21, 14, 9, 6];

const slugOf = (id: PlaceId) => id.slice(id.indexOf(":") + 1).replace(/[^a-z0-9]+/gi, "-");

function place(id: PlaceId, count: number, rank: WorkaroundPlace["rank"]): WorkaroundPlace {
  const conceptId = id.startsWith("concept:") ? id.slice("concept:".length) : null;
  const file = `src/${conceptId ?? "legacy/checkout-glue"}/index.ts`;
  return {
    id,
    conceptId,
    folder: conceptId ? `src/${conceptId}` : id.slice("folder:".length),
    count,
    countEightWeeksAgo: null,
    rank,
    shapes: [{ shape: "focusLater", count, example: { shape: "focusLater", file, line: 12, text: "requestAnimationFrame(() => input.focus());" }, fixBranch: `atlas/fix-focusLater-${slugOf(id)}` }],
    files: [{ file, count }],
  };
}

/** Five ranked places, the first off the map, and one more counted concept with no rank. */
function reportOn(concepts: string[]): WorkaroundReport {
  const places = [
    place(OFF_MAP, 37, 1),
    ...COUNTS.map((count, index) => place(`concept:${concepts[index]!}`, count, (index + 2) as WorkaroundPlace["rank"])),
    place(`concept:${concepts[4]!}`, 2, null),
  ];
  const total = places.reduce((sum, entry) => sum + entry.count, 0);
  const weeks: WorkaroundWeek[] = MONDAYS.map((weekStart, index) => ({
    weekStart,
    commit: `c${index}`,
    total: index === 3 ? total - 23 : total,
    byPlace: Object.fromEntries(places.map((entry) => [entry.id, entry.count])),
  }));
  return { status: "ready", total, filesCounted: 412, unreadable: 0, offMapTotal: 37, places, weeks, historyStart: null, head: "c11" };
}

const drawnNodes = (page: Page) => page.evaluate(() => window.__atlasMap?.nodes() ?? []);

async function openMap(page: Page) {
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await page.addInitScript((key) => window.sessionStorage.setItem(key, "1"), FIRST_RUN_STARTER_DISMISSED_KEY);
  await serveFakeWorkarounds(page);
  await openMapOnApp(page, "/en/topology/?guides=off&e2e=1");
  await expect.poll(async () => (await drawnNodes(page)).filter((node) => node.kind === "capability").length, { timeout: 30_000 }).toBeGreaterThan(5);
}

test("the lens, entered from Hex, ranks the same five on the canvas and in the list and writes nothing", async ({ page }) => {
  await openMap(page);
  await expect(page.getByTestId("workarounds-chip")).toHaveAttribute("data-state", "counting");

  const concepts = (await drawnNodes(page))
    .filter((node) => node.kind === "capability")
    .map((node) => node.id)
    .sort()
    .slice(0, 5);
  const report = reportOn(concepts);
  await answerWorkarounds(page, report);
  await expect(page.getByTestId("workarounds-chip")).toHaveText(/89 workarounds · \+23 in 8 weeks/);

  await page.getByTestId("topology-view-3d").click();
  await page.getByTestId("topology-view-3d-choice-hex").click();
  await expect(page.getByTestId("topology-map-view")).toHaveAttribute("data-map-view", "hex");

  await page.getByTestId("workarounds-chip").click();
  await expect(page.getByTestId("workarounds-lens")).toBeVisible();
  await expect(page.getByTestId("topology-view-3d")).toHaveAttribute("data-map-view", "flat");
  await expect.poll(() => new URL(page.url()).searchParams.get("lens")).toBe("workarounds");
  expect(new URL(page.url()).searchParams.has("view")).toBe(false);

  const ranked = report.places.filter((entry) => entry.rank !== null);
  const rows = page.getByTestId("workarounds-row");
  await expect(rows).toHaveCount(5);
  expect(await rows.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("data-place")))).toEqual(ranked.map((entry) => entry.id));

  // The canvas numbers the mapped four of the five as the list does.
  const mapped = ranked.filter((entry) => entry.conceptId !== null);
  await expect
    .poll(() => page.evaluate(() => (window.__atlasMap as LensMarksProbe | undefined)?.lensMarks?.()?.filter((mark) => mark.rank !== null) ?? null))
    .toEqual(mapped.map((entry) => ({ conceptId: entry.conceptId!, count: entry.count, rank: entry.rank })));

  // Every mapped top-five concept is drawn inside the canvas, brighter than one with no count.
  const canvas = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  const mappedIds = new Set(mapped.map((entry) => entry.conceptId!));
  const counted = new Set(report.places.flatMap((entry) => (entry.conceptId ? [entry.conceptId] : [])));
  await expect
    .poll(async () => {
      const nodes = await drawnNodes(page);
      const inView = (node: AtlasMapNode) => !node.hidden && node.x >= 0 && node.y >= 0 && node.x <= canvas.width && node.y <= canvas.height;
      const marked = nodes.filter((node) => mappedIds.has(node.id));
      const dimmed = nodes.filter((node) => node.kind === "capability" && !counted.has(node.id));
      const brightest = Math.max(...dimmed.map((node) => node.alpha ?? 1));
      return marked.length === mappedIds.size && marked.every(inView) && marked.every((node) => (node.alpha ?? 1) > brightest);
    }, { timeout: 15_000 })
    .toBe(true);

  // `3` selects the third place, Escape lets it go, then closes the lens.
  await page.keyboard.press("3");
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText(String(ranked[2]!.count));
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("workarounds-inspector")).toHaveCount(0);
  await page.keyboard.press("w");
  await expect(page.getByTestId("workarounds-lens")).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).searchParams.has("lens")).toBe(false);

  const commands = await page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.map((call) => call.command));
  expect(commands.filter((command) => /^vault_edit_|write|delete|remove|rename|move|create/.test(command))).toEqual([]);
});
