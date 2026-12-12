import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { LOCALE_META } from '../../../src/i18n/locales';
import { CJK_LOCALES } from '../locales';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';
import { seedFirstRunSeen } from '../first-run-seed';
import { waitForPageSettled, waitFrames } from '../settle';
import { navigateInApp } from "../navigate-in-app";

const VIEWPORTS = [
  { width: 1040, height: 720 },
  { width: 1440, height: 900 },
] as const;

const APP_ROUTES = ['topology', 'library', 'docs', 'architecture', 'agents', 'git', 'projects', 'no-such-page'] as const;
/** The website's pages: the app does not carry them, so they are measured without the runtime. */
/** The website's pages, written out so the app-route runtime check reads them as the public pages they are. */
const websitePages = (locale: string) =>
  [
    ['overview', `/${locale}/overview/?guides=off`],
    ['download', `/${locale}/download/?guides=off`],
  ] as const;
const SETTINGS_PANES = ['screen', 'map', 'notify', 'agents', 'privacy', 'workspace', 'about', 'advanced'] as const;

const SHOTS = process.env.E2E_SWEEP_SHOTS;

/** Moves to a screen inside the app, so the opened folder stays open as it does for a person. */
async function openRoute(page: Page, url: string): Promise<void> {
  await navigateInApp(page, url);
  await page.waitForURL((current) => current.pathname === new URL(url, current).pathname);
}

/** Opens the fixture folder in the app, so every screen is measured with a folder's content on it. */
async function openFolderThen(page: Page, locale: string): Promise<void> {
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, locale);
}

interface Clip {
  readonly text: string;
  readonly tag: string;
  readonly testId: string;
  readonly axis: 'x' | 'y';
  readonly scroll: number;
  readonly client: number;
}

const describeClips = (clips: readonly Clip[]) => clips.map((c) => `${c.axis} ${c.scroll}/${c.client} <${c.tag}> [${c.testId}] ${c.text}`);

async function measure(page: Page): Promise<{ clips: Clip[]; pageScroll: number }> {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const clips: Clip[] = [];
    const root = document.querySelector('[data-testid="app-settings-popover"]') ?? document.body;
    for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      const own = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('')
        .trim();
      if (!own) continue;
      const rect = element.getBoundingClientRect();
      // Only a line with no height is out of sight (an `sr-only` label is 1px square). Text squeezed
      // to no width still stands on its line: a branch name cut to 0px beside its arrow passed here.
      if (rect.height <= 2) continue;
      if (element.closest('[data-testid="docs-editor-path"]')) continue;
      // The folder's own name, not copy: the tree column cuts it with an ellipsis, and the menu it opens shows the whole path.
      if (element.closest('[data-testid="vault-chip-menu-trigger"]')) continue;
      const style = getComputedStyle(element);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      const clipsX = style.overflowX !== 'visible' && element.scrollWidth > element.clientWidth + 1;
      const clipsY = style.overflowY !== 'visible' && style.overflowY !== 'auto' && style.overflowY !== 'scroll' && element.scrollHeight > element.clientHeight + 1;
      if (!clipsX && !clipsY) continue;
      clips.push({
        text: own.slice(0, 60),
        tag: element.tagName.toLowerCase(),
        testId: element.closest('[data-testid]')?.getAttribute('data-testid') ?? '',
        axis: clipsX ? 'x' : 'y',
        scroll: clipsX ? element.scrollWidth : element.scrollHeight,
        client: clipsX ? element.clientWidth : element.clientHeight,
      });
    }
    return { clips, pageScroll: document.documentElement.scrollWidth - window.innerWidth };
  });
}

/**
 * Every CJK locale at the smallest window, where text is likeliest to clip, and the first one again
 * at a wide window, which can switch a layout. One open folder walks every app screen and settings
 * pane as its own soft step, so a clipped screen fails without hiding the ones after it.
 */
const RUNS = CJK_LOCALES.flatMap((locale, index) =>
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
      const { clips, pageScroll } = await measure(page);
      await shot(page, route.replaceAll('/', '-'));
      expect.soft(describeClips(clips), `${route} clips no text`).toEqual([]);
      expect.soft(pageScroll, `${route} scrolls sideways`).toBeLessThanOrEqual(0);
    };

    test('every app screen and settings pane keeps its text whole', async ({ page }) => {
      test.setTimeout(240_000);
      await openFolderThen(page, locale);
      for (const route of APP_ROUTES) {
        await test.step(route, async () => {
          await openRoute(page, `/${locale}/${route}/?guides=off`);
          await measureRoute(page, route);
        });
      }
      await openRoute(page, `/${locale}/topology/?guides=off`);
      await expect(async () => {
        if (!(await page.getByTestId('app-settings-popover').isVisible())) await page.locator('[data-testid="app-settings-trigger"]:visible').first().click();
        await expect(page.getByTestId('app-settings-popover')).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 20_000 });
      for (const pane of SETTINGS_PANES) {
        await test.step(`settings ${pane}`, async () => {
          await page.getByTestId(`app-settings-nav-${pane}`).click();
          await expect(page.getByTestId(`app-settings-pane-${pane}`)).toBeVisible();
          await waitFrames(page, 20);
          const { clips } = await measure(page);
          await shot(page, `settings-${pane}`);
          expect.soft(describeClips(clips), `settings ${pane} clips no text`).toEqual([]);
        });
      }
    });

    test("the website's pages keep their text whole", async ({ page }) => {
      await seedFirstRunSeen(page);
      for (const [route, url] of websitePages(locale)) {
        await test.step(route, async () => {
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          await measureRoute(page, route);
        });
      }
    });
  });
}
