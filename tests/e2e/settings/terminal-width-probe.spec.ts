import { test } from '@playwright/test';

import { openTerminals } from './terminal-fixture';

test('probe', async ({ page }) => {
  await openTerminals(page, { count: 1 });
  await page.waitForTimeout(1000);
  const seen = await page.evaluate(() => {
    const paper = new OffscreenCanvas(9, 9).getContext('2d')!;
    const widthAt = (size: number) => { paper.font = `${size}px "Terminal D2Coding"`; return paper.measureText('W').width; };
    const screen = document.querySelector('[data-testid=work-agent] .xterm-screen')!;
    return { drawn: screen.clientWidth, steps: [14, 18, 20, 24].map((size) => [size, ...[0, 1, 2, 3, 4].map((step) => widthAt(size + step / 64))]) };
  });
  console.log(`PROBE ${JSON.stringify(seen)}`);
});
