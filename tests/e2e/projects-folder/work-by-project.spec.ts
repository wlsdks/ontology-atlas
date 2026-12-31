import { expect, test, type Page } from '@playwright/test';

import type { Opened } from '@/shared/contract/projects-folder';
import type { Wanted } from '@/shared/contract/task-asks';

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

test('means the project of the work on show, and that of the list line it is pressed on', async ({ page }) => {
  const { web } = await threeOpen(page);
  await toWork(page);
  await workRowOf(page, web.name).getByRole('button').first().click();
  await expect(page.getByTestId('work-of-project')).toContainText('shop-web');
  await page.getByTestId('work-new').click();
  await expect(page.getByTestId('work-box-project')).toContainText('shop-web');
  await page.getByRole('button', { name: `New task in ${project(DESKTOP_VAULT_ROOT).name}` }).click();
  await expect(page.getByTestId('work-box-project')).toContainText(project(DESKTOP_VAULT_ROOT).name);
});

test('puts each task under its project, and names the project of another over its task', async ({ page }) => {
  const icon = { kind: 'svg' as const, base64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M4 0 8 8H0z"/></svg>').toString('base64') };
  const { web, blog } = await threeOpen(page, {}, { pictures: { [`${DEV}/blog`]: icon } });
  await toWork(page);
  const signs = page.getByTestId('work-project-row').getByTestId('project-sign');
  await expect(signs.nth(2), 'its own icon, a black figure on a light ground').toHaveAttribute('data-ground', 'light');
  await expect(signs.nth(1), 'a letter where the project ships none').toHaveText('S');
  await expect(page.getByTestId('work-project-name'), 'each open project, in the order of the folder').toHaveText([project(DESKTOP_VAULT_ROOT).name, 'shop-web', 'blog']);
  for (const [sample, name] of [[web, 'shop-web'], [blog, 'blog']] as const) {
    await expect(page.getByTestId('work-project-group').filter({ has: page.getByTestId('work-project-name').getByText(name, { exact: true }) }).getByTestId('work-row')).toHaveCount(1);
    await workRowOf(page, sample.name).getByRole('button').first().click();
    await expect(page.getByTestId('work-of-project')).toContainText(name);
  }
});

test('puts an agent of the project folder on the line of its project, and folds a project away', async ({ page }) => {
  const [inWorktree, inFolder] = [inAtlas(FIVE[0]!), { ...FIVE[1]!, terminal: 'atlas' as const }];
  const nowMs = Date.now();
  const world = monitorWorld(nowMs, [inWorktree, inFolder]);
  const [checkout, worktree, moved] = world.rows;
  await threeOpen(page, {}, {
    rows: [{ ...checkout!, agentProcesses: moved!.agentProcesses }, worktree!],
    sessions: [world.sessions[0]!, { ...world.sessions[1]!, worktreeId: 'main', name: undefined }],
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
  await expect(line.first().getByRole('button').first(), 'its branch stands over it already').toHaveAttribute('title', 'Claude Code');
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
  expect(await name.evaluate((label) => Math.max(...[label, ...label.children].map((part) => part.scrollWidth - part.clientWidth))), 'the name is cut').toBeLessThanOrEqual(0);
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

test('lets the person order the projects by hand and by key, and keeps it', async ({ page }) => {
  await threeOpen(page);
  await toWork(page);
  const names = page.getByTestId('work-project-name');
  const front = project(DESKTOP_VAULT_ROOT).name;
  await expect(names).toHaveText([front, 'shop-web', 'blog']);
  // The tasks come after the projects and push the last one down.
  await expect(page.getByTestId('work-row')).toHaveCount(2);
  const heads = page.getByTestId('work-project-row');
  // Their tasks come after the names, and push down what is below them.
  await expect(page.locator('[data-testid="work-project-group"] [data-row-button]:not([data-testid="work-project-row"])')).toHaveCount(2);
  const [blog, first] = [(await heads.last().boundingBox())!, (await page.getByTestId('work-project-group').first().boundingBox())!];
  const x = blog.x + 60;
  await page.mouse.move(x, blog.y + 20);
  await page.mouse.down();
  await page.mouse.move(x, blog.y - 40, { steps: 6 });
  await page.mouse.move(x, first.y - 10, { steps: 8 });
  await page.mouse.up();
  await expect(names).toHaveText(['blog', front, 'shop-web']);
  await expect(heads.first(), 'the press that ended the drag opened nothing').not.toHaveAttribute('aria-current', 'true');

  await heads.first().focus();
  await page.keyboard.press('Enter');
  await expect(heads.first(), 'a key after the drag is a press').toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('textbox', { name: 'blog, Terminal' }), 'the terminal it opened takes the keyboard').toBeFocused();
  await heads.first().focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(names).toHaveText([front, 'blog', 'shop-web']);
  await expect(page.getByTestId('work-terminal').locator('textarea'), 'the terminal of the project came').toBeAttached();
  await expect(heads.nth(1), 'the keyboard goes with it').toBeFocused();
  await page.getByTestId('all-projects-crumb').click();
  await expect(page.getByTestId('all-projects-headline')).toBeVisible();
  await toWork(page);
  await expect(names).toHaveText([front, 'blog', 'shop-web']);
});

test('leaves a hidden project out, and brings it back while a task in it waits', async ({ page }) => {
  const nowMs = Date.now();
  const [web, blog] = waitingSample([inAtlas(FIVE[0]!), inAtlas(FIVE[1]!)], FIVE[1]!.pid, ['pnpm', 'install'], 60);
  const world = monitorWorld(nowMs, [web!, blog!]);
  await threeOpen(page, {}, { rows: world.rows, sessions: world.sessions, tasks: [taskOf(nowMs, web!, { repository: `${DEV}/shop-web` }), taskOf(nowMs, blog!, { repository: `${DEV}/blog` })] });
  await toWork(page);
  await page.getByTestId('work-new').click();
  const names = page.getByTestId('work-project-name');
  await expect(names).toHaveCount(3);
  await page.getByTestId('work-list-options').click();
  const menu = page.getByTestId('work-list-menu');
  await menu.getByRole('menuitemcheckbox', { name: 'shop-web' }).click();
  await expect(names).toHaveText([project(DESKTOP_VAULT_ROOT).name, 'blog']);
  await menu.getByRole('menuitemcheckbox', { name: 'blog' }).click();
  await expect(menu.getByRole('menuitemcheckbox', { name: 'blog' })).toHaveAttribute('aria-checked', 'false');
  await expect(names, 'one of its tasks waits').toHaveText([project(DESKTOP_VAULT_ROOT).name, 'blog']);
  await menu.getByRole('menuitemcheckbox', { name: 'shop-web' }).click();
  await expect(names).toHaveCount(3);
});

test('makes the list as wide as the person drags it, with the bar over it, and keeps it', async ({ page }) => {
  await threeOpen(page);
  await toWork(page);
  const width = async () => Math.round((await page.getByTestId('work-list').boundingBox())!.width);
  const button = async () => Math.round((await page.getByTestId('work-panel-list').boundingBox())!.x);
  expect(await width()).toBe(280);
  const [edge, at] = [page.getByTestId('work-list-resize'), await button()];
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + 4, 500);
  await page.mouse.down();
  await page.mouse.move(box.x + 64, 500, { steps: 5 });
  expect(await width(), 'while the hand still holds it').toBe(340);
  await page.mouse.move(box.x + 900, 500, { steps: 5 });
  await page.mouse.up();
  expect(await width()).toBe(420);
  expect(await button()).toBe(at + 140);
  await edge.press('ArrowLeft');
  await expect.poll(width).toBe(404);
  await page.setViewportSize({ width: 1040, height: 720 });
  const narrow = (await edge.boundingBox())!;
  await page.mouse.click(narrow.x + 4, 500);
  await page.setViewportSize({ width: 1512, height: 900 });
  await expect.poll(width, 'a press that moved nothing in a narrow window').toBe(404);
  await page.getByTestId('all-projects-crumb').click();
  await toWork(page);
  expect(await width()).toBe(404);
  await edge.dblclick();
  await expect.poll(width).toBe(280);
});

test('lists the agent of a terminal in a project that is not in front, and opens its tab', async ({ page }) => {
  const world = monitorWorld(Date.now(), [FIVE[0]!]);
  await threeOpen(page, {}, { tasks: [], inOtherProject: { folder: `${DEV}/blog`, session: { ...world.sessions[0]!, pid: 7301, state: 'waitingAnswer', name: undefined } } });
  await toWork(page);
  const blog = page.getByTestId('work-project-group').nth(2);
  await blog.getByTestId('work-project-row').click();
  await expect(page.getByTestId('work-tabs')).toBeVisible();
  await page.getByTestId('work-project-row').nth(1).click();

  const row = blog.getByTestId('work-row');
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute('data-waits', 'true');
  await expect(row.getByRole('button').first(), 'without a name it goes by its tool').toHaveAttribute('title', /^Claude Code/);
  await expect(row.locator('[data-stem]')).toHaveAttribute('data-stem', 'own');
  await expect(page.getByTestId('work-row'), 'under no other project').toHaveCount(1);

  await row.getByRole('button').first().click();
  await expect(row.getByRole('button').first()).toHaveAttribute('aria-current', 'true');
  await expect(page.getByTestId('work-tabs').getByRole('tab', { selected: true })).toBeVisible();
});

test('sorts projects into a folder of the person, by the menu, the pointer and the keys, and keeps it', async ({ page }) => {
  await threeOpen(page);
  await toWork(page);
  const box = page.getByTestId('work-folder-box');
  const names = page.getByTestId('work-project-name');
  const inside = box.getByTestId('work-project-name');
  await page.getByTestId('work-project-row').last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to a new folder' }).click();
  await expect(page.getByTestId('work-folder-name')).toBeFocused();
  await page.keyboard.type('Tests');
  await page.keyboard.press('Enter');
  const folder = page.getByTestId('work-folder');
  await expect(folder).toHaveAttribute('title', 'Tests');
  await expect(folder).toBeFocused();
  await expect(inside).toHaveText(['blog']);
  await page.keyboard.press('F2');
  await expect(page.getByTestId('work-folder-name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(folder).toBeFocused();

  const from = (await page.getByTestId('work-project-row').nth(1).boundingBox())!;
  const to = (await box.getByTestId('work-project-row').boundingBox())!;
  await page.mouse.move(from.x + 60, from.y + 24);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, to.y + to.height, { steps: 8 });
  await page.mouse.up();
  await expect(inside, 'dragged under its name').toHaveText(['blog', 'shop-web']);

  await page.getByTestId('work-project-row').last().focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(inside).toHaveText(['shop-web', 'blog']);
  await expect(page.getByTestId('work-project-row').nth(1), 'the keyboard goes along').toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(inside, 'over the name it leaves').toHaveText(['blog']);
  await page.keyboard.press('Alt+ArrowDown');

  await folder.click();
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  await expect(names, 'only the project outside').toHaveCount(1);
  await expect(page.getByTestId('work-folder-works'), 'the agents in it are still told').toHaveText('2');
  await page.reload();
  await expect(folder).toHaveAttribute('title', 'Tests');
  await expect(folder).toHaveAttribute('aria-expanded', 'false');

  await folder.click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Remove folder/ }).click();
  await expect(box).toHaveCount(0);
  await expect(names, 'its projects stay').toHaveCount(3);
  await expect(page.locator('[data-testid=work-project-row]:focus'), 'and the keyboard is on one of them').toHaveCount(1);
});

test('tells in Needs you of a task that asks in another project, and opens it there', async ({ page }) => {
  const blog = taskOf(Date.now(), inAtlas(FIVE[1]!));
  const what: Wanted = { kind: 'command', command: 'pnpm test --run', description: null, inBackground: false, limitMs: null, others: [] };
  await threeOpen(page, {}, { asks: [{ id: 'ask-1', task: blog.id, terminal: blog.terminals[0]!.id, askedAt: new Date(Date.now() - 180_000).toISOString(), elsewhere: null, what }] });
  await page.getByTestId('app-nav-rail').getByRole('link', { name: /Needs you/ }).click();
  const row = page.getByTestId('for-you-row').first();
  await expect(row).toContainText('blog · ');
  await expect(page.getByTestId('for-you-fact-asks')).toContainText('pnpm test --run');
  await page.getByRole('button', { name: 'Show in Work' }).click();
  await expect(workRowOf(page, FIVE[1]!.name!).getByRole('button').first()).toHaveAttribute('aria-current', 'true');
  await expect(page).toHaveURL(new RegExp(`task=${blog.id}`));
});
