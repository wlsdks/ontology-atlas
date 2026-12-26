import { expect, test, type Page } from '@playwright/test';

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime, storefrontFiles } from '../desktop-rail-arrival-harness';
import { DEV, fakeProjectsFolder, found, MIXED, project, several, unread, type FakeFolder, type Presses } from './projects-folder-fixture';

// The window is in a build made with the switch alone, until tasks can be started in each project.
const windowOf = (page: Page) => page.getByTestId('projects-window');
const openButton = (page: Page) => page.getByTestId('projects-window-open');
const rowOf = (page: Page, place: string) => page.locator(`[data-path="${DEV}/${place}"]`);
const rows = (page: Page) => page.getByTestId('project-row');
const press = (page: Page, name: string | RegExp) => windowOf(page).getByRole('button', { name, exact: typeof name === 'string' }).click();

const FOLDERS = Object.fromEntries([DESKTOP_VAULT_ROOT, DEV, `${DEV}/mine`, ...MIXED.map(({ path }) => path)].map((path) => [path, storefrontFiles()]));

async function pickOther(page: Page) {
  await page.getByTestId('vault-switch-chip').click();
  await page.getByTestId('vault-switch-pick-other').click();
}

/** With a map open, picks a folder for which `looks` are told. */
async function pick(page: Page, { picks = [{ folder: DEV }], looks, ...rest }: FakeFolder): Promise<{ presses: Presses; folder: FakeFolder }> {
  await installDesktopRailRuntime(page, {}, undefined, { folders: FOLDERS });
  const folder: FakeFolder = { picks: [{ folder: DESKTOP_VAULT_ROOT }, ...picks], looks: [{ kind: 'whole' }] };
  const presses = await fakeProjectsFolder(page, folder);
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByTestId('vault-switch-chip')).toBeVisible({ timeout: 30_000 });
  await expect(windowOf(page)).toHaveCount(0);
  Object.assign(folder, { looks, ...rest });
  Object.assign(presses, { asOne: 0, picks: 1 });
  await pickOther(page);
  return { presses, folder };
}

/** The folder on screen, and whether the window left it alone. */
const openFolder = (page: Page) => page.getByTestId('vault-switch-chip');
const isAsBefore = async (page: Page) => {
  await expect(windowOf(page)).toHaveCount(0);
  await expect(openFolder(page)).toContainText(DESKTOP_VAULT_ROOT.split('/').at(-1)!);
};
const opens = (page: Page, name: string) => expect(openFolder(page)).toContainText(name);
const standTogether = (page: Page, count: number) => expect(page.getByTestId('all-projects-headline')).toHaveText(`${count} projects`);

test.describe('a folder of several projects', () => {
  test('asks which to open: names first, then what sets each apart, and opens what stays ticked', async ({ page }) => {
    const { presses } = await pick(page, { looks: [several(unread(MIXED), { stage: { kind: 'names' } }), several(MIXED)] });
    await expect(page.getByRole('dialog', { name: '13 projects in ~/dev' })).toBeVisible();
    await expect(openButton(page)).toHaveText('Open 4');
    await expect(rowOf(page, 'shop-api')).toContainText('Java');
    await expect(rowOf(page, 'old-laptop/shop-api')).toContainText('copy of shop-api');
    await expect(rowOf(page, 'old-bot')).toContainText('no Git');
    await expect(rowOf(page, 'thesis').getByRole('checkbox')).not.toBeChecked();

    await rowOf(page, 'shop-web').getByTestId('project-name').click();
    await rowOf(page, 'blog').getByRole('checkbox').press('Space');
    await openButton(page).click();
    await standTogether(page, 4);
    await expect(windowOf(page)).toHaveCount(0);
    expect(presses.changes).toEqual([{ kind: 'only', paths: ['shop-api', 'budget-app', 'clients/bistro-site', 'blog'].map((place) => `${DEV}/${place}`) }]);
    expect(presses.asOne, 'the folder itself is not opened').toBe(0);
  });

  test('opens one alone from its row', async ({ page }) => {
    const { presses } = await pick(page, { looks: [several(MIXED)] });
    await press(page, 'Open only blog');
    await opens(page, 'blog');
    expect(presses.changes).toEqual([{ kind: 'only', paths: [`${DEV}/blog`] }]);
  });

  test('works by keys alone: arrows and Space tick, a slash searches, Enter opens, Escape leaves', async ({ page }) => {
    const { presses } = await pick(page, { looks: [several(MIXED)] });
    await expect(windowOf(page)).toBeVisible();
    await page.keyboard.press('/');
    const find = page.getByRole('searchbox');
    await expect(find).toBeFocused();
    await page.keyboard.type('clients go');
    await expect(rows(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(rowOf(page, 'clients/acme-api').getByRole('checkbox')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(openButton(page)).toHaveText('Open 5');
    await page.keyboard.press('Enter');
    expect(presses.changes, 'nothing opens by a key while ticked rows are out of sight').toEqual([]);
    await page.keyboard.press('ArrowUp');
    await expect(find).toBeFocused();
    await find.fill('');
    for (let at = 0; at < 60; at += 1) await page.keyboard.press('Tab');
    expect(await windowOf(page).evaluate((window) => window.contains(document.activeElement)), 'the focus stays in the window').toBe(true);
    await page.keyboard.press('Escape');
    await isAsBefore(page);
    await pickOther(page);
    await expect(openButton(page)).toHaveText('Open 4');
    await page.keyboard.press('Enter');
    await standTogether(page, 4);
    expect(presses.changes).toHaveLength(1);
  });

  test('says when nothing matches the search, and clears it', async ({ page }) => {
    await pick(page, { looks: [several(MIXED)] });
    await page.getByRole('searchbox').fill('invoice');
    await expect(windowOf(page)).toContainText('No project here matches');
    await page.keyboard.press('Enter');
    await expect(windowOf(page).getByRole('button', { name: /How this list was sorted/ }), 'nor can rows out of sight be ticked').toHaveCount(0);
    await press(page, 'Clear the search');
    await expect(page.getByRole('searchbox')).toBeFocused();
    await expect(rows(page).first()).toBeVisible();
  });

  test('shows 300 as the recent ones and two counts, and the focus goes to the rows a count unfolds', async ({ page }) => {
    const many = Array.from({ length: 300 }, (_, at) => project(`p-${at}`, at < 7 ? { daysAgo: at } : at < 190 ? { daysAgo: 40 + at } : { worked: { kind: 'only-fetched' } }));
    await pick(page, { looks: [several(many)] });
    await expect(rows(page)).toHaveCount(7);
    await expect(page.getByRole('region', { name: 'Only downloaded' })).toContainText('110');
    await page.getByTestId('show-older').press('Enter');
    await expect(rowOf(page, 'p-7').getByRole('checkbox')).toBeFocused();
    await expect(rows(page)).toHaveCount(190);
    await expect(openButton(page), 'the buttons stay on screen').toBeInViewport();
  });

  test('shows 46 of one folder as one row, whose tick takes them all', async ({ page }) => {
    const services = Array.from({ length: 46 }, (_, at) => project(`tickets/s-${at}`, { daysAgo: at < 4 ? at : 60 + at }));
    await pick(page, { looks: [several([...services, project('blog', { daysAgo: 2 })])] });
    const folder = page.getByTestId('projects-folder-row');
    const tick = folder.getByRole('checkbox').first();
    await expect(folder).toContainText('4 of 46 chosen');
    await expect(tick).toHaveJSProperty('indeterminate', true);
    await folder.getByText('tickets').first().click();
    await expect(openButton(page)).toHaveText('Open 47');
    await expect(tick).toBeChecked();
    await folder.getByText('tickets').first().click();
    await expect(openButton(page)).toHaveText('Open 1');
    await folder.getByRole('button', { name: /unfold/i }).click();
    await rowOf(page, 'tickets/s-9').getByRole('checkbox').check();
    await expect(openButton(page)).toHaveText('Open 2');
  });

  test('says how the list was sorted, and takes every tick away at once', async ({ page }) => {
    await pick(page, { looks: [several(MIXED)] });
    await press(page, /How this list was sorted/);
    await expect(windowOf(page).getByRole('listitem')).toHaveCount(5);
    await press(page, 'Tick all');
    await expect(openButton(page)).toHaveText('Open 13');
    await press(page, 'Untick all');
    await expect(openButton(page)).toBeDisabled();
    await expect(openButton(page)).toHaveText('Pick something to open');
  });

  test('does not open what is not downloaded', async ({ page }) => {
    await pick(page, { looks: [several([project('here', { daysAgo: 1 }), project('in-the-cloud', { isHere: false, isTicked: true })])] });
    await expect(openButton(page)).toHaveText('Open 1');
    await expect(rowOf(page, 'in-the-cloud').getByRole('checkbox')).toBeDisabled();
    await expect(rowOf(page, 'in-the-cloud').getByRole('button')).toHaveCount(0);
  });

  test('says what it did not see, and leads to the page where a folder is allowed', async ({ page }) => {
    const { presses, folder } = await pick(page, { looks: [several(MIXED.slice(0, 3), { refused: 3, slow: 2, isDeeper: true, stage: { kind: 'done', ended: 'too-many' }, looked: 20_000 })] });
    const lines = page.getByTestId('projects-window-not-seen');
    await expect(lines.locator('p')).toHaveCount(4);
    test.skip(!(await lines.getByRole('button').count()), 'the page is opened on a Mac alone');
    await lines.getByRole('button').click();
    expect(presses.settings).toBe(1);
    folder.looks = [several(MIXED.slice(0, 5))];
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(rows(page), 'what was allowed there shows without another pick').toHaveCount(5);
  });

  test('adds a project by hand, ticked, and says so where it cannot', async ({ page }) => {
    const { folder } = await pick(page, { looks: [several(MIXED.slice(0, 3))], added: { refused: 'projects-not-inside' } });
    await press(page, 'Add one by hand');
    await expect(windowOf(page).getByRole('alert')).toBeVisible();
    folder.added = `${DEV}/deep/down/invoice`;
    folder.looks = [several([...MIXED.slice(0, 3), project('deep/down/invoice')])];
    await press(page, 'Add one by hand');
    await expect(rowOf(page, 'deep/down/invoice').getByRole('checkbox')).toBeChecked();
    await expect(windowOf(page).getByRole('alert')).toHaveCount(0);
  });

  test('says why the chosen ones did not open, and stays with the same ticks', async ({ page }) => {
    const { folder } = await pick(page, { looks: [several(MIXED)], refusesChange: 'projects-all-gone' });
    await openButton(page).click();
    await expect(windowOf(page).getByRole('alert')).toBeVisible();
    await expect(openButton(page)).toHaveText('Open 4');
    folder.refusesChange = undefined;
    await openButton(page).click();
    await standTogether(page, 4);
  });

  test('opens nothing once it was closed while it opened', async ({ page }) => {
    const { promise, resolve } = Promise.withResolvers<void>();
    await pick(page, { looks: [several(MIXED)], holdsChange: promise });
    await openButton(page).click();
    await expect(openButton(page)).toHaveAttribute('aria-busy', 'true');
    await page.getByTestId('projects-window-close').click();
    resolve();
    await isAsBefore(page);
    await pickOther(page);
    await standTogether(page, 4);
  });
});

test.describe('a slow disk', () => {
  test('lets what was found be ticked while it is read, keeps the order the person saw, and stops on a press', async ({ page }) => {
    const { presses, folder } = await pick(page, { looks: [several(unread(MIXED.slice(3, 8)), { stage: { kind: 'names' } })], isEndless: true });
    await expect(page.getByRole('heading', { name: '5 projects in ~/dev so far' })).toBeVisible();
    await expect(page.getByTestId('project-line-waits')).toHaveCount(5);
    await expect(openButton(page)).toBeDisabled();
    await expect(windowOf(page)).toContainText('The disk is slow', { timeout: 5_000 });
    const before = await rows(page).evaluateAll((all) => all.map((row) => row.getAttribute('data-path')));
    await rowOf(page, 'thesis').getByRole('checkbox').check();
    const height = (await rows(page).first().boundingBox())!.height;
    folder.looks = [several(MIXED.slice(3, 8), { stage: { kind: 'done', ended: 'stopped' } })];
    await press(page, 'Stop here');
    expect(presses.stops).toBe(1);
    await expect(rowOf(page, 'thesis')).toContainText('Python');
    expect(await rows(page).evaluateAll((all) => all.map((row) => row.getAttribute('data-path')))).toEqual(before);
    expect((await rows(page).first().boundingBox())!.height, 'no row moves as its line comes').toBe(height);
    await expect(openButton(page), 'only what the person ticked').toHaveText('Open 1');
  });

  test('keeps every row under the pointer where it is while more are found and read', async ({ page }) => {
    const names = (count: number) => several(unread(MIXED.slice(0, count)), { stage: { kind: 'names' }, looked: count * 9 });
    const { folder } = await pick(page, { looks: [names(3)], isEndless: true });
    await rowOf(page, 'budget-app').hover();
    const topOf = async (place: string) => (await rowOf(page, place).boundingBox())!.y;
    const at = await topOf('budget-app');
    folder.looks = [names(13)];
    await expect(rows(page)).toHaveCount(13);
    await expect(windowOf(page)).toContainText('117 folders looked at');
    expect(await topOf('budget-app')).toBe(at);
    folder.isEndless = false;
    folder.looks = [several([...MIXED].reverse())];
    await expect(openButton(page)).toHaveText('Open 4');
    const older = page.getByRole('region', { name: 'Older' });
    await expect(older).toHaveCount(0);
    await page.mouse.move(2, 2);
    await expect(older, 'it is put in order once the pointer is elsewhere').toBeVisible();
  });

  test('says that it looks before a first name comes, with a way out', async ({ page }) => {
    await pick(page, { looks: [{ kind: 'nothing', found: found([], { stage: { kind: 'names' } }) }], isEndless: true });
    await expect(page.getByTestId('projects-window-looking')).toBeVisible();
    await page.getByTestId('projects-window-close').click();
    await isAsBefore(page);
  });
});

test.describe('a folder with nothing to choose', () => {
  for (const [name, look] of [['one project', { kind: 'one', path: `${DEV}/shop-api` }], ['a folder of documents', { kind: 'whole' }]] as const) {
    test(`${name} opens as today, with no window`, async ({ page }) => {
      await page.addInitScript(() => {
        new MutationObserver(() => {
          if (document.querySelector('[data-testid=projects-window]')) document.documentElement.dataset.sawWindow = '';
        }).observe(document, { subtree: true, childList: true });
      });
      const { presses } = await pick(page, { looks: [look] });
      await opens(page, look.kind === 'one' ? 'shop-api' : 'dev');
      expect(presses).toMatchObject({ asOne: 1, changes: [] });
      await expect(page.locator('html')).not.toHaveAttribute('data-saw-window');
    });
  }

  test('no project: another folder, one by hand, or open it as documents', async ({ page }) => {
    const { presses, folder } = await pick(page, { looks: [{ kind: 'nothing', found: found([]) }], picks: [{ folder: DEV }, null] });
    const stopped = page.getByTestId('projects-window-nothing');
    await expect(stopped).toContainText('214');
    await press(page, 'Pick another folder');
    await expect(stopped, 'a cancelled panel leaves the window').toBeVisible();
    expect(presses.picks).toBe(3);
    await press(page, 'Add one by hand');
    await expect(stopped, 'so does this one').toBeVisible();
    await press(page, 'Open as documents');
    await opens(page, 'dev');
    expect(presses.asOne).toBe(1);
    folder.added = null;
  });

  test('no project, then one added by hand: the list has it, ticked', async ({ page }) => {
    const { folder } = await pick(page, { looks: [{ kind: 'nothing', found: found([]) }] });
    await expect(page.getByTestId('projects-window-nothing')).toBeVisible();
    folder.added = `${DEV}/mine`;
    folder.looks = [several([project('mine')])];
    await press(page, 'Add one by hand');
    await expect(openButton(page)).toHaveText('Open 1');
    await expect(page.locator('div:has(> div > #projects-window-title)'), 'the list takes the keys').toBeFocused();
    await page.keyboard.press('Enter');
    await opens(page, 'mine');
  });

  test('picked inside a project: names it and opens the whole of it', async ({ page }) => {
    await pick(page, { looks: [{ kind: 'inside', path: `${DEV}/shop-api`, name: 'shop-api' }], picks: [{ folder: `${DEV}/shop-api/src` }] });
    await expect(page.getByRole('alertdialog')).toContainText('shop-api');
    await press(page, 'Open shop-api');
    await opens(page, 'shop-api');
  });

  test('gone: looks again, and says that it does', async ({ page }) => {
    const { presses, folder } = await pick(page, { looks: [{ kind: 'gone' }] });
    await expect(page.getByTestId('projects-window-gone')).toBeVisible();
    folder.looks = [several(MIXED)];
    await press(page, 'Look again');
    await expect(openButton(page)).toHaveText('Open 4');
    expect(presses.again).toBe(1);
    await page.keyboard.press('Escape');
    await isAsBefore(page);
  });

  test('refused: opens the page of the settings, says so where it cannot, and goes on when the person is back', async ({ page }) => {
    const { presses, folder } = await pick(page, { looks: [{ kind: 'refused' }], hidesSettings: true });
    await expect(page.getByTestId('projects-window-refused')).toBeVisible();
    const settings = windowOf(page).getByRole('button', { name: 'Open System Settings' });
    if (await settings.count()) {
      await settings.click();
      await expect(windowOf(page).getByRole('alert')).toBeVisible();
      expect(presses.settings).toBe(1);
    }
    folder.looks = [several(MIXED)];
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(openButton(page)).toHaveText('Open 4');
  });

  for (const [reason, shown] of [['home-directory', 'home'], ['filesystem-root', 'disk']] as const) {
    test(`${shown} folder: refused with the reason, and another can be picked`, async ({ page }) => {
      const { folder } = await pick(page, { looks: [], picks: [{ barred: reason }, { folder: DEV }] });
      await expect(page.getByTestId('projects-window-barred')).toBeVisible();
      folder.looks = [several(MIXED)];
      await press(page, 'Pick another folder');
      await expect(openButton(page)).toHaveText('Open 4');
    });
  }

  test('no answer from Atlas: says so, and asks once more', async ({ page }) => {
    const { folder } = await pick(page, { looks: [several(MIXED)], isMute: true });
    await expect(page.getByTestId('projects-window-unanswered')).toBeVisible();
    folder.isMute = false;
    await press(page, 'Look again');
    await expect(openButton(page)).toHaveText('Open 4');
  });
});

test.describe('a folder chosen before', () => {
  const opened = {
    folder: DEV,
    projects: [{ name: 'shop-api', path: `${DEV}/shop-api`, above: '', isGone: true }, { name: 'blog', path: `${DEV}/blog`, above: '', isGone: false }],
    moved: [],
    new: [],
    isLooking: false,
    isKept: true,
  };

  test('opens as it was left, without asking', async ({ page }) => {
    const { presses } = await pick(page, { looks: [several(MIXED)], picks: [{ folder: DEV }], opened });
    await opens(page, 'blog');
    await expect(windowOf(page)).toHaveCount(0);
    expect(presses).toMatchObject({ changes: [], asOne: 0 });
  });

  test('asks after all where none of its projects is there', async ({ page }) => {
    await pick(page, { looks: [several(MIXED)], picks: [{ folder: DEV }], opened: { ...opened, projects: opened.projects.map((one) => ({ ...one, isGone: true })) } });
    await expect(openButton(page)).toHaveText('Open 4');
  });
});

test.describe('a small window', () => {
  test.use({ viewport: { width: 768, height: 480 } });

  test('the list scrolls between a head and buttons that stay', async ({ page }) => {
    await pick(page, { looks: [several(MIXED)] });
    await rowOf(page, 'old-bot').scrollIntoViewIfNeeded();
    await expect(page.getByRole('heading', { name: '13 projects in ~/dev' })).toBeInViewport({ ratio: 1 });
    await expect(openButton(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('projects-window-close')).toBeInViewport({ ratio: 1 });
    expect(await windowOf(page).evaluate((window) => window.scrollWidth - window.clientWidth)).toBe(0);
  });
});
