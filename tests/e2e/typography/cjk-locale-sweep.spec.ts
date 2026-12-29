import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { LOCALE_META } from '../../../src/i18n/locales';
import { CJK_LOCALES, FIT_LOCALES } from '../locales';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';
import { visitInApp } from '../navigate-in-app';
import { clippedText, isOverflowing, measureOverflow } from '../page-fit';
import { waitForPageSettled, waitFrames } from '../settle';

const VIEWPORTS = [
  { width: 1040, height: 720 },
  { width: 1440, height: 900 },
] as const;

const APP_ROUTES = ['topology', 'library', 'docs', 'architecture', 'agents', 'git', 'projects', 'no-such-page'] as const;
const SETTINGS_PANES = ['screen', 'agents', 'notify', 'map', 'shortcuts', 'privacy', 'workspace', 'about'] as const;

const SHOTS = process.env.E2E_SWEEP_SHOTS;

/** Opens the fixture folder in the app, so every screen is measured with a folder's content on it. */
async function openFolderThen(page: Page, locale: string): Promise<void> {
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, locale);
}

/** Japanese and Chinese first, so the wide window below is theirs, then Korean. */
const LOCALES = [...CJK_LOCALES, ...FIT_LOCALES.filter((locale) => locale === 'ko')];

/**
 * Every CJK locale at the smallest window, where text is likeliest to clip, and the first one again
 * at a wide window, which can switch a layout. One open folder walks every app screen and settings
 * pane as its own soft step, so a clipped screen fails without hiding the ones after it.
 */
const RUNS = LOCALES.flatMap((locale, index) =>
  (index === 0 ? VIEWPORTS : VIEWPORTS.slice(0, 1)).map((viewport) => ({ locale, viewport })),
);

for (const { locale, viewport } of RUNS) {
  const meta = (LOCALE_META as Record<string, { htmlLang: string }>)[locale];
  test.describe(`${locale} ${viewport.width}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await page.setViewportSize(viewport);
    });
    const shot = async (page: Page, name: string) => {
      if (!SHOTS || viewport.width !== 1440) return;
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `${locale}-${name}.png`) });
    };
    const measureRoute = async (page: Page, route: string) => {
      await expect(page.locator('main, [role="main"], body').first()).toBeVisible();
      // A screen that reads the folder shows its loading state first; measuring that measures nothing.
      await waitForPageSettled(page);
      await waitFrames(page, 30);
      await expect(page.locator('html')).toHaveAttribute('lang', meta.htmlLang);
      const clips = await clippedText(page);
      const overflow = await measureOverflow(page);
      await shot(page, route.replaceAll('/', '-'));
      expect.soft(clips, `${route} clips no text`).toEqual([]);
      expect.soft(isOverflowing(overflow), `${route} scrolls sideways: ${JSON.stringify(overflow)}`).toBe(false);
    };

    test('every app screen and settings pane keeps its text whole', async ({ page }) => {
      test.setTimeout(240_000);
      await openFolderThen(page, locale);
      for (const route of APP_ROUTES) {
        await test.step(route, async () => {
          await visitInApp(page, `/${locale}/${route}/?guides=off`);
          await measureRoute(page, route);
          if (route !== 'git') return;
          // The warning beside a document's name is cut by the row around both, which no element's own text shows.
          const cut = await page.getByTestId('git-document-name').evaluateAll((names) =>
            names.map((name) => name.parentElement!).filter((row) => row.scrollWidth > row.clientWidth + 1).map((row) => row.textContent),
          );
          expect.soft(cut, 'a file row keeps the name and its warning whole').toEqual([]);
        });
      }
      await visitInApp(page, `/${locale}/topology/?guides=off`);
      await expect(async () => {
        if (!(await page.getByTestId('app-settings-popover').isVisible())) await page.locator('[data-testid="app-settings-trigger"]:visible').first().click();
        await expect(page.getByTestId('app-settings-popover')).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 20_000 });
      for (const pane of SETTINGS_PANES) {
        await test.step(`settings ${pane}`, async () => {
          await page.getByTestId(`app-settings-nav-${pane}`).click();
          await expect(page.getByTestId(`app-settings-pane-${pane}`)).toBeVisible();
          await waitFrames(page, 20);
          const clips = await clippedText(page);
          await shot(page, `settings-${pane}`);
          expect.soft(clips, `settings ${pane} clips no text`).toEqual([]);
        });
      }
    });
  });
}
