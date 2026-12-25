import { expect, test, type Page } from '@playwright/test';

import type { Opened } from '@/shared/contract/projects-folder';

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime, storefrontFiles } from '../desktop-rail-arrival-harness';
import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { DEV, fakeProjectsFolder, MIXED, several, smallMap, type FakeFolder, type Presses } from './projects-folder-fixture';

// The screen is in a build made with the switch alone, until tasks can be started in each project.
test.skip(process.env.ATLAS_PUBLIC_SEVERAL_PROJECTS !== 'on', 'run with ATLAS_PUBLIC_SEVERAL_PROJECTS=on');

const cells = (page: Page) => page.getByTestId('all-projects-project');
const cell = (page: Page, name: string) => cells(page).filter({ has: page.getByText(name, { exact: true }) });
const headline = (page: Page) => page.getByTestId('all-projects-headline');
const crumb = (page: Page) => page.getByTestId('all-projects-crumb');
const inFront = (page: Page) => page.getByTestId('vault-switch-chip');

const MAPS = { 'shop-api': smallMap([9, 6, 4]), 'shop-web': smallMap([5, 3]), 'budget-app': 'too-large' } as const;
const FOLDERS = Object.fromEntries([DESKTOP_VAULT_ROOT, ...MIXED.map(({ path }) => path)].map((path) => [path, storefrontFiles()]));

/** With a map open, chooses what the window of `DEV` has ticked. */
async function chooseTicked(page: Page, more: Partial<FakeFolder> = {}): Promise<{ presses: Presses; folder: FakeFolder }> {
  await installDesktopRailRuntime(page, {}, undefined, { folders: FOLDERS });
  const folder: FakeFolder = { picks: [{ folder: DESKTOP_VAULT_ROOT }, { folder: DEV }], looks: [{ kind: 'whole' }], maps: MAPS };
  const presses = await fakeProjectsFolder(page, folder);
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
  await expect(inFront(page)).toBeVisible({ timeout: 30_000 });
  await expect(crumb(page), 'a folder opened alone has nothing above it').toHaveCount(0);
  Object.assign(folder, { looks: [several(MIXED)] }, more);
  await inFront(page).click();
  await page.getByTestId('vault-switch-pick-other').click();
  await page.getByTestId('projects-window-open').click();
  await expect(headline(page)).toHaveText('4 projects');
  return { presses, folder };
}

test('shows what was chosen as small maps, opens one on a press, and leads back', async ({ page }) => {
  const { presses } = await chooseTicked(page);
  await expect(cells(page)).toHaveCount(4);
  await expect(cell(page, 'shop-api').locator('[data-small-map=drawn]')).toBeVisible();
  await expect(cell(page, 'bistro-site')).toContainText('No map yet');
  await expect(cell(page, 'budget-app')).toContainText('Too large to show here');
  expect(presses.maps.filter((path) => path === `${DEV}/bistro-site`)).toEqual([]);

  await cell(page, 'shop-web').click();
  await expect(page).toHaveURL(/\/topology/);
  await expect(inFront(page)).toContainText('shop-web');
  await crumb(page).click();
  await expect(headline(page)).toBeVisible();

  await page.keyboard.press('g');
  await page.keyboard.press('l');
  await expect(page).toHaveURL(/\/library/);
  await expect(crumb(page), 'every title bar has it').toBeVisible();
  await page.goBack();
  await expect(headline(page)).toBeVisible();
});

test('is reached and pressed by keys, and every row is whole at a tablet width', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await chooseTicked(page);
  await page.getByTestId('all-projects-choose').focus();
  await page.keyboard.press('Tab');
  await expect(cells(page).first()).toBeFocused();
  for (const box of await cells(page).evaluateAll((all) => all.map((one) => ({ is: one.scrollWidth, has: one.clientWidth })))) expect(box.is).toBeLessThanOrEqual(box.has);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/topology/);
  await expect(inFront(page)).toContainText('shop-web');
});

test('choosing again shows what is open ticked, and closing the window changes nothing', async ({ page }) => {
  const { presses } = await chooseTicked(page);
  await page.getByTestId('all-projects-choose').click();
  await expect(page.getByTestId('projects-window-open')).toHaveText('Open 4');
  await expect(page.getByTestId('projects-window').locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('projects-window')).toHaveCount(0);
  await expect(cells(page)).toHaveCount(4);
  expect(presses.changes).toHaveLength(1);
  expect(presses.picks, 'no panel of the system opens').toBe(2);
});

test('goes from this screen to the map where one alone is chosen', async ({ page }) => {
  await chooseTicked(page);
  await page.getByTestId('all-projects-choose').click();
  await page.getByRole('button', { name: 'Open only blog' }).click();
  await expect(page).toHaveURL(/\/topology/);
  await expect(inFront(page)).toContainText('blog');
  await expect(crumb(page)).toHaveCount(0);
});

const LAUNCH = '/Users/probe/Ontology Atlas/launch';
const beside = (...paths: string[]): Opened => ({ folder: DEV, projects: paths.map((path) => ({ name: path.split('/').at(-1)!, path, above: '', isGone: false })), moved: [], new: [], isLooking: false, isKept: true });

/** An agent at work in `launch`, which was open with `shop-web` when Atlas quit. */
async function agentAtWork(page: Page) {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {});
  const folder: FakeFolder = { picks: [{ folder: LAUNCH }], looks: [{ kind: 'whole' }], maps: {}, closed: beside(LAUNCH, `${DEV}/shop-web`) };
  const presses = await fakeProjectsFolder(page, folder);
  await page.goto('/en/');
  await page.getByTestId('first-run-open').click();
  await page.getByTestId('topology-vault-agent-toggle').click();
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('acp-chat-send').click();
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');
  return { harness, presses, folder, chat };
}

test('what was open together stands together again after a restart, and an agent goes on while the person looks', async ({ page }) => {
  const { harness, presses, folder, chat } = await agentAtWork(page);
  expect(presses.reopened).toEqual([LAUNCH]);
  await crumb(page).click();
  await expect(cell(page, 'launch')).toContainText('AI is working');
  await harness.ask(page, { toolCallId: 'one', title: 'Run a check', kind: 'execute', status: 'pending', rawInput: { command: 'ls' } });
  await expect(headline(page)).toHaveText('AI is waiting for your answer in launch');
  await expect(cells(page).first()).toContainText('launch');

  await cell(page, 'shop-web').click();
  const question = page.getByTestId('all-projects-ends-chat');
  await expect(question).toContainText('AI is waiting for your answer in launch.');
  await expect(question.getByRole('button', { name: 'Stay' })).toBeFocused();
  await question.getByRole('button', { name: 'Stay' }).click();
  await expect(question).toHaveCount(0);

  // Choosing again, with the project in front among the chosen, ends nothing.
  folder.looks = [several([{ ...MIXED[0]!, name: 'launch', path: LAUNCH }, { ...MIXED[1]! }])];
  await page.getByTestId('all-projects-choose').click();
  await expect(page.getByTestId('projects-window-open')).toHaveText('Open 2');
  await expect(page.getByTestId('projects-window-ends-chats')).toHaveCount(0);
  await page.getByTestId('projects-window-open').click();
  await expect(page.getByTestId('projects-window')).toHaveCount(0);

  await cell(page, 'launch').click();
  await expect(chat).toBeVisible();
  await harness.answer(page, 'Two pages went stale while you looked around.');
  await expect(chat.getByText('Two pages went stale while you looked around.')).toBeVisible();
});

test('says that nothing is open, with the way to choose', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { folders: FOLDERS });
  const presses = await fakeProjectsFolder(page, { picks: [null], looks: [] });
  await page.goto('/en/all-projects/?guides=off&e2e=1');
  await expect(page.getByRole('heading', { name: 'No project is open' })).toBeVisible();
  await page.getByTestId('all-projects-choose').click();
  await expect.poll(() => presses.picks).toBe(1);
  await expect(page.getByRole('heading', { name: 'No project is open' })).toBeVisible();
});
