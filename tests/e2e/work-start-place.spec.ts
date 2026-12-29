import { expect, test, type Page } from '@playwright/test';

import type { StartedWorkAtPlaceOutput } from '../../src/shared/contract/work-changes';
import type { WikiChange } from '../../src/shared/contract/wiki';
import { atlasSampleFiles, DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from './desktop-rail-arrival-harness';
import { fakeOperations } from './fake-operations';
import { FIVE, monitorWorld } from './monitor-sessions-fixture';
import { inAtlas, taskOf } from './work-screen-fixture';
import { installWorkStatusBridge } from './work-status-bridge';

/** Before a task starts, a person picks a place of the map and is told who changes it now and why it changed last. */

const DOWNLOAD = 'capabilities/desktop-download-decision';
const FOLDER = 'src/views/download';
const TASKS = [FIVE[0]!, FIVE[1]!, FIVE[2]!].map(inAtlas);
const idOf = (at: number) => TASKS[at]!.branch.replaceAll('/', '-');
const at = (tasks: { task: string; files: number }[], untold = 0): StartedWorkAtPlaceOutput => ({ kind: 'read', folder: FOLDER, now: { tasks, untold } });
const reason: WikiChange = { commit: 'a'.repeat(40), committedAt: '2026-12-28T03:00:00.000Z', title: 'Show the app first', lead: 'The first screen stood four terminals full of code, a lit map and four lines of words before anyone saw the app.', paragraphs: [], lines: 40, files: [], moreFiles: 0 };

type Told = StartedWorkAtPlaceOutput | 'never' | 'failed';

async function openStart(page: Page, { told, locale = 'en', width = 1440, hasCode = true }: { told: () => Told; locale?: 'en' | 'ko'; width?: number; hasCode?: boolean }) {
  const nowMs = Date.now();
  const world = monitorWorld(nowMs, []);
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: atlasSampleFiles() } });
  await installWorkStatusBridge(page, world.rows, world.activity, { over: true, system: 'macos', tasks: TASKS.map((sample) => taskOf(nowMs, sample)) });
  await fakeOperations(page, {
    started_work_places: ({ concepts }) => ({ kind: 'read', places: hasCode ? concepts.map((slug) => ({ slug, folder: slug === DOWNLOAD ? FOLDER : `src/${slug.split('/').at(-1)!}` })) : [] }),
    started_work_at_place: () => {
      const answer = told();
      if (answer === 'failed') throw new Error('late');
      return answer === 'never' ? new Promise<never>(() => undefined) : answer;
    },
    wiki_part: () => ({ kind: 'read', lines: 40, filesUnread: 0, reasons: [reason], repairs: [], rest: [], restCount: 0, isCut: false }),
  });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/${locale}/?guides=off`);
  await page.getByTestId('first-run-open').click();
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await page.getByTestId('work-new').click();
  await expect(page.getByTestId('work-box-text')).toBeVisible();
}

const choice = (page: Page) => page.getByTestId('start-place');
const meeting = (page: Page) => page.getByTestId('start-place-meeting');

async function chooseDownload(page: Page, typed = 'src/views/download') {
  await choice(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: /Find by name|이름이나 폴더/ })).toBeFocused();
  await page.keyboard.type(typed);
  await expect(page.getByTestId('start-place-option')).toHaveCount(1);
  await page.keyboard.press('Enter');
}

test('a place chosen by keyboard tells who changes it most, how many more do, and why it changed last', async ({ page }) => {
  await openStart(page, { told: () => at([{ task: idOf(1), files: 85 }, { task: idOf(0), files: 2 }, { task: idOf(2), files: 1 }]) });
  await chooseDownload(page);
  await expect(choice(page)).toBeFocused();
  await expect(choice(page)).toHaveAccessibleName('Place to change: Desktop download decision');
  await expect(meeting(page).getByRole('status')).toHaveText('Another task is changing this place');
  await expect(meeting(page).getByRole('img')).toHaveAccessibleName(`${TASKS[1]!.name} changed 85 files in Desktop download decision. 2 more tasks are changing it too. The new task would change it as well.`);
  await expect(page.getByTestId('start-place-reason')).toContainText('The first screen stood four terminals');
  await expect(page.getByRole('button', { name: `Open task: ${TASKS[1]!.name}` })).toBeVisible();
  await page.getByRole('button', { name: 'Clear Desktop download decision' }).click();
  await expect(meeting(page)).toHaveCount(0);
  await expect(choice(page)).toHaveAccessibleName('Choose on the map');
});

test('nobody is there only once a whole answer says so', async ({ page }) => {
  let told: Told = 'failed';
  await openStart(page, { told: () => told });
  await chooseDownload(page);
  await expect(meeting(page).getByRole('status')).toHaveText('Could not check whether another task is changing this place');
  told = 'never';
  await meeting(page).getByRole('button', { name: 'Try again' }).click();
  await expect(meeting(page).getByRole('status')).toHaveText('Checking whether another task is changing this place');
  await expect(page.getByText('No task is changing this place now')).toHaveCount(0);
});

test('a task that could not be read is told, and with every task read nobody is there', async ({ page }) => {
  let told: Told = at([], 1);
  await openStart(page, { told: () => told });
  await chooseDownload(page);
  await expect(meeting(page).getByRole('status')).toContainText('1 task could not be read');
  told = at([]);
  await page.getByTestId('start-place-clear').click();
  await chooseDownload(page);
  await expect(meeting(page).getByRole('status')).toHaveText('No task is changing this place now');
  await expect(page.getByTestId('start-place-note')).toHaveText('This covers tasks started in Atlas');
});

test('a project without code on the map offers no place', async ({ page }) => {
  await openStart(page, { told: () => at([]), hasCode: false });
  await expect(choice(page)).toHaveCount(0);
});
