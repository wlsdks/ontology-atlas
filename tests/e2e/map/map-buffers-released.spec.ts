import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';
import { waitForMapSettled } from '../settle';

/**
 * A canvas out of the document keeps its pixels until the collector finds it, which WebKit puts off
 * for minutes, so each screen gives its buffers up as it goes. Counted in bytes of the backing
 * stores this page made, never in process size. The largest one a left map may keep is the light
 * sprite every map shares.
 */
const SHARED_SPRITE_BYTES = 256 * 256 * 4;

type Held = { attached: number; offScreen: string[] };

async function recordCanvases(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const made: HTMLCanvasElement[] = [];
    (window as unknown as { __madeCanvases: HTMLCanvasElement[] }).__madeCanvases = made;
    const create = Document.prototype.createElement;
    Document.prototype.createElement = function (this: Document, ...args: Parameters<typeof create>) {
      const element = create.apply(this, args);
      if (element instanceof HTMLCanvasElement) made.push(element);
      return element;
    } as typeof create;
  });
}

function held(page: Page): Promise<Held> {
  return page.evaluate((limit) => {
    const made = (window as unknown as { __madeCanvases: HTMLCanvasElement[] }).__madeCanvases;
    const bytes = (canvas: HTMLCanvasElement) => canvas.width * canvas.height * 4;
    return {
      attached: made.filter((canvas) => canvas.isConnected).reduce((total, canvas) => total + bytes(canvas), 0),
      offScreen: made
        .filter((canvas) => !canvas.isConnected && bytes(canvas) > limit)
        .map((canvas) => `${canvas.dataset.testid ?? 'unnamed'} ${canvas.width}x${canvas.height}`),
    };
  }, SHARED_SPRITE_BYTES);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await recordCanvases(page);
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page);
});

test('the map gives up its buffers when it is left, each time', async ({ page }) => {
  await page.goto('/en/topology/?guides=off&e2e=1');
  await waitForMapSettled(page);
  const rail = page.getByRole('navigation', { name: 'Primary navigation' });
  // Two different screens, so a release that happens only once, or only toward one, fails.
  for (const tile of ['git', 'workStatus'] as const) {
    // The rail's link drops `e2e=1`, so the map it opens has no probe: its sized canvas is the sign.
    await expect
      .poll(async () => (await held(page)).attached, { message: 'the open map draws on a canvas this test can see' })
      .toBeGreaterThan(1440 * 900 * 4 * 0.8);

    await rail.getByTestId(`app-nav-rail-item-${tile}`).click();
    await expect(page.locator('[data-surface-role="map-canvas"]')).toHaveCount(0);
    expect((await held(page)).offScreen, `buffers the map still holds on ${tile}`).toEqual([]);

    await rail.getByTestId('app-nav-rail-item-map').click();
    await expect(page.locator('[data-surface-role="map-canvas"]')).toBeVisible();
    await expect(page.getByTestId('map-navigation-wait')).toHaveCount(0);
  }
});
