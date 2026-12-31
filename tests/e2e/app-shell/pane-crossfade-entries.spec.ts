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

type PaneFrame = { phase: string | null; opacity: number; fade: string | null; screen: string | null };

/**
 * On every frame the crossfade runs: its phase, the pane's drawn opacity, the fade that runs on it and the route on
 * screen. A slow machine draws no frame between a fade's ends, and the fade itself is there on the first.
 */
async function paneFramesWhile(page: Page, move: () => Promise<void>, arrived: RegExp): Promise<PaneFrame[]> {
  await page.evaluate(() => {
    const target = window as unknown as { __paneFrames: PaneFrame[]; __paneFramesStop: boolean };
    target.__paneFrames = [];
    target.__paneFramesStop = false;
    const tick = () => {
      const pane = document.querySelector('[data-app-shell-pane]');
      const root = document.documentElement;
      if (pane && root.classList.contains('route-crossfade')) {
        target.__paneFrames.push({
          phase: root.getAttribute('data-route-crossfade'),
          opacity: Number(getComputedStyle(pane).opacity),
          fade: pane.getAnimations().filter((each) => each instanceof CSSAnimation).map((each) => each.animationName)[0] ?? null,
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
      await page.keyboard.press('w');
    },
    /\/en\/work-status\//,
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
  for (const [tile, address] of [['changes', /\/changes\//], ['library', /\/library\//], ['git', /\/git\//], ['workStatus', /\/work-status\//]] as const) {
    const frames = await paneFramesWhile(page, () => rail.getByTestId(`app-nav-rail-item-${tile}`).click(), address);
    if (frames.length > 0) crossfades += 1;
  }

  expect(crossfades, 'every move crossfaded the pane').toBe(4);
  expect(await page.evaluate(() => (window as unknown as { __captures: number }).__captures)).toBe(0);
});

test('the map stands whole until the next screen takes its place, seen from its first frame, with or without reduced motion', async ({ page }) => {
  const rail = page.getByRole('navigation', { name: 'Primary navigation' });
  for (const [reducedMotion, tile, address] of [['no-preference', 'changes', /\/en\/changes\//], ['reduce', 'workStatus', /\/en\/work-status\//]] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/en/topology/?guides=off&e2e=1');
    await waitForMapSettled(page);

    const frames = await paneFramesWhile(page, () => rail.getByTestId(`app-nav-rail-item-${tile}`).click(), address);
    const leaving = frames.filter((frame) => frame.phase === 'leaving');
    const arriving = frames.filter((frame) => frame.phase === 'arriving');

    expect(leaving.length, `${reducedMotion}: frames drawn while the next screen is on its way`).toBeGreaterThan(0);
    expect(leaving.filter((frame) => frame.screen !== 'map' || frame.opacity < 1), `${reducedMotion}: the map stands whole`).toEqual([]);
    expect(arriving.some((frame) => frame.fade === 'routePaneArrive'), `${reducedMotion}: the next screen fades in`).toBe(true);
    expect(arriving.filter((frame) => frame.screen === 'map'), `${reducedMotion}: the map is gone when the next screen arrives`).toEqual([]);
    expect(Math.min(...frames.map((frame) => frame.opacity)), `${reducedMotion}: no frame is bare`).toBeGreaterThan(0.25);
  }
});

// The map's chips and panels take presses back from a frame that takes none, so the pane's own
// `pointer-events: none` leaves them live on a screen that is about to go.
test('a leaving pane takes no press, its floating controls included', async ({ page }) => {
  await page.goto('/en/topology/?guides=off&e2e=1');
  await waitForMapSettled(page);

  const { before, after, phase } = await page.evaluate(() => {
    const pane = document.querySelector('[data-app-shell-pane]')!;
    const pressable = () =>
      [...pane.querySelectorAll('button')]
        .filter((button) => {
          const box = button.getBoundingClientRect();
          return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        })
        .map((button) => button.dataset.testid ?? button.getAttribute('aria-label') ?? button.innerText);
    const before = pressable();
    document.querySelector<HTMLElement>('[data-testid="app-nav-rail-item-library"]')!.click();
    return { before, after: pressable(), phase: document.documentElement.getAttribute('data-route-crossfade') };
  });

  expect(before, 'the map at rest takes presses on its controls').toContain('topology-view-3d');
  expect(phase).toBe('leaving');
  expect(after).toEqual([]);
});

// A press while a screen still brightens: a fade that started over would flash the pane in one frame.
// Slowed down so that the fade has frames to sample.
test('a press while a screen brightens lets it go on from the opacity on show', async ({ page }) => {
  await page.goto('/en/agents/?guides=off');
  await expect(page.getByTestId('agents-page')).toBeVisible();

  const { at, after } = await page.evaluate(
    () =>
      new Promise<{ at: number; after: { phase: string | null; opacity: number }[] }>((resolve) => {
        const root = document.documentElement;
        root.style.setProperty('--motion-fast', '900ms');
        root.style.setProperty('--motion-base', '1200ms');
        const pane = document.querySelector('[data-app-shell-pane]')!;
        const press = (id: string) => document.querySelector<HTMLElement>(`[data-testid="app-nav-rail-item-${id}"]`)!.click();
        let at: number | null = null;
        const after: { phase: string | null; opacity: number }[] = [];
        const tick = () => {
          const opacity = Number(getComputedStyle(pane).opacity);
          const now = root.getAttribute('data-route-crossfade');
          if (at !== null) after.push({ phase: now, opacity });
          else if (now === 'arriving' && opacity > 0.45 && opacity < 0.8) {
            at = opacity;
            press('git');
          }
          if (at !== null && now === null) resolve({ at, after });
          else requestAnimationFrame(tick);
        };
        press('changes');
        requestAnimationFrame(tick);
      }),
  );

  const stands = after.slice(0, after.findIndex((frame) => frame.phase === 'arriving'));
  expect(stands.length, 'frames between the press and the next screen').toBeGreaterThan(0);
  expect(Math.min(...stands.map((frame) => frame.opacity)), 'the pane never darkens after the press').toBeGreaterThanOrEqual(at - 0.001);
  await expect(page).toHaveURL(/\/git\//);
});

// A person who presses the wrong tile presses the right one at once: the second press wins at any
// moment of the first one's move, while its screen loads or has just come in.
for (const gap of [0, 90, 190, 260, 400]) {
  test(`a second press ${gap} ms after the first is the one that counts`, async ({ page }) => {
    await page.goto('/en/library/?guides=off');
    const rail = page.getByTestId('app-nav-rail');
    await expect(rail.getByTestId('app-nav-rail-item-library')).toHaveAttribute('aria-current', 'page');
    // The codebase tiles come once the folder is read.
    await expect(rail.getByTestId('app-nav-rail-item-agents')).toBeVisible();
    await expect(rail.getByTestId('app-nav-rail-item-git')).toBeVisible();
    for (const [wrong, meant] of [['agents', 'map'], ['git', 'changes'], ['workStatus', 'map']] as const) {
      await rail.evaluate(
        async (element, press) => {
          const tile = (id: string) => element.querySelector<HTMLElement>(`[data-testid="app-nav-rail-item-${id}"]`)!;
          tile(press.wrong).click();
          if (press.gap > 0) await new Promise((resolve) => setTimeout(resolve, press.gap));
          tile(press.meant).click();
        },
        { wrong, meant, gap },
      );
      await expect(rail.getByTestId(`app-nav-rail-item-${meant}`)).toHaveAttribute('aria-current', 'page');
      await expect(page.getByTestId('map-navigation-wait')).toHaveCount(0);
      await expect(page.locator('html.route-crossfade')).toHaveCount(0);
      // measurement window: the first press's screen must not take the pane back after the second.
      await page.waitForTimeout(400);
      await expect(rail.getByTestId(`app-nav-rail-item-${meant}`)).toHaveAttribute('aria-current', 'page');
    }
  });
}
