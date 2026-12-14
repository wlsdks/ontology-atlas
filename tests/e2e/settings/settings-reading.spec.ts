import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';
import { openSettings } from './settings-reading-harness';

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

    for (const [locale, query] of [['en', 'API']] as const) {
      test(`search reaches API keys in one press (${locale})`, async ({ page }) => {
        await openSettings(page, locale);
        await page.getByTestId('app-settings-search').fill(query);
        await expect(page.getByTestId('app-settings-search-results')).toBeVisible();
        await page.getByTestId('app-settings-search').press('Enter');
        await expect(page).toHaveURL(/\/agents\/\?(?:.*&)?tab=models/);
      });
    }

    test('What is new, and a guide chapter after it, lead back to the screen the reader left', async ({ page }) => {
      await openSettings(page, 'en');
      await page.keyboard.press('Escape');
      await page.getByTestId('app-nav-rail-item-git').click();
      await expect(page).toHaveURL(/\/en\/git\//);
      await page.locator('[data-testid="app-settings-trigger"]:visible').click();
      await page.getByTestId('app-settings-nav-about').click();
      await page.getByTestId('app-settings-popover').getByText("What's new", { exact: true }).click();
      await page.getByRole('link', { name: 'Guide', exact: true }).first().click();
      await expect(page).toHaveURL(/\/en\/guide\//);
      await page.getByRole('link', { name: 'Back to the app' }).click();
      await expect(page).toHaveURL(/\/en\/git\//);
      await expect(page.getByTestId('app-nav-rail-item-git')).toBeVisible();
    });

    test('the close button stands clear of every pane, however far it is scrolled', async ({ page }) => {
      await openSettings(page, 'ko');
      const close = (await page.getByRole('button', { name: '설정 닫기' }).boundingBox())!;
      for (const section of ['screen', 'map', 'workshop', 'library', 'notify', 'agents', 'privacy', 'workspace', 'about', 'advanced']) {
        await page.getByTestId(`app-settings-nav-${section}`).click();
        const pane = page.getByTestId(`app-settings-pane-${section}`);
        await expect(pane).toBeVisible();
        const contentRight = await pane.evaluate((element) => Math.max(...[...element.children].map((child) => child.getBoundingClientRect().right)));
        expect(contentRight, `${section} runs under the close button`).toBeLessThanOrEqual(close.x);
      }
    });

    test('choosing an expand option leaves the row and its control where they were', async ({ page }) => {
      await openSettings(page, 'en');
      await page.getByTestId('app-settings-nav-map').click();
      for (const row of ['affordance', 'structure']) {
        const options = page.locator(`[data-testid^="app-settings-expand-${row}-"]`);
        const places = new Set<string>();
        for (const option of await options.all()) {
          await option.click();
          await expect(option).toHaveAttribute('aria-checked', 'true');
          places.add(JSON.stringify([await page.locator(`[data-setting-id="expand-${row}"]`).boundingBox(), await page.getByTestId(`app-settings-expand-${row}`).boundingBox()]));
        }
        expect([...places], `${row} moves with its description`).toHaveLength(1);
      }
    });

    test('expanded map controls fit the pane and remain reachable', async ({ page }) => {
      await installDesktopRailRuntime(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await mountDesktopVault(page, 'ko');
      await page.goto('/ko/automations/?guides=off');
      await page.locator('[data-testid="app-settings-trigger"]:visible').click();
      await page.getByTestId('app-settings-nav-map').click();
      for (const section of ['expand', 'footprint']) {
        await page.getByTestId(`app-settings-${section}-detail-toggle`).click();
        const pane = page.getByTestId('app-settings-pane-map');
        const sliders = await pane.getByRole('slider').all();
        expect(sliders.length).toBeGreaterThan(0);
        for (const slider of sliders) {
          await slider.scrollIntoViewIfNeeded();
          const geometry = await slider.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const pane = element.closest('[data-testid^="app-settings-pane-"]')!;
            const bounds = pane.getBoundingClientRect();
            return {
              left: rect.left, right: rect.right, boundsLeft: bounds.left, boundsRight: bounds.right,
              overflow: pane.scrollWidth - pane.clientWidth,
              reachable: document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === element,
            };
          });
          expect(geometry.overflow).toBeLessThanOrEqual(1);
          expect(geometry.left).toBeGreaterThanOrEqual(geometry.boundsLeft);
          expect(geometry.right).toBeLessThanOrEqual(geometry.boundsRight);
          expect(geometry.reachable).toBe(true);
        }
      }
    });
  });
}
