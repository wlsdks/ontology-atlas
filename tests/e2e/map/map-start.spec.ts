import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../library-work-harness';
import { MAP_CHAT_DOOR } from '../map-chat-door';

/** The Map before its first concept: what it says of the folder, and what it shows of the agent's work. */

const code = (folder: string, count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`${folder}/file-${index}.ts`, `export const value${index} = ${index};\n`]));
/** The name of Atlas's folder is taken by other files, so the first map is made in the code folder itself. */
const TAKEN = { 'atlas/build.py': 'print("build")\n' };
const SHOP = { 'README.md': '# Shop\n\nAn online shop.\n', ...code('src/orders', 6), ...code('src/payments', 5), ...code('src/catalog', 4), ...code('tests', 2) };

async function openCode(page: Page, files: Record<string, string> = SHOP): Promise<LibraryWorkHarness> {
  await page.setViewportSize({ width: 1440, height: 900 });
  const harness = await installLibraryWorkHarness(page, { files });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await expect(page, 'code opens on Work, where its tasks are handed out').toHaveURL(/\/work-status\//);
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page.getByTestId('map-start')).toHaveAttribute('data-stage', 'ready', { timeout: 30_000 });
  return harness;
}

const folder = (page: Page, path: string) => page.locator(`[data-folder="${path}"]`);
const reads = (id: string, path: string, status: 'in_progress') => ({ toolCallId: id, title: 'Read', kind: 'read', status, rawInput: { file_path: `/Users/probe/Ontology Atlas/launch/${path}` } });

test('the first map of an opened code folder is made beside the code, after one question', async ({ page }) => {
  await openCode(page);
  await page.getByTestId('map-start-build').click();
  await expect(page.getByTestId('build-from-code-path')).toContainText('launch/atlas');
  await page.getByTestId('build-from-code-cancel').click();
  await expect(page.getByTestId('map-start')).toHaveAttribute('data-stage', 'ready');
});

test('by hand, the map is made beside the code and its form opens, and the ready agent is sent nothing', async ({ page }) => {
  const harness = await openCode(page);
  await page.getByTestId('map-start-by-hand').click();
  await expect(page.getByTestId('build-from-code-path')).toContainText('launch/atlas');
  await expect(page.getByTestId('build-from-code-agent-reads')).toHaveCount(0);
  await page.getByTestId('build-from-code-go').click();
  await expect(page.getByTestId('create-node-form')).toBeVisible();
  expect((await harness.snapshot(page)).calls.filter(({ method }) => method === 'asked')).toEqual([]);
});

test('what a talk about the code left beside it is no map: it still opens on Work, and the first map is still asked about', async ({ page }) => {
  await openCode(page, { ...SHOP, '.ontology-atlas/.gitignore': '*\n' });
  await page.getByTestId('map-start-build').click();
  await expect(page.getByTestId('build-from-code-path')).toContainText('launch/atlas');
});

test('a code folder shows its own folders, and the agent\'s reading and its stop show on them', async ({ page }) => {
  const harness = await openCode(page, { ...SHOP, ...TAKEN });
  const start = page.getByTestId('map-start');
  // A README beside code is no document to count, and code is no customer's organization.
  await expect(start).toHaveAttribute('data-holds', 'code');
  await expect(page.getByTestId('map-start-organization')).toHaveCount(0);
  for (const path of ['src', 'src/orders', 'src/payments', 'src/catalog', 'tests']) await expect(folder(page, path)).toHaveCount(1);

  await page.getByTestId('topology-view-3d').click();
  const menu = page.getByTestId('topology-view-3d-menu');
  await expect(menu.getByRole('radio')).toHaveCount(3);
  await expect(menu.getByRole('button'), 'nothing to brighten, group or arrange yet').toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.getByTestId('map-start-build').click();
  await expect(start).toHaveAttribute('data-stage', 'drawing');
  await harness.tool(page, reads('one', 'src/orders/file-1.ts', 'in_progress'));
  await expect(folder(page, 'src/orders')).toHaveAttribute('data-reading', 'true');
  await expect(page.getByTestId('map-start-body')).toContainText('src/orders/file-1.ts');
  await harness.tool(page, reads('two', 'src/payments/file-0.ts', 'in_progress'));
  await expect(folder(page, 'src/payments')).toHaveAttribute('data-reading', 'true');
  await expect(folder(page, 'src/orders')).toHaveAttribute('data-read', 'true');
  await expect(folder(page, 'src/orders')).not.toHaveAttribute('data-reading');

  await test.step('leaving the Map and coming back finds the same work', async () => {
    await page.getByTestId('app-nav-rail-item-library').click();
    await expect(page).toHaveURL(/\/library\//);
    await page.getByTestId('app-nav-rail-item-map').click();
    await expect(start).toHaveAttribute('data-stage', 'drawing');
    await expect(folder(page, 'src/orders')).toHaveAttribute('data-read', 'true');
    // The conversation stays put away, and what its agent reads still shows here.
    await harness.tool(page, reads('three', 'src/catalog/file-0.ts', 'in_progress'));
    await expect(folder(page, 'src/catalog')).toHaveAttribute('data-reading', 'true');
  });

  await page.getByTestId('map-start-stop').click();
  await expect(start).toHaveAttribute('data-stage', 'ended');
  await expect(start.getByRole('heading')).toHaveText('Stopped');
  await expect(page.getByTestId('map-start-build')).toBeEnabled();
});

test('a talk whose code does not come says so, and one press later the first request is on its way', async ({ page }) => {
  const TALK_CODE = /\/TalkPiece[^/]*\.(?:tsx|js)/;
  await page.route(TALK_CODE, (route) => route.abort());
  const harness = await openCode(page, { ...SHOP, ...TAKEN });
  const prompts = async () => (await harness.snapshot(page)).calls.filter(({ method }) => method === 'asked').length;
  await page.getByTestId('map-start-build').click();
  await expect(page.getByText('This panel could not be opened.')).toBeVisible();
  expect(await prompts()).toBe(0);
  await page.unroute(TALK_CODE);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('agent-talk-panel')).toBeVisible();
  await expect(page.getByTestId('agent-talk-panel').locator('[data-talk-entry="user"]')).toHaveCount(1);
  await expect(page.getByTestId('map-start')).toHaveAttribute('data-stage', 'drawing');
  expect(await prompts()).toBe(1);
});

test('a first map asked for before the talk\'s code is there is given back when the map is left, and not sent on the way back', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/TalkPiece[^/]*\.(?:tsx|js)/, async (route) => {
    await held;
    await route.continue();
  });
  const harness = await openCode(page, { ...SHOP, ...TAKEN });
  await expect(page.getByTestId('topology-vault-agent-toggle'), 'a door to the talk while Moru cannot be drawn').toBeVisible();
  await page.getByTestId('map-start-build').click();
  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  await expect(page.getByText('Read the code and build the first map')).toBeVisible();
  release();
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready');
  expect((await harness.snapshot(page)).calls.filter(({ method }) => method === 'asked')).toEqual([]);
  await expect(page.getByTestId('map-start')).toHaveAttribute('data-stage', 'ready');
});

test('a question asked on an empty map is not called a first map', async ({ page }) => {
  await openCode(page, { ...SHOP, ...TAKEN });
  await page.getByTestId(MAP_CHAT_DOOR).click();
  const box = page.getByTestId('agent-talk-panel').getByRole('textbox');
  await box.fill('What is in this folder?');
  await box.press('Enter');
  await expect(page.getByTestId('agent-talk-panel').getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(page.getByTestId('map-start')).toHaveAttribute('data-stage', 'ready');
});

test('an empty folder starts with a project, and the map tools come with it', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, writable: true });
  await page.goto('/ko/?guides=off');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByTestId('map-start')).toHaveAttribute('data-holds', 'nothing');
  await expect(page.getByTestId('topology-index-panel')).toHaveCount(0);
  await page.getByTestId('map-start-first-project').click();
  await page.getByTestId('create-node-title').fill('Shop');
  await page.getByTestId('create-node-title').press('Enter');
  await expect(page.locator('canvas[data-surface-role="map-canvas"]')).toBeVisible();
  await expect(page.getByTestId('topology-index-panel')).toBeVisible();
  await expect(page.getByTestId('map-start')).toHaveCount(0);
});
