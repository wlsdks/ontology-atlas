import { test } from '@playwright/test';

import { openTerminals } from './terminal-fixture';

test('probe', async ({ page }) => {
  await openTerminals(page, { count: 1 });
  await page.waitForTimeout(1500);
  const seen = await page.evaluate(() => {
    const family = getComputedStyle(document.querySelector('[data-testid=work-agent] .xterm-rows, [data-testid=work-agent] .xterm')!).fontFamily;
    const faces = [...document.fonts].map((face) => `${face.family} ${face.weight} ${face.status}`).filter((face) => /D2|Jet/i.test(face));
    const paper = new OffscreenCanvas(9, 9).getContext('2d')!;
    const onPage = document.createElement('canvas').getContext('2d')!;
    const own = [...document.fonts].find((face) => /D2/i.test(face.family))?.family ?? 'none';
    const jet = [...document.fonts].find((face) => /Jet/i.test(face.family))?.family ?? 'none';
    const widths = [9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28].map((size) => {
      const of = (font: string) => { paper.font = `${size}px ${font}`; onPage.font = paper.font; return [paper.measureText('W').width, onPage.measureText('W').width]; };
      return { size, own: of(own), jet: of(jet) };
    });
    return { ratio: devicePixelRatio, family, own, jet, faces, canvases: document.querySelectorAll('[data-testid=work-agent] canvas').length, widths };
  });
  console.log(`PROBE ${JSON.stringify(seen)}`);
});
