import { expect, test, type Page } from "@playwright/test";

import { ON_A_MAC } from "../browsers-of-each-system";
import { RAIL_WIDTH_PX, type RailNames } from "../../../src/shared/lib/preferences/rail-names";
import { installDesktopRailRuntime, mountDesktopVault, NATIVE_LATENCY_MS } from "../desktop-rail-arrival-harness";
import { installGitBridge } from "../git/git-bridge";
import { FIXTURE_OVERVIEW } from "../organization/organization-bridge";
import { openToday } from "../organization/organization-screen-harness";
import { setTextSize, SMALLEST_WINDOW } from "../page-fit";
import { waitForPageSettled } from "../settle";

// This computer stands on the rail on a Mac alone.
test.use({ userAgent: ON_A_MAC });

/** The left rail with icons alone, the default, and with names, which Settings keeps. */

const WINDOWS = [
  { width: 1728, height: 1085 },
  { width: 1920, height: 1050 },
  { width: 1040, height: 720 },
] as const;

const ANY_LABEL = ".atlas-tooltip";
const tile = (page: Page, id: string) => page.getByTestId(`app-nav-rail-item-${id}`);
/** Pages keep hidden triggers of their own. */
const settingsTile = (page: Page) => page.getByTestId("app-nav-rail").getByTestId("app-settings-trigger");
const label = (page: Page, id: string) => page.locator(ANY_LABEL).getByTestId(`app-nav-rail-hint-${id}`);

/** Every box a hover must leave where it was. */
const boxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="app-nav-rail"], [data-testid^="app-nav-rail-item-"], [data-testid="app-settings-trigger"], #main, h1')].map((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return [left, top, width, height].join();
    }));

const railWidth = (page: Page) => page.getByTestId("app-nav-rail").evaluate((rail) => rail.getBoundingClientRect().width);

/** Records every width the rail, or the frame that waits for it, is drawn at from the document's first frame. */
async function recordWidths(page: Page) {
  await page.addInitScript(() => {
    const seen = new Set<string>();
    (window as unknown as { __railWidths: Set<string> }).__railWidths = seen;
    const look = () => {
      for (const id of ["vault-opening-rail-reserve", "app-nav-rail"]) {
        const width = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().width;
        if (width) seen.add(`${id} ${width}`);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}
const recordedWidths = (page: Page) => page.evaluate(() => [...(window as unknown as { __railWidths: Set<string> }).__railWidths].sort());

for (const viewport of WINDOWS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test("the rail is 52px of icons, its names still spoken, and a two-digit count leaves Git's icon whole", async ({ page }) => {
      await installGitBridge(page, { changedFiles: 42 });
      await mountDesktopVault(page);
      await expect(page.getByTestId("app-nav-rail-badge-git")).toHaveText("42");
      expect(await railWidth(page)).toBe(52);
      await expect(tile(page, "architecture")).toHaveAccessibleName("Harness");
      await expect(tile(page, "git")).toHaveAccessibleName("Git, 42");
      const drawn = await page.getByTestId("app-nav-rail").evaluate((rail) => {
        const icon = rail.querySelector('[data-testid="app-nav-rail-item-git"] svg')!.getBoundingClientRect();
        const badge = rail.querySelector('[data-testid="app-nav-rail-badge-git"]')!.getBoundingClientRect();
        return {
          // Ink begins two of the glyph's twenty units below its box.
          coveredInk: Math.max(0, badge.bottom - (icon.top + icon.height * 0.1)),
          isOnRail: badge.right <= rail.getBoundingClientRect().right,
          words: [...rail.querySelectorAll('[data-testid^="app-nav-rail-item-"] > span:not(.sr-only)')].filter((part) => (part.textContent ?? "").match(/[a-z]/i)).length,
          narrowest: Math.min(...[...rail.querySelectorAll('[data-testid^="app-nav-rail-item-"]')].map((entry) => entry.getBoundingClientRect().height)),
        };
      });
      expect(drawn).toMatchObject({ isOnRail: true, words: 0 });
      expect(drawn.coveredInk, "the count covers the icon").toBeLessThan(0.5);
      expect(drawn.narrowest, "an entry is easy to miss").toBe(44);
    });

    test("pointing at a tile shows its name alone, the next follows at once, and nothing moves", async ({ page }) => {
      await installDesktopRailRuntime(page);
      await mountDesktopVault(page);
      await waitForPageSettled(page);
      const still = await boxes(page);
      await tile(page, "map").hover();
      await expect(label(page, "map")).toHaveText(/^MapGM$/);
      expect(await boxes(page)).toEqual(still);
      await tile(page, "architecture").hover();
      // Opened with no wait of its own.
      await expect(page.locator(ANY_LABEL)).toHaveAttribute("data-state", "instant-open");
      await expect(page.locator(ANY_LABEL)).toHaveCount(1);
      await expect(label(page, "architecture")).toContainText("Harness");
      await settingsTile(page).hover();
      await expect(page.locator(ANY_LABEL)).toHaveCount(1);
      await expect(page.locator(ANY_LABEL).getByTestId("app-settings-trigger-label")).toContainText("Settings");
      expect(await boxes(page)).toEqual(still);
      const outside = await page.locator(ANY_LABEL).evaluate((panel) => {
        const { left, top, right, bottom } = panel.getBoundingClientRect();
        return left < 52 || top < 0 || right > innerWidth || bottom > innerHeight;
      });
      expect(await page.locator(ANY_LABEL).evaluate((panel) => panel.getBoundingClientRect().height), "the label takes more than one line").toBeLessThan(40);
      expect(outside, "the last tile's label leaves the window or covers the rail").toBe(false);
      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      await expect(page.locator(ANY_LABEL)).toHaveCount(0);
    });

    test("the keyboard reaches each name, Escape puts it away, and a press goes through it", async ({ page }) => {
      await installDesktopRailRuntime(page);
      await mountDesktopVault(page);
      await waitForPageSettled(page);
      await tile(page, "map").focus();
      await page.keyboard.press("Tab");
      await expect(tile(page, "architecture")).toBeFocused();
      await expect(label(page, "architecture")).toBeVisible();
      await expect(page.locator(ANY_LABEL)).toHaveCount(1);
      await expect(tile(page, "architecture")).toHaveAccessibleDescription("What your agent reads, what stops it, and what checks it");
      expect(await page.locator(ANY_LABEL).evaluate((panel) => {
        const { left, top, width, height } = panel.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, top + height / 2)?.closest("[data-radix-popper-content-wrapper]") === null;
      }), "the label takes a press meant for the page").toBe(true);
      await page.keyboard.press("Escape");
      await expect(page.locator(ANY_LABEL)).toHaveCount(0);
      await expect(tile(page, "architecture")).toBeFocused();

      const settings = settingsTile(page);
      await settings.focus();
      await expect(page.locator(ANY_LABEL)).toHaveCount(1);
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("app-settings-popover")).toBeVisible();
      await expect(page.locator(ANY_LABEL)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("app-settings-popover")).toHaveCount(0);
      await expect(settings).toBeFocused();
      await expect(page.locator(ANY_LABEL), "closing the sheet raised a label that takes the next Escape").toHaveCount(0);
    });

    test("Settings keeps the names, at once and after a restart", async ({ page }) => {
      await installDesktopRailRuntime(page);
      await mountDesktopVault(page);
      await settingsTile(page).click();
      const choice = (value: RailNames) => page.getByTestId(`app-settings-rail-names-${value}`);
      await expect(choice("icons")).toHaveAttribute("aria-checked", "true");
      await choice("names").click();
      await expect.poll(() => railWidth(page)).toBe(64);
      await expect(tile(page, "architecture").getByText("Harness", { exact: true })).toHaveCSS("position", "static");
      await expect.poll(() => page.getByTestId("app-nav-rail").evaluate((rail) => {
        const mark = rail.querySelector('[data-testid="app-nav-rail-active-indicator"]')!.getBoundingClientRect();
        const lit = rail.querySelector('[data-active="true"] > span')!.getBoundingClientRect();
        return Math.round(Math.abs(mark.left - lit.left) + Math.abs(mark.width - lit.width) + Math.abs(mark.top - lit.top) + Math.abs(mark.height - lit.height));
      }), "the mark is off the tile that changed its size").toBe(0);
      await page.reload();
      await expect(tile(page, "map")).toBeVisible();
      expect(await railWidth(page)).toBe(64);
      await settingsTile(page).click();
      await choice("icons").click();
      await expect.poll(() => railWidth(page)).toBe(52);
    });

    for (const names of ["icons", "names"] as const) {
      test(`the rail is one width from the first frame, waiting or drawn, with ${names}`, async ({ page }) => {
        await page.addInitScript((value) => window.localStorage.setItem("atlas.appearance.rail-names", value), names);
        await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
        await mountDesktopVault(page);
        await recordWidths(page);
        await page.goto("/en/git/?guides=off");
        await expect(page.getByTestId("git-bar")).toBeVisible({ timeout: 30_000 });
        const width = RAIL_WIDTH_PX[names];
        expect(await recordedWidths(page)).toEqual([`app-nav-rail ${width}`, `vault-opening-rail-reserve ${width}`]);
      });
    }
  });
}

const RAILS: Record<string, { open: (page: Page) => Promise<unknown>; tiles: number }> = {
  codebase: { tiles: 11, open: async (page) => { await installDesktopRailRuntime(page); await mountDesktopVault(page); } },
  wiki: { tiles: 6, open: async (page) => { await installDesktopRailRuntime(page, { "wiki/refunds.md": "# Refund rules\n\nRefunds take five days.\n" }, undefined, { replaceFixture: true }); await mountDesktopVault(page); } },
  organization: { tiles: 11, open: (page) => openToday(page, FIXTURE_OVERVIEW) },
  "no-folder": { tiles: 5, open: async (page) => { await installDesktopRailRuntime(page); await page.goto("/en/work-status/?guides=off"); } },
};

for (const [kind, { open, tiles }] of Object.entries(RAILS)) {
  test(`every place of the ${kind} rail is in reach in the smallest window with the largest text`, async ({ page }) => {
    await page.setViewportSize(SMALLEST_WINDOW);
    await setTextSize(page, "larger");
    await open(page);
    await expect(page.locator('[data-testid^="app-nav-rail-item-"]')).toHaveCount(tiles);
    expect(await railWidth(page)).toBe(52);
    const outOfReach = await page.getByTestId("app-nav-rail").evaluate((rail) => {
      const pane = rail.querySelector("nav")!.getBoundingClientRect();
      const entries = [...rail.querySelectorAll('[data-testid^="app-nav-rail-item-"]')].filter((entry) => {
        const { top, bottom } = entry.getBoundingClientRect();
        return top < pane.top || bottom > pane.bottom + 0.5;
      });
      const settings = rail.querySelector('[data-testid="app-settings-trigger"]')!.getBoundingClientRect();
      return [...entries.map((entry) => entry.textContent), ...(settings.bottom > innerHeight ? ["Settings"] : [])];
    });
    expect(outOfReach).toEqual([]);
  });
}

for (const size of ["default", "larger"] as const) {
  test(`entries never overlap and a 99+ count stays clear of the entry above, ${size} text`, async ({ page }) => {
    await page.setViewportSize(SMALLEST_WINDOW);
    await setTextSize(page, size);
    await installGitBridge(page, { changedFiles: 1043 });
    await mountDesktopVault(page);
    await expect(page.getByTestId("app-nav-rail-badge-git")).toHaveText("99+");
    const clear = await page.getByTestId("app-nav-rail").evaluate((rail) => {
      const entries = [...rail.querySelectorAll('[data-testid^="app-nav-rail-item-"]')];
      const box = (element: Element) => element.getBoundingClientRect();
      const git = entries.findIndex((entry) => entry.getAttribute("data-testid")!.endsWith("-git"));
      return {
        overlaps: entries.slice(1).filter((entry, index) => box(entry).top < box(entries[index]!).bottom).length,
        air: box(rail.querySelector('[data-testid="app-nav-rail-badge-git"]')!).top - box(entries[git - 1]!).bottom,
      };
    });
    expect(clear.overlaps).toBe(0);
    expect(clear.air, "the count reaches the entry above").toBeGreaterThanOrEqual(0);
  });
}
