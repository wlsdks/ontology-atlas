import { expect, test, type Page } from '@playwright/test';

import { installGitBridge, openGit } from '../git/git-bridge';
import { answerRepository, changesWith, rowLike } from '../git/repository-answers';
import { waitForAnimationsDone } from '../settle';

/** Moru was put somewhere on the map. A page's buttons may come to stand there after it is drawn, so on a page he stands on the title line from the first. */

const PUT_ON_THE_MAP = { side: 'right', fromSide: 50, end: 'top', fromEnd: 126 };
const figure = (page: Page) => page.getByTestId('moru-figure');
const feet = (page: Page) => figure(page).evaluate((element) => element.getBoundingClientRect().bottom);
/** Half the 64 of his cell. */
const TO_HIS_MIDDLE = 32;

for (const from of ['agents', 'library']) {
  test(`coming from ${from}, he stands on Git's title line from the first drawing and after the panel`, async ({ page }) => {
    await page.setViewportSize({ width: 1385, height: 868 });
    await page.addInitScript((place) => localStorage.setItem('atlas.moru.place', JSON.stringify(place)), PUT_ON_THE_MAP);
    await installGitBridge(page, { status: { branch: 'feat/charge-in-two-steps', ahead: 0 } });
    await answerRepository(page, { changes: [changesWith(Array.from({ length: 12 }, (_, at) => rowLike('src/app.ts', `src/part-${Math.floor(at / 6)}/file-${at}.ts`)))] });
    await openGit(page);
    await page.getByTestId(`app-nav-rail-item-${from}`).click();
    await expect(page.locator('html[data-route-crossfade]')).toHaveCount(0);
    await page.evaluate(() => {
      const seen = new Set<number>();
      (window as unknown as { __feet: Set<number> }).__feet = seen;
      const look = () => {
        const drawn = document.querySelector('[data-testid="moru-figure"]');
        if (drawn && location.pathname.endsWith('/git/')) seen.add(Math.round(drawn.getBoundingClientRect().bottom));
        requestAnimationFrame(look);
      };
      look();
    });
    await page.getByTestId('app-nav-rail-item-git').click();
    await expect(figure(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Discard' }).first()).toBeVisible();
    await waitForAnimationsDone(page.locator('body'));
    const onArrival = await feet(page);
    expect(await page.evaluate(() => [...(window as unknown as { __feet: Set<number> }).__feet]), 'one place from the first drawing').toEqual([Math.round(onArrival)]);
    await page.getByTestId('moru').click();
    await expect(page.getByTestId('moru-seated')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+j');
    await expect(figure(page)).toBeVisible();
    await waitForAnimationsDone(page.locator('body'));
    expect(await feet(page), 'the same place after the panel').toBe(onArrival);
    const bar = (await page.locator('[data-page-header-bar]').first().boundingBox())!;
    expect(onArrival - TO_HIS_MIDDLE, 'on the title line').toBeLessThan(bar.y + bar.height);
  });
}
