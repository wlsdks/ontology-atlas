import { expect, test, type Page } from "@playwright/test";

import { FIXTURE_VAULT } from "../fixture-vault";
import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { dogfoodEvidenceVault } from "../hex-board-vaults";
import { openMapOnApp } from "./open-map-on-app";
import { waitForAnimationsDone } from "../settle";

/**
 * The map's floating chrome is one surface per job: the command bar (folder, search, view,
 * recent), the agent surface (the agent once, then notifications), the legend with the
 * code-coverage fact at the bottom-left, and the camera group with its scope at the bottom-right.
 * At the two widths a laptop opens, in Korean and English, with and without a live agent session,
 * no two of them overlap each other, the concept list or the inspector, and the coverage fact
 * stands whole or not at all.
 */

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const DAY_MS = 86_400_000;

/** A recorded analysis and one finished job, and with `session` a live agent: the widest chrome the map draws. */
function crowdedFolder({ session = true } = {}): Record<string, string> {
  const analysis = (number: number, agoMs: number) => JSON.stringify({
    v: 1, analysis: `analysis-${number}`, number, session: `session-${number}`, origin: "session",
    startedAt: ago(agoMs + 60_000), at: ago(agoMs), agent: "claude-code", sourceCommit: null, sourceDirty: null,
    abilities: { total: 100, offMap: 93 }, areas: { total: 9, notMapped: 3 }, concepts: { added: 4, changed: 1, removed: 0 },
  });
  const write = (iso: string) => JSON.stringify({
    v: 1, at: iso, tool: "add_concept", target: "capabilities/checkout", summary: "add_concept", agent: "claude-code", why: null,
  });
  const heartbeat = JSON.stringify({
    agent: "claude-code",
    state: "editing",
    focus: { summary: "relations", ontologySlug: null, files: [] },
    plan: [],
    evidence: { mcp: [], source: [], codegraph: [], verification: [] },
    updatedAt: ago(1_000),
  });
  return {
    "storefront.md": `${FIXTURE_VAULT["storefront.md"]}\n## Uncertainty\n\n- Not mapped yet: 3 of 9 areas, 93 of 100 abilities.\n`,
    ".ontology-atlas/map-analysis.jsonl": `${analysis(1, 20 * DAY_MS)}\n${analysis(2, 14 * DAY_MS)}\n`,
    ".ontology-atlas/activity.jsonl": `${write(ago(21 * 60_000))}\n${write(ago(20 * 60_000))}\n`,
    ...(session ? { ".ontology-atlas/agent-activity.json": `${heartbeat}\n` } : {}),
  };
}

interface Box { name: string; left: number; top: number; right: number; bottom: number }

/** The visible boxes of the chrome surfaces and the panels they share the map with. */
async function chromeBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    // A group that receded with its column (opacity 0 on an ancestor) is not drawn.
    const visible = (element: Element | null) => {
      if (!(element instanceof HTMLElement)) return null;
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
      const rect = element.getBoundingClientRect();
      return rect.width === 0 || rect.height === 0 ? null : rect;
    };
    const named: Array<[string, Element | null]> = [
      ["command bar", document.querySelector('[data-testid="map-command-bar"]')],
      ["context chips", document.querySelector('[data-testid="topology-status-chip-group"]')],
      ["agent surface", document.querySelector('[data-testid="map-activity-group"]')],
      ["legend", document.querySelector('[data-testid="map-legend"]')],
      ["camera group", document.querySelector('[data-testid="map-camera-group"]')],
      ["concept list", document.querySelector('[data-testid="topology-index-panel"]')],
      ["inspector", document.querySelector('[data-testid="topology-node-popover-positioner"]')],
    ];
    return named.flatMap(([name, element]) => {
      const rect = visible(element);
      return rect ? [{ name, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }] : [];
    });
  });
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

async function expectNoOverlap(page: Page, label: string) {
  const boxes = await chromeBoxes(page);
  for (const [index, a] of boxes.entries()) {
    for (const b of boxes.slice(index + 1)) {
      expect(overlaps(a, b), `${label}: ${a.name} overlaps ${b.name}`).toBe(false);
    }
  }
  return boxes;
}

/** The coverage fact either stands whole on one line inside the legend or is not drawn: never clipped. */
async function coverageFact(page: Page) {
  return page.evaluate(() => {
    const trigger = document.querySelector<HTMLElement>('[data-testid="map-analysis-chip-trigger"]');
    if (!trigger || !trigger.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return { shown: false, clipped: false, lines: 0 };
    const legend = document.querySelector<HTMLElement>('[data-testid="map-legend"]')!;
    const rect = trigger.getBoundingClientRect();
    const room = legend.getBoundingClientRect();
    const label = trigger.querySelector<HTMLElement>("[data-chip-label]")!;
    return {
      shown: true,
      clipped: label.scrollWidth > label.clientWidth + 1 || rect.right > room.right + 1 || rect.left < room.left - 1,
      lines: label.getClientRects().length,
    };
  });
}

async function expectFactWholeOrAbsent(page: Page, label: string) {
  const fact = await coverageFact(page);
  if (fact.shown) {
    expect(fact.clipped, `${label}: the coverage fact is clipped`).toBe(false);
    expect(fact.lines, `${label}: the coverage fact wraps`).toBe(1);
  }
  return fact;
}

async function openCrowdedMap(page: Page, locale: string, width: number, height: number, query: string, { bell = true, session = true } = {}) {
  await page.setViewportSize({ width, height });
  await installDesktopRailRuntime(page, crowdedFolder({ session }), undefined, { writable: true });
  await openMapOnApp(page, `/${locale}/topology/?e2e=1&guides=off${query}`);
  await expect(page.getByTestId("topology-search-action-lane")).toBeAttached({ timeout: 30_000 });
  // While an inspector owns the right rail the activity group recedes, so only the rest waits for it.
  if (bell) await expect(page.getByTestId("agent-activity-bell"), "the finished job did not reach the bell").toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("map-analysis-chip")).toBeAttached();
}

async function expectRestingChrome(page: Page, label: string, width: number) {
  await waitForAnimationsDone(page.getByTestId("map-command-bar"));
  const boxes = await expectNoOverlap(page, label);
  // The keys settle once the map has drawn its lines; the fact then has room.
  await expect(page.getByTestId("map-legend"), `${label}: the coverage fact has room at rest`).toHaveAttribute("data-coverage-shown", "true");
  const fact = await expectFactWholeOrAbsent(page, label);
  expect(fact.shown, `${label}: the coverage fact is drawn`).toBe(true);
  // At rest with a folder open: the command bar, the agent surface, the legend and the camera group.
  await expect(page.locator("[data-chrome-group]:visible")).toHaveCount(4);
  // The agent surface keeps the command bar's row at every width.
  const top = (name: string) => boxes.find((box) => box.name === name)!.top;
  expect(Math.abs(top("agent surface") - top("command bar")), `${label}: the agent surface left the top row`).toBeLessThan(1);
  // The scope is said inside the camera group.
  await expect(page.getByTestId("map-camera-group").getByTestId("topology-scope-readout")).toBeVisible();
  // Recent changes stands in the bar from 1200px, else in the View menu.
  await expect(page.getByTestId("topology-spotlight-toggle")).toBeVisible({ visible: width >= 1200 });
}

for (const locale of ["ko", "en"] as const) {
  for (const [width, height] of [[1040, 720], [1512, 900]] as const) {
    test(`map chrome in ${locale} at ${width} groups by job, says the session once and overlaps nothing`, async ({ page }) => {
      test.setTimeout(180_000);
      await openCrowdedMap(page, locale, width, height, "");
      await expectRestingChrome(page, `${locale} ${width} list open`, width);

      await page.goto(`/${locale}/topology/?e2e=1&guides=off&index=collapsed`);
      await expect(page.getByTestId("agent-activity-bell")).toBeVisible({ timeout: 30_000 });
      await expectRestingChrome(page, `${locale} ${width} list folded`, width);
      await expect(page.getByTestId("agent-activity-status-trigger")).toBeVisible();
      const toggle = page.getByTestId("topology-vault-agent-toggle");
      await expect(toggle).toHaveCount(1);
      await expect(toggle).toHaveAttribute("data-conversation-form", "caret");
      const words = await page.evaluate(() => document.body.innerText);
      expect(words, "the map still says it is analyzing beside the agent").not.toMatch(/지금 분석 중|analyzing now/);
      if (width < 1200) {
        await page.getByTestId("topology-view-3d").click();
        await expect(page.getByTestId("topology-view-menu-recent")).toBeVisible();
        await page.keyboard.press("Escape");
      }
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");

      await page.goto(`/${locale}/topology/?e2e=1&guides=off&index=collapsed&p=capabilities/checkout`);
      await expect(page.getByTestId("topology-node-popover-positioner")).toBeVisible({ timeout: 30_000 });
      await waitForAnimationsDone(page.getByTestId("topology-node-popover-positioner"));
      await waitForAnimationsDone(page.getByTestId("topology-utility-action-lane"));
      await expectNoOverlap(page, `${locale} ${width} inspector`);
      await expectFactWholeOrAbsent(page, `${locale} ${width} inspector`);
    });
  }
}

test("reads as a plain Agent entry with no session, overlapping nothing in either language or width", async ({ page }) => {
  test.setTimeout(180_000);
  await installDesktopRailRuntime(page, crowdedFolder({ session: false }), undefined, { writable: true });
  let mounted = false;
  for (const locale of ["ko", "en"] as const) {
    for (const [width, height] of [[1040, 720], [1512, 900]] as const) {
      await page.setViewportSize({ width, height });
      // The folder is chosen once; later visits restore it.
      if (mounted) await page.goto(`/${locale}/topology/?e2e=1&guides=off`);
      else await openMapOnApp(page, `/${locale}/topology/?e2e=1&guides=off`);
      mounted = true;
      const toggle = page.getByTestId("topology-vault-agent-toggle");
      await expect(toggle).toHaveAttribute("data-conversation-form", "entry", { timeout: 30_000 });
      await expect(toggle).toHaveText(locale === "ko" ? "에이전트" : "Agent");
      await expect(page.getByTestId("agent-activity-status-trigger")).toHaveCount(0);
      await expect(page.getByTestId("map-analysis-chip")).toBeAttached();
      await expectRestingChrome(page, `${locale} ${width} no session`, width);
    }
  }
});

/** Every legend key ends left of the camera group, and no chrome surface meets another. */
async function expectLegendClearOfCamera(page: Page, label: string) {
  const legend = page.getByTestId("map-legend");
  await waitForAnimationsDone(legend);
  await expectNoOverlap(page, label);
  await expectFactWholeOrAbsent(page, label);
  const keys = await legend.locator("[data-legend-key]").evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().right));
  const cameraLeft = (await page.getByTestId("map-camera-group").boundingBox())!.x;
  expect(Math.max(...keys), `${label}: a legend key runs under the camera group`).toBeLessThanOrEqual(cameraLeft);
}

test("seats every legend key of the product's own map at 1040 clear of the camera group, in Flat and Neural", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1040, height: 720 });
  const vault = dogfoodEvidenceVault();
  // The widest legend needs a stale key. A shallow CI checkout gives every file one commit time, so
  // no concept reads stale there; code changed after every document makes the stale key certain.
  const afterEveryDocument = new Date().toISOString();
  for (const [changedPath, change] of Object.entries(vault.changes)) {
    if (change.exists && !changedPath.endsWith(".md")) change.lastChangedAt = afterEveryDocument;
  }
  await installDesktopRailRuntime(page, vault.files, undefined, { replaceFixture: true, gitPathChanges: vault.changes });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off");
  const legend = page.getByTestId("map-legend");
  // Every resting Flat key, the stale one included once the evidence is measured.
  await expect(legend.locator("[data-legend-key]")).toHaveCount(4, { timeout: 60_000 });
  await expect(page.getByTestId("map-camera-group").getByTestId("topology-scope-readout")).toBeVisible();
  await expectLegendClearOfCamera(page, "dogfood Flat 1040");

  await page.getByTestId("topology-view-3d").click();
  await page.getByTestId("topology-view-3d-choice-neural").click();
  await page.keyboard.press("Escape");
  const neural = legend.getByTestId("topology-neural-legend");
  await expect(neural).toHaveAttribute("data-evidence-availability", "measured", { timeout: 30_000 });
  await expect(neural.getByTestId("topology-neural-legend-stale")).toBeVisible();
  await expectLegendClearOfCamera(page, "dogfood Neural 1040");
});
