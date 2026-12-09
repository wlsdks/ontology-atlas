import { expect, test, type Page } from "@playwright/test";

import { FIXTURE_VAULT } from "../fixture-vault";
import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { openMapOnApp } from "./open-map-on-app";
import { waitForAnimationsDone } from "../settle";

/**
 * The map's floating chrome is one surface per job: the command bar (folder, search, view,
 * recent), the code-analysis fact as ink, the activity group (agent, status, bell) and the camera
 * group (fit, shortcuts). At the two widths a laptop opens, no two of them overlap each other, the
 * concept list or the inspector, and the fact stands whole or not at all.
 */

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const DAY_MS = 86_400_000;

/** A recorded analysis and a live agent with one finished job: the widest chrome the map draws. */
function crowdedFolder(): Record<string, string> {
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
    ".ontology-atlas/agent-activity.json": `${heartbeat}\n`,
  };
}

interface Box { name: string; left: number; top: number; right: number; bottom: number }

/** The visible boxes of the chrome groups and the panels they share the map with. */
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
      ["fact", document.querySelector('[data-testid="map-analysis-chip-trigger"]')],
      ["activity group", document.querySelector('[data-testid="map-activity-group"]')],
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

/** The fact either stands whole on one line or is gone: never clipped by its box. */
async function expectFactWholeOrAbsent(page: Page, label: string) {
  const fact = await page.evaluate(() => {
    const trigger = document.querySelector<HTMLElement>('[data-testid="map-analysis-chip-trigger"]');
    if (!trigger || trigger.hidden || trigger.getClientRects().length === 0) return { shown: false, clipped: false, lines: 0 };
    const root = trigger.closest<HTMLElement>('[data-testid="map-analysis-chip"]')!;
    const rect = trigger.getBoundingClientRect();
    const room = root.getBoundingClientRect();
    return {
      shown: true,
      clipped: trigger.scrollWidth > trigger.clientWidth + 1 || rect.right > room.right + 1,
      lines: trigger.getClientRects().length,
    };
  });
  if (fact.shown) {
    expect(fact.clipped, `${label}: the fact is clipped`).toBe(false);
    expect(fact.lines, `${label}: the fact wraps`).toBe(1);
  }
}

async function openCrowdedMap(page: Page, width: number, height: number, query: string, { bell = true } = {}) {
  await page.setViewportSize({ width, height });
  await installDesktopRailRuntime(page, crowdedFolder(), undefined, { writable: true });
  await openMapOnApp(page, `/en/topology/?e2e=1&guides=off${query}`);
  await expect(page.getByTestId("topology-search-action-lane")).toBeAttached({ timeout: 30_000 });
  // While an inspector owns the right rail the activity group recedes, so only the rest waits for it.
  if (bell) await expect(page.getByTestId("agent-activity-bell"), "the finished job did not reach the bell").toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("map-analysis-chip")).toBeAttached();
}

for (const [width, height] of [[1040, 720], [1512, 900]] as const) {
  test.describe(`map chrome at ${width}`, () => {
    for (const [list, query] of [["folded", "&index=collapsed"], ["open", ""]] as const) {
      test(`groups by job and overlaps nothing with the concept list ${list}`, async ({ page }) => {
        test.setTimeout(120_000);
        await openCrowdedMap(page, width, height, query);
        const label = `${width} list ${list}`;
        await waitForAnimationsDone(page.getByTestId("map-command-bar"));
        await expectNoOverlap(page, label);
        await expectFactWholeOrAbsent(page, label);
        // At rest with a folder open, the top and right chrome are three bordered surfaces.
        await expect(page.locator("[data-chrome-group]:visible")).toHaveCount(3);
      });
    }

    test("overlaps nothing while the inspector owns the right rail", async ({ page }) => {
      test.setTimeout(120_000);
      await openCrowdedMap(page, width, height, "&index=collapsed&p=capabilities/checkout", { bell: false });
      await expect(page.getByTestId("topology-node-popover-positioner")).toBeVisible({ timeout: 30_000 });
      await waitForAnimationsDone(page.getByTestId("topology-node-popover-positioner"));
      await waitForAnimationsDone(page.getByTestId("topology-utility-action-lane"));
      await expectNoOverlap(page, `${width} inspector`);
      await expectFactWholeOrAbsent(page, `${width} inspector`);
    });
  });
}

test("hands the fact to the folder popover header when the bar has no room for it", async ({ page }) => {
  test.setTimeout(120_000);
  await openCrowdedMap(page, 1040, 720, "&index=collapsed");
  const chip = page.getByTestId("map-analysis-chip");
  await expect(chip).toHaveAttribute("data-fact-fit", "hidden");
  await page.getByTestId("topology-folder-chip").getByRole("button").first().click();
  await expect(page.getByTestId("vault-switch-header-fact")).toContainText("7%");
});
