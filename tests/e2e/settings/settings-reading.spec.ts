import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { waitForAnimationsDone } from "../settle";
import { openSettings } from "./settings-reading-harness";
import { TEXT_SIZE_ROOT_PERCENT, TEXT_SIZES, type TextSize } from "../../../src/shared/lib/preferences/text-size";
import { CUT_TEXT, DEFAULT_ROOT_PX, openRouteInApp, TEXT_ZOOM_ROUTES } from "./text-zoom-probes";

// The app's window floor and a common desktop window; phone and tablet widths are not a target.
// The app's window floor, where the sheet and the map controls are tightest.
for (const [width, height] of [[1040, 720]] as const) {
  test.describe(`settings at ${width}`, () => {
    test.use({ viewport: { width, height } });

    test('⌘, opens the sheet, and on an open sheet focuses search', async ({ page }) => {
      await installDesktopRailRuntime(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/en/?guides=off');
      await page.getByTestId('first-run-open').click();
      await expect(page.locator('[data-testid="app-settings-trigger"]:visible')).toHaveAttribute('aria-expanded', 'false');
      await expect(async () => {
        await page.keyboard.press('ControlOrMeta+Comma');
        await expect(page.getByTestId('app-settings-popover')).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      // The sheet grows with the window: 96px narrower and 80px shorter, to 1200 by 960 at most.
      const sheet = (await page.getByTestId('app-settings-popover').boundingBox())!;
      expect(Math.round(sheet.width)).toBe(Math.min(1200, width - 96));
      expect(Math.round(sheet.height)).toBe(Math.min(960, height - 80));
      await page.keyboard.press('ControlOrMeta+Comma');
      await expect(page.getByTestId('app-settings-search')).toBeFocused();
    });

    test('the sheet keeps one size over every pane, and the close button stands clear of each', async ({ page }) => {
      await openSettings(page, 'ko');
      const sheet = page.getByTestId('app-settings-popover');
      await waitForAnimationsDone(sheet);
      const close = (await page.getByRole('button', { name: '설정 닫기' }).boundingBox())!;
      const size = await sheet.boundingBox();
      for (const section of ['screen', 'map', 'workshop', 'library', 'notify', 'agents', 'privacy', 'workspace', 'about', 'advanced']) {
        await page.getByTestId(`app-settings-nav-${section}`).click();
        const pane = page.getByTestId(`app-settings-pane-${section}`);
        await expect(pane).toBeVisible();
        expect(await sheet.boundingBox(), `the sheet moves or changes size over ${section}`).toEqual(size);
        const contentRight = await pane.evaluate((element) => Math.max(...[...element.children].map((child) => child.getBoundingClientRect().right)));
        expect(contentRight, `${section} runs under the close button`).toBeLessThanOrEqual(close.x);
      }
    });
  });
}

test.describe("settings text size", () => {
  /** The largest step: a smaller one, or a wider window, walks the same layouts with more room. */
  const LARGEST = TEXT_SIZES[TEXT_SIZES.length - 1];

  async function seedTextSize(page: Page, size: TextSize) {
    await page.addInitScript((value) => {
      window.localStorage.setItem("atlas.appearance.text-size", value);
    }, size);
  }

  const size = LARGEST;
  const rootPx = (DEFAULT_ROOT_PX * TEXT_SIZE_ROOT_PERCENT[size]) / 100;

  test(`${size} sizes the root before the first paint and keeps rem breakpoints`, async ({ page }) => {
    await seedTextSize(page, size);
    await page.setViewportSize({ width: 1040, height: 720 });
    await openRouteInApp(page, "/ko/docs/?guides=off");
    const state = await page.evaluate(() => ({
      attribute: document.documentElement.getAttribute("data-text-size"),
      root: getComputedStyle(document.documentElement).fontSize,
      remBreakpoint: matchMedia("(min-width: 48rem)").matches,
    }));
    expect(state.attribute).toBe(size);
    expect(state.root).toBe(`${rootPx}px`);
    expect(state.remBreakpoint, "an author-set root must not move rem media queries").toBe(true);
  });

  // The app's window floor, once per screen layout.
  for (const width of [1040] as const) {
    for (const route of TEXT_ZOOM_ROUTES) {
      test(`${size} · ${route} · ${width}px leaves no text cut off`, async ({ page }) => {
        await seedTextSize(page, size);
        await page.setViewportSize({ width, height: 720 });
        await openRouteInApp(page, route);
        await expect(page.locator("main").first()).toBeVisible({ timeout: 30_000 });
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        expect(
          await page.evaluate(() => getComputedStyle(document.documentElement).fontSize),
        ).toBe(`${rootPx}px`);
        const cut = (await page.evaluate(eval(CUT_TEXT))) as string[];
        expect(cut, `text cut off with no way to see the rest:\n${cut.join("\n")}`).toEqual([]);
      });
    }
  }
});
