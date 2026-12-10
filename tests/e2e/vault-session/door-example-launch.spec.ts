import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';

/*
 * Each launch's example survives a reload as a display preference (`atlas.door.example`), so the
 * next launch draws another. The pick itself is unit tested in `door-examples.test.ts`; this
 * measures the round trip through the browser's storage.
 */
test('a new launch never draws the example the last launch drew', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  let previous: string | null = null;
  for (let launch = 0; launch < 4; launch += 1) {
    if (launch === 0) await page.goto('/en/?guides=off');
    else await page.reload();
    const stage = page.getByTestId('door-stage');
    await expect(stage).toHaveAttribute('data-example-id', /.+/);
    const shown = await stage.getAttribute('data-example-id');
    expect(shown).not.toBe(previous);
    previous = shown;
  }
});
