import { expect, test, type Page } from '@playwright/test';

import type { Opened } from '@/shared/contract/projects-folder';

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { FIVE, monitorWorld, waitingSample } from '../monitor-sessions-fixture';
import { inAtlas, taskOf, workRowOf } from '../work-screen-fixture';
import { installWorkStatusBridge } from '../work-status-bridge';
import { DEV, fakeProjectsFolder, type FakeFolder } from './projects-folder-fixture';

const project = (path: string) => ({ name: path.split('/').at(-1)!, path, above: '', isGone: false });
/** The folder in front, and two beside it. */
const THREE: Opened = { folder: DEV, projects: [DESKTOP_VAULT_ROOT, `${DEV}/shop-web`, `${DEV}/blog`].map(project), moved: [], new: [], isLooking: false, isKept: true };
const start = (page: Page) => page.getByTestId('work-box-start');
const toWork = (page: Page) => page.getByTestId('app-nav-rail').getByRole('link', { name: 'Work', exact: true }).click();

/** Three projects are open, a task works in each of the last two, and what a start was asked with is kept. */
async function threeOpen(page: Page, more: Partial<FakeFolder> = {}, { rows, ...work }: Partial<NonNullable<Parameters<typeof installWorkStatusBridge>[3]>> & { rows?: Parameters<typeof installWorkStatusBridge>[1] } = {}) {
  const nowMs = Date.now();
  const [web, blog] = [inAtlas(FIVE[0]!), inAtlas(FIVE[1]!)];
  const world = monitorWorld(nowMs, []);
  await installDesktopRailRuntime(page);
  await fakeProjectsFolder(page, { picks: [{ folder: DESKTOP_VAULT_ROOT }], looks: [{ kind: 'whole' }], closed: THREE, ...more });
  await installWorkStatusBridge(page, rows ?? world.rows, world.activity, {
    over: true,
    system: 'macos',
    tasks: [taskOf(nowMs, web, { repository: `${DEV}/shop-web` }), taskOf(nowMs, blog, { repository: `${DEV}/blog` })],
    ...work,
  });
  await page.addInitScript(() => {
    type Invoke = (command: string, input?: Record<string, unknown>, options?: unknown) => Promise<unknown>;
    const shell = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __starts: unknown[] };
    const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
    shell.__starts = [];
    shell.__TAURI_INTERNALS__.invoke = async (command, input, options) => {
      if (command !== 'started_work_start') return below(command, input, options);
      shell.__starts.push(input?.repositoryPath);
      return { is: 'refused', why: { is: 'notSaved' }, left: { folder: null, branch: null } };
    };
  });
  await page.setViewportSize({ width: 1512, height: 900 });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByTestId('all-projects-crumb')).toBeVisible();
  return { web, blog };
}
const starts = (page: Page) => page.evaluate(() => (window as unknown as { __starts: unknown[] }).__starts);

test('starts nothing from all projects before one is chosen, and then in that one', async ({ page }) => {
  await threeOpen(page);
  await page.getByTestId('all-projects-crumb').click();
  await expect(page.getByTestId('all-projects-headline')).toBeVisible();
  await toWork(page);
  await page.getByTestId('work-project-row').last().click();
  await expect(page.getByTestId('work-tabs'), 'its terminals, though no project is in front').toBeVisible();
  await expect(page.getByTestId('work-project-row').last()).toHaveAttribute('aria-current', 'true');
  await page.getByTestId('work-new').click();
  await page.getByTestId('work-box-text').fill('Fix the sign-in');
  await expect(start(page)).toBeDisabled();
  await expect(page.getByTestId('work-box-agent'), 'who takes the words').toHaveText('Claude Code');
  await page.getByTestId('work-box-text').press('Enter');
  expect(await starts(page)).toEqual([]);

  await page.getByTestId('work-box-projects').getByRole('button', { name: 'blog' }).click();
  await expect(page.getByTestId('work-box-project')).toContainText('blog');
  await start(page).click();
  await expect.poll(() => starts(page)).toEqual([`${DEV}/blog`]);
  // What was refused goes back to the box, for the same project.
  await expect(page.getByTestId('work-box-text')).toHaveValue('Fix the sign-in');
  await expect(page.getByTestId('work-box-project')).toContainText('blog');
});

test('means the project the person comes from', async ({ page }) => {
  await threeOpen(page);
  await toWork(page);
  await page.getByTestId('work-new').click();
  await expect(page.getByTestId('work-box-project')).toContainText(project(DESKTOP_VAULT_ROOT).name);
});

test('puts each task under its project, and the project over its terminal', async ({ page }) => {
  const { web, blog } = await threeOpen(page);
  await toWork(page);
  await expect(page.getByTestId('work-project-name'), 'each open project, in the order of the folder').toHaveText([project(DESKTOP_VAULT_ROOT).name, 'shop-web', 'blog']);
  for (const [sample, name] of [[web, 'shop-web'], [blog, 'blog']] as const) {
    await expect(page.getByTestId('work-project-group').filter({ has: page.getByTestId('work-project-name').getByText(name, { exact: true }) }).getByTestId('work-row')).toHaveCount(1);
    await workRowOf(page, sample.name).getByRole('button').first().click();
    await expect(page.getByTestId('work-project-line')).toContainText(name);
  }
});

test('puts an agent of the project folder on the line of its project, and folds a project away', async ({ page }) => {
  const [inWorktree, inFolder] = [inAtlas(FIVE[0]!), { ...FIVE[1]!, terminal: 'atlas' as const }];
  const nowMs = Date.now();
  const world = monitorWorld(nowMs, [inWorktree, inFolder]);
  const [checkout, worktree, moved] = world.rows;
  await threeOpen(page, {}, {
    rows: [{ ...checkout!, agentProcesses: moved!.agentProcesses }, worktree!],
    sessions: [world.sessions[0]!, { ...world.sessions[1]!, worktreeId: 'main' }],
    tasks: [taskOf(nowMs, inWorktree, { repository: DESKTOP_VAULT_ROOT })],
    inOwnTerminal: [inFolder.pid],
  });
  await toWork(page);
  // The page a task starts on opens the project's terminal.
  await page.getByTestId('work-new').click();
  const front = page.getByTestId('work-project-group').first();
  const line = front.getByTestId('work-row');
  await expect(line).toHaveCount(2);
  await expect(line.first().locator('[data-stem]')).toHaveAttribute('data-stem', 'own');
  await expect(line.last().locator('[data-stem]')).toHaveAttribute('data-stem', 'worktree');

  await line.first().getByRole('button').first().click();
  await expect(line.first().getByRole('button').first()).toHaveAttribute('aria-current', 'true');
  await expect(front.getByTestId('work-project-row'), 'its tab is open, not the folder as such').not.toHaveAttribute('aria-current', 'true');

  await front.getByTestId('work-project-fold').click();
  await expect(line).toHaveCount(0);
  await expect(front.getByTestId('work-project-works')).toHaveText('2');
  await front.getByTestId('work-project-fold').click();
  await expect(line).toHaveCount(2);
});

test('marks an agent of the project folder that waits, not its project, once its tab is open', async ({ page }) => {
  const [inFolder] = waitingSample([{ ...FIVE[1]!, terminal: 'atlas' }], FIVE[1]!.pid, ['pnpm', 'install'], 60);
  const world = monitorWorld(Date.now(), [inFolder!]);
  await threeOpen(page, {}, {
    rows: [{ ...world.rows[0]!, agentProcesses: world.rows[1]!.agentProcesses }],
    sessions: [{ ...world.sessions[0]!, worktreeId: 'main' }],
    tasks: [],
    inOwnTerminal: [inFolder!.pid],
  });
  await toWork(page);
  await page.getByTestId('work-new').click();
  const front = page.getByTestId('work-project-group').first();
  const row = front.getByTestId('work-row').getByRole('button').first();
  await expect(front.getByTestId('work-row')).toHaveAttribute('data-waits', 'true');
  await row.click();
  await expect(page.getByTestId('work-tabs')).toBeVisible();
  await expect(row).toHaveAttribute('aria-current', 'true');
  await expect(front.getByTestId('work-project-row')).not.toHaveAttribute('aria-current', 'true');
});

test('keeps the open project named in the title bar over the narrow list', async ({ page }) => {
  await threeOpen(page);
  await toWork(page);
  const name = page.getByTestId('vault-switch-chip').locator('[data-chip-label]');
  await expect(name).toBeVisible();
  expect(await name.evaluate((label) => label.scrollWidth - label.clientWidth), 'the name is cut').toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'All projects' }).click();
  await expect(page.getByTestId('all-projects-headline')).toBeVisible();
});

test('says what is new once on the way up, and opens it with the others', async ({ page }) => {
  const folder: Partial<FakeFolder> = { closed: { ...THREE, new: [project(`${DEV}/api`)] } };
  await threeOpen(page, folder);
  await expect(page.getByTestId('all-projects-news-dot')).toBeVisible();
  await page.getByTestId('all-projects-crumb').click();
  await expect(page.getByTestId('all-projects-news')).toContainText('New project: api');
  await page.getByTestId('all-projects-news-open').click();
  await expect(page.getByTestId('all-projects-news-open')).toBeEnabled();
});
