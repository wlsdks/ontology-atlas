import { test } from '@playwright/test';

import { openTerminals } from './terminal-fixture';

test('probe', async ({ page }) => {
  await openTerminals(page, { count: 1 });
  await page.waitForTimeout(1000);
  const seen = await page.evaluate(() => {
    const paper = new OffscreenCanvas(9, 9).getContext('2d')!;
    return [14, 14.002, 14.0078, 14.015625, 14.03125, 18, 18.015625, 20.015625, 24.015625].map((size) => {
      paper.font = `${size}px "Terminal D2Coding"`;
      return [size, paper.measureText('W').width];
    });
  });
  console.log(`PROBE ${JSON.stringify(seen)}`);
});
