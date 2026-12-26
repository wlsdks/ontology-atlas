import { expect, test, type Page } from '@playwright/test';

import { agentTurnFolder, openAgentTurnMap, type AgentTurnMap } from './agent-turn-on-map';

const openMap = (page: Page): Promise<AgentTurnMap> => openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1280, height: 800 });
const panel = (page: Page) => page.getByTestId('acp-chat-panel');
const LONG = Array.from({ length: 60 }, (_, index) => `Checked step ${index + 1}.`).join('\n\n');

const sent = async (map: AgentTurnMap, page: Page, method: string) => (await map.harness.snapshot(page)).calls.filter((call) => call.method === method).length;
const visitGit = async (page: Page) => {
  await page.getByTestId('app-nav-rail-item-git').click();
  await expect(page).toHaveURL(/\/git\//);
};
const backToMap = async (page: Page) => {
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page).toHaveURL(/\/topology\//);
};
const mark = (page: Page) => panel(page).evaluate((node) => { (node as HTMLElement & { __same?: boolean }).__same = true; });
const isSame = (page: Page) => panel(page).evaluate((node) => (node as HTMLElement & { __same?: boolean }).__same === true);
const scroller = (page: Page) => page.getByTestId('acp-chat-transcript');

test('the talk is the same one after a visit to Git: its turn, its draft and the place read', async ({ page }) => {
  const map = await openMap(page);
  await map.send('Which orders are late?');
  await map.harness.answer(page, LONG);
  await expect(panel(page)).toHaveAttribute('data-acp-status', 'ready');
  await panel(page).getByRole('textbox').fill('half a thought');
  await scroller(page).evaluate((list) => { list.scrollTop = 240; });
  await expect.poll(() => scroller(page).evaluate((list) => list.scrollTop)).toBe(240);
  await mark(page);

  await visitGit(page);
  await expect(panel(page)).toBeHidden();
  await backToMap(page);

  await expect(panel(page)).toBeVisible();
  expect(await isSame(page), 'the talk was built again').toBe(true);
  await expect(panel(page).getByRole('textbox')).toHaveValue('half a thought');
  expect(await scroller(page).evaluate((list) => list.scrollTop)).toBe(240);
  expect(await sent(map, page, 'session/new') + await sent(map, page, 'session/load')).toBe(1);
});

test('a turn runs on behind Git and its answer is there on the way back, with the panel where it was', async ({ page }) => {
  const map = await openMap(page);
  await map.send('Which orders are late?');
  await mark(page);
  const before = (await panel(page).boundingBox())!;
  await visitGit(page);
  await map.harness.answer(page, 'Two orders are late.');
  await backToMap(page);
  await expect(panel(page)).toContainText('Two orders are late.');
  expect(await isSame(page)).toBe(true);
  await expect.poll(() => panel(page).boundingBox()).toEqual(before);
});
