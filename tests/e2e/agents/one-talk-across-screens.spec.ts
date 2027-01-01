import { expect, test, type Page } from '@playwright/test';

import { askAgentFileScan } from '../../../scripts/design/look/agent-file-scan-program.mjs';
import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';
import { agentTurnFolder, openAgentTurnMap, type AgentTurnMap } from './agent-turn-on-map';

const WIKI = {
  'sources/orders.md': '# Orders\n\nAn order ships within two days.\n',
  'wiki/orders.md': '---\nkind: document\ntitle: Orders\n---\n\nAn order ships within two days.\n',
};
const openMap = (page: Page): Promise<AgentTurnMap> => openAgentTurnMap(page, { files: { ...agentTurnFolder(), ...WIKI }, locale: 'en', width: 1280, height: 800 });
const panel = (page: Page) => page.getByTestId('agent-talk-panel');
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
const scroller = (page: Page) => page.getByTestId('talk-transcript');

test('the talk is the same one after a visit to Work: its turn, its draft and the place read', async ({ page }) => {
  const map = await openMap(page);
  await map.send('Which orders are late?');
  await map.harness.answer(page, LONG);
  await expect(panel(page)).toHaveAttribute('data-talk-status', 'ready');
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
  expect(await sent(map, page, 'opened')).toBe(1);
});

const GUARD = '.claude/hooks/gone.sh';
const MISSING_GUARD = { '.claude/settings.json': JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: GUARD }] }] } }) };
/** What Harness finds in the project's agent files from now on. */
async function agentFilesAre(page: Page, files: Record<string, string>) {
  const answer = await askAgentFileScan({ files, refused: {}, excludedFolder: null });
  if (!('ok' in answer)) throw new Error(answer.error);
  await page.evaluate((scan) => {
    const runtime = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, ...rest: unknown[]): Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = runtime.invoke.bind(runtime);
    runtime.invoke = (command, ...rest) => (command === 'scan_agent_files' ? Promise.resolve(scan) : inner(command, ...rest));
  }, answer.ok.scan);
}

test('a request Harness wrote into the box is still there after the map, to be sent from either', async ({ page }) => {
  await openMap(page);
  await agentFilesAre(page, MISSING_GUARD);
  await page.getByTestId('app-nav-rail-item-architecture').click();
  await page.setViewportSize({ width: 1040, height: 760 });
  const narrowest = await page.locator('[data-start-row]').evaluateAll((rows) => Math.min(...rows.map((row) => row.children[1]!.getBoundingClientRect().width)));
  expect(narrowest, 'an answer beside the open talk is a column of single letters').toBeGreaterThan(200);
  await page.getByTestId('harness-start-ask').click();
  const box = panel(page).getByRole('textbox');
  await expect(box).toHaveValue(/gone\.sh/);
  await backToMap(page);
  await expect(box).toHaveValue(/gone\.sh/);
  await page.getByTestId('app-nav-rail-item-architecture').click();
  await expect(box).toHaveValue(/gone\.sh/);
});

test('Harness says a guard is back once the turn that restored it ends', async ({ page }) => {
  const map = await openMap(page);
  await agentFilesAre(page, MISSING_GUARD);
  await page.getByTestId('app-nav-rail-item-architecture').click();
  await page.getByTestId('harness-start-ask').click();
  await page.getByTestId('talk-send').click();
  await expect(panel(page)).toHaveAttribute('data-talk-status', 'thinking');
  await agentFilesAre(page, { ...MISSING_GUARD, [GUARD]: 'exit 2\n' });
  await expect(page.getByTestId('harness-start-ask')).toBeVisible();
  await map.harness.answer(page, 'The guard is back.');
  await expect(page.getByTestId('harness-start-ask')).toHaveCount(0);
  await expect(page.locator('[data-start-row="guardrails"]')).toContainText('1 blocking hook');
});

test('the talk beside a screen stands uncovered while the map comes', async ({ page }) => {
  const map = await openMap(page);
  await map.send('Which orders are late?');
  await page.getByTestId('app-nav-rail-item-architecture').click();
  await expect(page).toHaveURL(/\/architecture\//);
  await expect(page.locator('html[data-route-crossfade]')).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  const frames = page.evaluate(() => new Promise<{ coverEnds: number; talkBegins: number }[]>((resolve) => {
    const out: { coverEnds: number; talkBegins: number }[] = [];
    const start = performance.now();
    const tick = () => {
      const cover = document.querySelector('[data-testid="map-navigation-wait"]');
      const talk = document.querySelector('[data-testid="agent-talk-panel"]');
      if (cover && talk) out.push({ coverEnds: cover.getBoundingClientRect().right, talkBegins: talk.getBoundingClientRect().left });
      if (performance.now() - start < 4000 && (cover || out.length === 0)) requestAnimationFrame(tick);
      else resolve(out);
    };
    requestAnimationFrame(tick);
  }));
  await backToMap(page);
  const seen = await frames;
  expect(seen.length, 'no frame had both').toBeGreaterThan(0);
  expect(seen.filter(({ coverEnds, talkBegins }) => coverEnds > talkBegins), 'the cover lay over the talk').toEqual([]);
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
  await expect(panel(page)).toHaveAttribute('data-talk-status', 'ready');
  await mark(page);
  await page.getByTestId('app-nav-rail-item-library').click();
  await page.getByTestId('moru').click();
  await expect(page.locator('[data-testid="agent-talk-panel"]:not([data-kept-agent-parking] *)')).toHaveAttribute('data-talk-status', 'ready');

  await backToMap(page);
  await expect(panel(page)).toHaveCount(1);
  await expect(panel(page)).toHaveAttribute('data-talk-status', 'ready');
  expect(await isSame(page)).toBe(true);
  await expect(panel(page)).toContainText('Two orders are late.');
  await map.send('And which one first?');
  await map.harness.answer(page, 'The older one.');
  await expect(panel(page)).toContainText('The older one.');
  await expect(panel(page)).toContainText('Which orders are late?');
  await expect(panel(page).locator('[data-talk-entry="user"]')).toHaveCount(2);
  const { talks } = map.harness.agents;
  expect(map.harness.agents.count('opened')).toBe(2);
  expect(talks.at(-1)!.id, 'the same conversation').toBe(talks[0]!.id);
});

test('the talk’s code comes only where it has a place, and a press before it is there opens the panel once it has', async ({ page }) => {
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, { files: { ...agentTurnFolder(), ...WIKI } });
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
  await expect(panel(page)).toHaveAttribute('data-talk-status', 'ready');
  await expect(panel(page)).toBeInViewport({ ratio: 1 });
});
