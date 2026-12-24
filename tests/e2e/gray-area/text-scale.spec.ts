import { expect, test, type Locator } from '@playwright/test';

import { waitForAnimationsDone } from '../settle';
import { checkGrayArea, grayAreaPanel, installGrayAreaHarness, openChangedPage } from './harness';

test.use({ launchOptions: { args: ['--blink-settings=defaultFontSize=32,defaultFixedFontSize=26'] } });

/** The control is inside the panel, whole, and what a press at its middle hits. */
async function expectReachable(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  await expect.poll(() => control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const panel = element.closest('[data-testid="gray-area-inspector"]')!.getBoundingClientRect();
    return box.left >= panel.left && box.right <= panel.right && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
}

// The app's smallest window and one wide window.
for (const [width, height] of [[1040, 720], [2560, 1440]] as const) {
  test(`enlarged text keeps the list, the page and every answer within reach at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installGrayAreaHarness(page);
    await checkGrayArea(page);
    const panel = grayAreaPanel(page);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('32px');
    await expectReachable(page.getByTestId('gray-area-evidence'));
    await expectReachable(page.getByTestId('gray-area-recorded-gap').last());
    await openChangedPage(page);
    await waitForAnimationsDone(panel);
    const frame = await panel.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return { above: box.top >= 0, below: box.bottom <= innerHeight };
    });
    expect(frame).toEqual({ above: true, below: true });
    for (const name of ['Show on the map', 'Edit', 'Still right', 'Ask Claude Agent']) {
      await expectReachable(panel.getByRole('button', { name, exact: true }));
    }
  });
}
