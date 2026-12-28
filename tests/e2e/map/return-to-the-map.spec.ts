import { expect, test, type Page } from "@playwright/test";

import { FIRST_RUN_STARTER_DISMISSED_KEY } from "../../../src/features/first-run-starter/model/first-run-starter-dismiss";
import type { PlaceId, WorkaroundPlace, WorkaroundReport } from "../../../src/shared/lib/workarounds";
import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { answerWorkarounds, documentOfNode, serveFakeWorkarounds } from "../fake-workarounds-commands";
import { openMapOnApp } from "./open-map-on-app";
import { storefrontSampleFiles } from "./storefront-sample-files";

/**
 * Whatever the map shows is on its address, and a door named Map leads back to it: the menu, `G M` and
 * Back open the map as the person left it, with the place chosen in the workarounds lens.
 */

test.use({ viewport: { width: 1512, height: 950 } });

const drawnNodes = (page: Page) => page.evaluate(() => window.__atlasMap?.nodes() ?? []);
/** What the map's address asks for, without the keys of the test and of the menu's focus. */
const shownBy = (page: Page) => {
  const { pathname, searchParams } = new URL(page.url());
  return { map: /\/topology\/$/.test(pathname), ...Object.fromEntries([...searchParams].filter(([key]) => !["guides", "e2e", "focus"].includes(key))) };
};

async function openMap(page: Page) {
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await page.addInitScript((key) => window.sessionStorage.setItem(key, "1"), FIRST_RUN_STARTER_DISMISSED_KEY);
  await serveFakeWorkarounds(page);
  await openMapOnApp(page, "/en/topology/?guides=off&e2e=1");
  await expect.poll(async () => (await drawnNodes(page)).filter((node) => node.kind === "capability").length, { timeout: 30_000 }).toBeGreaterThan(5);
}

/** Opens Review and waits until the map has gone, so coming back mounts it again. */
async function openReview(page: Page) {
  await page.getByTestId("app-nav-rail-item-changes").click();
  await expect(page).toHaveURL(/\/changes\//);
  await expect(page.locator(`[data-testid="ontology-map-canvas"]:not([data-testid="review-map"] *)`), "the Map page's own canvas").toHaveCount(0, { timeout: 15_000 });
}

const DOORS: readonly [string, (page: Page) => Promise<unknown>][] = [
  ["Back", (page) => page.goBack()],
  ["the menu's Map", (page) => page.getByTestId("app-nav-rail-item-map").click()],
  ["G M", async (page) => { await page.keyboard.press("g"); await page.keyboard.press("m"); }],
];

function countedOn(concepts: string[]): WorkaroundReport {
  const places = concepts.map((conceptId, at): WorkaroundPlace => ({
    id: `concept:${conceptId}` as PlaceId, conceptId, folder: `src/${conceptId}`, count: 9 - at, countEightWeeksAgo: null, rank: (at + 1) as WorkaroundPlace["rank"],
    shapes: [{ shape: "focusLater", count: 9 - at, example: { shape: "focusLater", file: "src/a.ts", line: 12, text: "requestAnimationFrame(() => input.focus());" }, fixBranch: `atlas/fix-${at}` }],
    files: [{ file: "src/a.ts", count: 9 - at }],
  }));
  const total = places.reduce((sum, entry) => sum + entry.count, 0);
  return { status: "ready", total, filesCounted: 40, unreadable: 0, offMapTotal: 0, places, historyStart: null, head: "c1", weeks: [{ weekStart: "2026-12-14", commit: "c1", total, byPlace: {} }] };
}

test("the place chosen in the workarounds lens is there again after Back, the menu's Map and G M, and Back lets it go", async ({ page }) => {
  await openMap(page);
  const concepts = (await drawnNodes(page)).filter((node) => node.kind === "capability").map((node) => documentOfNode(node.id)).sort().slice(0, 5);
  await answerWorkarounds(page, countedOn(concepts));
  await page.keyboard.press("w");
  await page.getByTestId("workarounds-row").nth(2).click();
  const chosen = { map: true, lens: "workarounds", lensPlace: `concept:${concepts[2]!}` };
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText("7");
  await expect.poll(() => shownBy(page)).toEqual(chosen);

  for (const [door, press] of DOORS) {
    await openReview(page);
    await press(page);
    await expect(page.getByTestId("workarounds-inspector-count"), door).toHaveText("7", { timeout: 20_000 });
    await expect(page.locator(`[data-testid="workarounds-row"][data-place="${chosen.lensPlace}"]`), door).toHaveAttribute("aria-pressed", "true");
    expect(shownBy(page), door).toEqual(chosen);
  }

  // One press chose it, so one Back lets it go; the lens stays.
  await page.getByTestId("workarounds-row").nth(0).click();
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText("9");
  await page.goBack();
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText("7");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("workarounds-inspector")).toHaveCount(0);
  await expect(page.getByTestId("workarounds-lens")).toBeVisible();
});

test("the menu's Map opens the path, the area, the expanded concept or the recent changes the person left", async ({ page }) => {
  test.setTimeout(120_000);
  await openMap(page);
  const nodes = await drawnNodes(page);
  const [from, to] = nodes.filter((node) => node.kind === "capability").map((node) => node.id).sort();
  const area = nodes.find((node) => node.kind === "domain")!.id;
  const places: Record<string, string>[] = [{ mode: "path", pathFrom: from!, pathTo: to! }, { realm: area }, { open: area }, { recent: "7" }];
  for (const left of places) {
    await page.goto(`/en/topology/?${new URLSearchParams({ guides: "off", e2e: "1", ...left })}`);
    await expect.poll(async () => (await drawnNodes(page)).length, { timeout: 30_000 }).toBeGreaterThan(1);
    await openReview(page);
    await page.getByTestId("app-nav-rail-item-map").click();
    await expect(page.getByTestId("ontology-map-canvas")).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => shownBy(page)).toEqual({ map: true, ...left });
  }
  // From the map itself the same press shows the whole map.
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect.poll(() => shownBy(page)).toEqual({ map: true });
});
