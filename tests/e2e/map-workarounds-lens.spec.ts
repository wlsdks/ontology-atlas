import { expect, test, type Page } from "@playwright/test";

import type { PlaceId, WorkaroundPlace, WorkaroundReport, WorkaroundWeek } from "../../src/shared/lib/workarounds";
import { FIRST_RUN_STARTER_DISMISSED_KEY } from "../../src/features/first-run-starter/model/first-run-starter-dismiss";
import type { AtlasMapNode } from "./atlas-map-probe";
import { installDesktopRailRuntime } from "./desktop-rail-arrival-harness";
import { answerWorkarounds, documentOfNode, nodeOfDocument, serveFakeWorkarounds } from "./fake-workarounds-commands";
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

/** What the map's last Flat frame drew for the lens: each count's figure and each rank's disc. */
interface LensProbe {
  lens?: () => { counts: { id: string; text: string; from: string | null }[]; ranks: { id: string; rank: number }[] } | null;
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

async function firstOf<T>(items: T[], test: (item: T) => boolean | Promise<boolean>): Promise<T> {
  for (const item of items) if (await test(item)) return item;
  throw new Error("no drawn concept is open to a click");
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
    .map((node) => documentOfNode(node.id))
    .sort()
    .slice(0, 5);
  const report = reportOn(concepts);
  await answerWorkarounds(page, report);
  await expect(page.getByTestId("workarounds-chip")).toHaveText(/89 workarounds · 23 more in 8 weeks/);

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

  // The list says that one more place is counted, and a press shows it with no number.
  await page.getByRole("button", { name: "2 more in 1 place" }).click();
  await expect(rows).toHaveCount(6);
  const sixth = report.places.find((entry) => entry.rank === null)!;
  await expect(rows.last()).toHaveAttribute("data-place", sixth.id);
  await rows.last().click();
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText(String(sixth.count));
  await rows.last().click();
  await expect(page.getByTestId("workarounds-inspector")).toHaveCount(0);
  await page.getByTestId("workarounds-more").click();
  await expect(rows).toHaveCount(5);

  // The canvas numbers the mapped four of the five as the list does.
  const mapped = ranked.filter((entry) => entry.conceptId !== null);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const drawn = (window.__atlasMap as LensProbe | undefined)?.lens?.();
        if (!drawn) return null;
        const figure = new Map(drawn.counts.map((count) => [count.id, count.text]));
        return [...drawn.ranks].sort((a, b) => a.rank - b.rank).map((rank) => ({ conceptId: rank.id, count: figure.get(rank.id) ?? null, rank: rank.rank }));
      }),
    )
    .toEqual(mapped.map((entry) => ({ conceptId: nodeOfDocument(entry.conceptId!), count: String(entry.count), rank: entry.rank })));

  // Every mapped top-five concept is drawn inside the canvas, brighter than one with no count.
  const canvas = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  const mappedIds = new Set(mapped.map((entry) => nodeOfDocument(entry.conceptId!)));
  const counted = new Set(report.places.flatMap((entry) => (entry.conceptId ? [nodeOfDocument(entry.conceptId)] : [])));
  const inView = (node: AtlasMapNode) => !node.hidden && node.x >= 0 && node.y >= 0 && node.x <= canvas.width && node.y <= canvas.height;
  await expect
    .poll(async () => {
      const marked = (await drawnNodes(page)).filter((node) => mappedIds.has(node.id));
      return marked.length === mappedIds.size && marked.every(inView);
    }, { timeout: 15_000 })
    .toBe(true);
  // The lens dims through the Flat graph's ink, so the names it draws say it: counted ones stay full.
  await expect
    .poll(async () => {
      const names = await page.evaluate(() => {
        const dial = window.__atlasMap?.dial?.() as { owns: boolean; texts?: { id: string | null; alpha: number }[] } | undefined;
        return dial?.owns ? (dial.texts ?? []).flatMap((text) => (text.id ? [{ id: text.id, alpha: text.alpha }] : [])) : [];
      });
      const lit = names.filter((name) => mappedIds.has(name.id)).map((name) => name.alpha);
      const dim = names.filter((name) => name.id.startsWith("capability:") && !counted.has(name.id)).map((name) => name.alpha);
      return lit.length > 0 && dim.length > 0 && Math.min(...lit) > Math.max(...dim);
    }, { timeout: 15_000 })
    .toBe(true);

  // `3` selects the third place, Escape lets it go, then closes the lens.
  await page.keyboard.press("3");
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText(String(ranked[2]!.count));
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("workarounds-inspector")).toHaveCount(0);

  // A counted concept picked on the canvas opens its place, as its rank key does, not the concept panel.
  const nodes = await drawnNodes(page);
  const onCanvas = (node: AtlasMapNode) =>
    inView(node) && page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.getAttribute("data-testid") === "ontology-map-canvas", [canvas.x + node.x, canvas.y + node.y]);
  const pick = (node: AtlasMapNode) => page.mouse.click(canvas.x + node.x, canvas.y + node.y);
  const countedNode = await firstOf(nodes.filter((node) => mappedIds.has(node.id)), onCanvas);
  await pick(countedNode);
  const countedPlace = mapped.find((entry) => entry.conceptId === documentOfNode(countedNode.id))!;
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText(String(countedPlace.count));
  await expect(page.getByTestId("map-detail-panel")).toHaveCount(0);

  // One with no count keeps the map's own pick: its concept panel, in the seat the place gives up.
  await pick(await firstOf(nodes.filter((node) => node.kind === "capability" && !counted.has(node.id)), onCanvas));
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  await expect(page.getByTestId("workarounds-inspector")).toHaveCount(0);

  // A place chosen after it takes the seat back.
  await page.getByTestId("workarounds-row").nth(2).click();
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText(String(ranked[2]!.count));
  await expect(page.getByTestId("map-detail-panel")).toHaveCount(0);

  await page.keyboard.press("w");
  await expect(page.getByTestId("workarounds-lens")).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).searchParams.has("lens")).toBe(false);

  const commands = await page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.map((call) => call.command));
  // The folder's last map place is the app's own record beside the folder, written by any camera move.
  const writes = commands.filter((command) => command !== "last_place_write" && /^vault_edit_|write|delete|remove|rename|move|create/.test(command));
  expect(writes).toEqual([]);
});
