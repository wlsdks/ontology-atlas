import { expect, test, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';
import { agentTurnFolder, openAgentTurnMap, type AgentTurnMap } from './agent-turn-on-map';

const WIKI = {
  'sources/orders.md': '# Orders\n\nAn order ships within two days.\n',
  'wiki/orders.md': '---\nkind: document\ntitle: Orders\n---\n\nAn order ships within two days.\n',
};
const openMap = (page: Page): Promise<AgentTurnMap> => openAgentTurnMap(page, { files: { ...agentTurnFolder(), ...WIKI }, locale: 'en', width: 1280, height: 800 });
const panel = (page: Page) => page.getByTestId('acp-chat-panel');
const LONG = Array.from({ length: 60 }, (_, index) => `Checked step ${index + 1}.`).join('\n\n');

const sent = async (map: AgentTurnMap, page: Page, method: string) => (await map.harness.snapshot(page)).calls.filter((call) => call.method === method).length;
const visitWork = async (page: Page) => {
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page).toHaveURL(/\/work-status\//);
};
const backToMap = async (page: Page) => {
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page).toHaveURL(/\/topology\//);
};
const mark = (page: Page) => panel(page).evaluate((node) => { (node as HTMLElement & { __same?: boolean }).__same = true; });
const isSame = (page: Page) => panel(page).evaluate((node) => (node as HTMLElement & { __same?: boolean }).__same === true);
const scroller = (page: Page) => page.getByTestId('acp-chat-transcript');

test('the talk is the same one after a visit to Work: its turn, its draft and the place read', async ({ page }) => {
  const map = await openMap(page);
  await map.send('Which orders are late?');
  await map.harness.answer(page, LONG);
  await expect(panel(page)).toHaveAttribute('data-acp-status', 'ready');
  await panel(page).getByRole('textbox').fill('half a thought');
  await scroller(page).evaluate((list) => { list.scrollTop = 240; });
  await expect.poll(() => scroller(page).evaluate((list) => list.scrollTop)).toBe(240);
  await mark(page);

  await visitWork(page);
  await expect(panel(page)).toBeHidden();
  await backToMap(page);

  await expect(panel(page)).toBeVisible();
  expect(await isSame(page), 'the talk was built again').toBe(true);
  await expect(panel(page).getByRole('textbox')).toHaveValue('half a thought');
  expect(await scroller(page).evaluate((list) => list.scrollTop)).toBe(240);
  expect(await sent(map, page, 'session/new') + await sent(map, page, 'session/load')).toBe(1);
});

test('a turn runs on behind Work and its answer is there on the way back, with the panel where it was', async ({ page }) => {
  const map = await openMap(page);
  await map.send('Which orders are late?');
  await mark(page);
  const before = (await panel(page).boundingBox())!;
  await visitWork(page);
  await map.harness.answer(page, 'Two orders are late.');
  await backToMap(page);
  await expect(panel(page)).toContainText('Two orders are late.');
  expect(await isSame(page)).toBe(true);
  await expect.poll(() => panel(page).boundingBox()).toEqual(before);
});

test('a chat opened in the Library ends the agent of the talk at rest, whose next message goes on in the same conversation', async ({ page }) => {
  const map = await openMap(page);
  await map.send('Which orders are late?');
  await map.harness.answer(page, 'Two orders are late.');
  await expect(panel(page)).toHaveAttribute('data-acp-status', 'ready');
  await mark(page);
  await page.getByTestId('app-nav-rail-item-library').click();
  await page.getByTestId('library-open-conversation').click();
  await expect(page.locator('[data-testid="acp-chat-panel"]:not([data-kept-agent-parking] *)')).toHaveAttribute('data-acp-status', 'ready');

  await backToMap(page);
  await expect(panel(page)).toHaveCount(1);
  await expect(panel(page)).toHaveAttribute('data-acp-status', 'ready');
  expect(await isSame(page)).toBe(true);
  await expect(panel(page)).toContainText('Two orders are late.');
  await map.send('And which one first?');
  await map.harness.answer(page, 'The older one.');
  await expect(panel(page)).toContainText('The older one.');
  await expect(panel(page)).toContainText('Which orders are late?');
  await expect(panel(page).locator('[data-acp-entry="user"]')).toHaveCount(2);
  const { calls } = await map.harness.snapshot(page);
  const loaded = calls.filter(({ method }) => method === 'session/load').at(-1);
  const asked = calls.filter(({ method }) => method === 'session/prompt').map(({ params }) => (params as { params: { sessionId: string } }).params.sessionId);
  expect(asked).toEqual([expect.any(String), expect.any(String)]);
  expect(asked[1]).toBe((loaded?.params as { params: { sessionId: string } }).params.sessionId);
  expect(asked[1], 'the same conversation').toBe(asked[0]);
});

test('the talk’s code comes only where it has a place, and a press before it is there opens the panel once it has', async ({ page }) => {
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, { files: { ...agentTurnFolder(), ...WIKI }, listsConversations: true });
  await openFolderFromFirstRun(page, 'en');
  let asked = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/TalkPiece[^/]*\.(?:tsx|js)/, async (route) => {
    asked += 1;
    await held;
    await route.continue();
  });
  await page.goto('/en/work-status/?guides=off');
  await expect(page.getByTestId('app-nav-rail-item-workStatus')).toHaveAttribute('aria-current', 'page');
  await page.waitForLoadState('networkidle');
  expect(asked, 'on Work, which has no place for it').toBe(0);

  await backToMap(page);
  await expect.poll(() => asked).toBe(1);
  await page.keyboard.press('ControlOrMeta+j');
  await expect(page.locator('main#main')).toHaveAttribute('data-agent-panel-open', 'true');
  await expect(page.locator('[data-app-talk]')).toHaveCount(0);
  release();
  await expect(panel(page)).toHaveAttribute('data-acp-status', 'ready');
  await expect(panel(page)).toBeInViewport({ ratio: 1 });
});
