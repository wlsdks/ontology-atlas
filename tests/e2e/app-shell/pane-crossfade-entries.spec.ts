import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';
import { startSampling, stopSampling } from '../motion-sampler';
import { waitForMapSettled } from '../settle';

const CROSSFADE = [{ name: 'crossfade', selector: 'html.route-crossfade' }];

async function crossfadeRanWhile(page: Page, move: () => Promise<void>, arrived: RegExp): Promise<boolean> {
  await startSampling(page, { tracks: CROSSFADE });
  await move();
  await expect(page).toHaveURL(arrived);
  await expect(page.locator('html.route-crossfade')).toHaveCount(0);
  const recording = await stopSampling(page);
  return recording.tracks.crossfade.some((value) => value !== null);
}

type PaneFrame = { phase: string | null; opacity: number; screen: string | null };

/** On every frame the crossfade runs: its phase, the pane's drawn opacity and the route on screen. */
async function paneFramesWhile(page: Page, move: () => Promise<void>, arrived: RegExp): Promise<PaneFrame[]> {
  await page.evaluate(() => {
    const target = window as unknown as { __paneFrames: PaneFrame[]; __paneFramesStop: boolean };
    target.__paneFrames = [];
    target.__paneFramesStop = false;
    const tick = () => {
      const pane = document.querySelector('[data-app-shell-pane-frame]');
      const root = document.documentElement;
      if (pane && root.classList.contains('route-crossfade')) {
        target.__paneFrames.push({
          phase: root.getAttribute('data-route-crossfade'),
          opacity: Number(getComputedStyle(pane).opacity),
          screen: pane.querySelector('canvas[data-surface-role="map-canvas"]') ? 'map' : location.pathname,
        });
      }
      if (!target.__paneFramesStop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await move();
  await expect(page).toHaveURL(arrived);
  await expect(page.locator('html.route-crossfade')).toHaveCount(0);
  return page.evaluate(() => {
    const target = window as unknown as { __paneFrames: PaneFrame[]; __paneFramesStop: boolean };
    target.__paneFramesStop = true;
    return target.__paneFrames;
  });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page);
});

test('a link inside the pane that leads to another screen crossfades the pane', async ({ page }) => {
  await page.goto('/en/agents/?tab=models&returnTo=changes&guides=off');
  const back = page.locator('[data-app-shell-pane] a[href$="/changes/"]');
  await expect(back).toBeVisible();

  const crossfaded = await crossfadeRanWhile(page, () => back.click(), /\/en\/changes\//);

  expect(crossfaded, 'the pane crossfades from Agents to Changes').toBe(true);
});

test('a destination shortcut crossfades the pane to another screen', async ({ page }) => {
  await page.goto('/en/library/?guides=off');
  // A `G` pressed before the shell installs its listener is not heard; the mark says when it is.
  await expect(page.locator('html')).toHaveAttribute('data-destination-shortcuts', 'live');
  const main = page.locator('main').first();
  await main.focus();
  await expect(main).toBeFocused();

  const crossfaded = await crossfadeRanWhile(
    page,
    async () => {
      await page.keyboard.press('g');
      await page.keyboard.press('a');
    },
    /\/en\/agents\//,
  );

  expect(crossfaded, 'the pane crossfades from Library to Agents').toBe(true);
});

// WebKit keeps every picture a view transition draws until the page goes: 27.5 MB a screen change in
// a 1728 x 1083 window, so ten presses held 275 MB. The fade is on the live pane instead.
test('a tour of the screens captures no picture of any of them', async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as unknown as { __captures: number };
    target.__captures = 0;
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    document.startViewTransition = ((update: () => Promise<void> | void) => {
      target.__captures += 1;
      return start(update);
    }) as typeof document.startViewTransition;
  });
  await page.goto('/en/topology/?guides=off&e2e=1');
  await waitForMapSettled(page);
  const rail = page.getByRole('navigation', { name: 'Primary navigation' });

  let crossfades = 0;
  for (const [tile, address] of [['unknowns', /\/unknowns\//], ['library', /\/library\//], ['git', /\/git\//], ['agents', /\/agents\//]] as const) {
    const frames = await paneFramesWhile(page, () => rail.getByTestId(`app-nav-rail-item-${tile}`).click(), address);
    if (frames.length > 0) crossfades += 1;
  }

  expect(crossfades, 'every move crossfaded the pane').toBe(4);
  expect(await page.evaluate(() => (window as unknown as { __captures: number }).__captures)).toBe(0);
});

test('leaving the map, the map is gone before the next screen draws, with or without reduced motion', async ({ page }) => {
  const rail = page.getByRole('navigation', { name: 'Primary navigation' });
  for (const [reducedMotion, tile, address] of [['no-preference', 'unknowns', /\/en\/unknowns\//], ['reduce', 'agents', /\/en\/agents\//]] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/en/topology/?guides=off&e2e=1');
    await waitForMapSettled(page);

    const frames = await paneFramesWhile(page, () => rail.getByTestId(`app-nav-rail-item-${tile}`).click(), address);
    const leaving = frames.filter((frame) => frame.phase === 'leaving');
    const arriving = frames.filter((frame) => frame.phase === 'arriving');

    expect(leaving.some((frame) => frame.opacity > 0 && frame.opacity < 1), `${reducedMotion}: the map fades out`).toBe(true);
    expect(arriving.some((frame) => frame.opacity > 0 && frame.opacity < 1), `${reducedMotion}: the next screen fades in`).toBe(true);
    expect(leaving.filter((frame) => frame.screen !== 'map' && frame.opacity > 0.05), `${reducedMotion}: no other screen shows while the map leaves`).toEqual([]);
    expect(arriving.filter((frame) => frame.screen === 'map'), `${reducedMotion}: the map is gone when the next screen arrives`).toEqual([]);
  }
});
