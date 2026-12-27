import { expect, test, type Page } from '@playwright/test';

import { navigateInApp } from '../navigate-in-app';
import { waitForAnimationsDone } from '../settle';
import { pastThePage } from '../pages-fold/narrow-page';
import { agentTurnFolder, openAgentTurnMap } from './agent-turn-on-map';

/** The app's one talk and Moru on the pages beside the map: one address, one conversation, and the page folds for the panel. */

const PAGES = ['forYou', 'changes', 'git', 'architecture', 'agents', 'automations', 'projects'] as const;
/** Pages the rail has no tile for. */
const OFF_THE_RAIL: readonly string[] = ['automations', 'projects'];
const WIDTH = 1040;

const openMap = (page: Page) => openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: WIDTH, height: 720 });
const him = (page: Page) => page.getByTestId('moru');
const panel = (page: Page) => page.getByTestId('agent-talk-panel');
const goTo = async (page: Page, id: string) => {
  if (OFF_THE_RAIL.includes(id)) await navigateInApp(page, `/en/${id}/`);
  else await page.getByTestId(`app-nav-rail-item-${id}`).click();
  await expect(page.locator('html[data-route-crossfade]')).toHaveCount(0);
  await expect(page.locator('[data-page-header-bar]').first()).toBeVisible();
};
const middle = (page: Page, id: string) => page.getByTestId(id).evaluate((figure) => {
  const { left, width, top, bottom } = figure.getBoundingClientRect();
  return { x: left + width / 2, top, bottom };
});

for (const id of PAGES) {
  test(`on ${id} he stands on the title bar clear of its controls, and a press opens the talk beside the page`, async ({ page }) => {
    await openMap(page);
    await page.getByTestId('analysis-workbench-close').click();
    const onTheMap = await middle(page, 'moru');
    await goTo(page, id);
    await expect(him(page)).toBeVisible();
    const onThePage = await middle(page, 'moru');
    expect(onThePage.x, 'he keeps his x on every screen').toBe(onTheMap.x);
    expect(onThePage.bottom).toBeLessThan(onTheMap.top);
    expect(await page.evaluate((x) => [...document.querySelectorAll('[data-page-header-bar] :is(button, a, h1, p, span)')]
      .filter((element) => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().right > x)
      .map((element) => element.textContent), onThePage.x - 30), 'the bar ends before him').toEqual([]);

    await him(page).click();
    await expect(panel(page)).toBeVisible();
    await waitForAnimationsDone(page.locator('body'));
    expect(await pastThePage(page), 'the page ends where the panel begins').toEqual([]);
    expect((await middle(page, 'moru-seated-figure')).x).toBe(onThePage.x);

    await page.keyboard.press('ControlOrMeta+j');
    await expect(him(page)).toBeVisible();
    expect((await middle(page, 'moru')).x).toBe(onThePage.x);
  });
}

test('the conversation of the map goes on beside a page, and one the person hid there is hidden on the map', async ({ page }) => {
  const map = await openMap(page);
  await map.send('What does the map say?');
  await goTo(page, 'agents');
  await expect(panel(page).getByText('What does the map say?')).toBeVisible();
  await map.harness.answer(page, 'It says three things.');
  await expect(panel(page).getByText('It says three things.')).toBeVisible();
  expect(map.harness.agents.count('opened')).toBe(1);

  await page.getByTestId('analysis-workbench-close').click();
  await goTo(page, 'forYou');
  await expect(him(page)).toBeVisible();
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(him(page)).toBeVisible();
  await expect(panel(page)).toBeHidden();
});

test('on a page with a conversation of its own he stands for that one, and the app’s talk waits as it was', async ({ page }) => {
  await openMap(page);
  await goTo(page, 'library');
  await expect(him(page)).toBeVisible();
  await expect(panel(page)).toBeHidden();
  await goTo(page, 'agents');
  await expect(panel(page)).toBeVisible();
});
