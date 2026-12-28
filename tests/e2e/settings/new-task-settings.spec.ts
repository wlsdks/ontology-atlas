import { expect, test } from '@playwright/test';

import { BLOG, newTasksKept, openNewTask, openNewTaskSettings, SHOP } from './new-task-fixture';

test('keeps a prefix where it was typed, takes it back, and opens it in Settings', async ({ page }) => {
  await openNewTask(page);
  await page.getByTestId('work-box-text').fill('Fix the cart total');
  await page.getByTestId('work-box-branch').click();
  const field = page.getByTestId('work-box-branch-field');
  await field.fill('fix/cart-total');
  const offer = page.getByTestId('work-box-keep');
  await expect(offer).toHaveText('Keep fix/ for shop');
  const row = (await page.getByTestId('work-box-options').boundingBox())!.height;

  await offer.click();
  await expect(page.getByTestId('work-box-kept')).toContainText('fix/ kept for shop');
  await expect(page.getByTestId('work-box-keep-undo')).toBeFocused();
  expect((await page.getByTestId('work-box-options').boundingBox())!.height, 'the row keeps its height').toBe(row);
  expect(newTasksKept(page).kept[SHOP]).toEqual({ prefix: 'fix/' });

  await page.getByTestId('work-box-keep-undo').click();
  await expect(offer).toBeFocused();
  expect(newTasksKept(page).kept[SHOP]).toEqual({});

  await offer.click();
  await page.getByTestId('work-box-keep-open').click();
  await expect(page.getByTestId('new-task-prefix')).toHaveValue('fix/');
  await expect(page.getByTestId('new-task-prefix')).toBeFocused();
});

test('starts one task elsewhere, and goes back to the automatic branch and the folder beside from the same controls', async ({ page }) => {
  await openNewTask(page, { picks: [null, '/Users/me/trees'] });
  await page.getByTestId('work-box-text').fill('Fix the cart total');
  await page.getByTestId('work-box-branch').click();
  const options = page.getByTestId('work-box-options');

  await page.getByTestId('work-box-other-branch').click();
  await page.getByRole('option', { name: 'develop' }).click();
  await expect(options).toContainText('develop on this computer');
  await expect(page.getByTestId('work-box-keep')).toHaveCount(1);
  await page.getByTestId('work-box-other-branch').click();
  await page.getByRole('option', { name: 'Automatic' }).click();
  await expect(options).toContainText('origin/main');
  await expect(page.getByTestId('work-box-keep')).toHaveCount(0);

  // The first panel is cancelled, and nothing changes.
  await page.getByTestId('work-box-other-folder').click();
  await page.getByRole('option').last().click();
  await expect(options).toContainText('shop-worktrees/fix-the-cart-total');
  await page.getByTestId('work-box-other-folder').click();
  await page.getByRole('option').last().click();
  await expect(options).toContainText('~/trees/fix-the-cart-total');
  await expect(page.getByTestId('work-box-keep')).toHaveCount(1);
  await page.getByTestId('work-box-other-folder').click();
  await page.getByRole('option', { name: 'Beside' }).click();
  await expect(options).toContainText('shop-worktrees/fix-the-cart-total');
  expect(newTasksKept(page).sent, 'nothing is kept without the press').toEqual([]);
});

test('shows in the box what Settings changed over it, before Start is pressed', async ({ page }) => {
  await openNewTask(page);
  await page.getByTestId('work-box-text').fill('Fix the cart total');
  const name = page.getByTestId('work-box-branch-name');
  await expect(name).not.toBeEmpty();
  const automatic = await name.textContent();
  await openNewTaskSettings(page);
  await page.getByTestId('new-task-prefix').fill('fix/');
  await page.getByTestId('new-task-prefix').press('Enter');
  await expect.poll(() => newTasksKept(page).kept[SHOP]).toEqual({ prefix: 'fix/' });
  await page.keyboard.press('Escape');
  await expect(name).toHaveText(`fix/${automatic}`);
});

test('cuts a long folder before anything beside it leaves the box', async ({ page }) => {
  await openNewTask(page, { picks: ['/Users/me/dev/some-long-folder/worktrees-of-everything/and-one-more'] }, { width: 1040, height: 720 });
  await page.getByTestId('work-box-text').fill('Fix the cart total');
  await page.getByTestId('work-box-branch').click();
  await page.getByTestId('work-box-other-folder').click();
  await page.getByRole('option').last().click();
  const offer = (await page.getByTestId('work-box-keep').boundingBox())!;
  const options = (await page.getByTestId('work-box-options').boundingBox())!;
  expect(offer.x + offer.width).toBeLessThanOrEqual(options.x + options.width + 1);
});

test('shows what the next task gets, for one project at a time, and puts back that project alone', async ({ page }) => {
  await openNewTask(page, { kept: { [SHOP]: { prefix: 'feat/' }, [BLOG]: { prefix: 'post/', startingPoint: 'develop' } } });
  await openNewTaskSettings(page);
  await expect(page.getByTestId('new-task-project')).toHaveText('shop');
  await expect(page.getByTestId('new-task-prefix-result')).toHaveText('feat/the-cart-total-is-wrong');
  await expect(page.getByTestId('app-settings-nav-changed-newTask')).toBeVisible();

  const prefix = page.getByTestId('new-task-prefix');
  const asked = newTasksKept(page).holderAsks;
  await prefix.fill('fix/');
  await expect(page.getByTestId('new-task-prefix-result')).toHaveText('fix/the-cart-total-is-wrong');
  await prefix.press('Escape');
  await expect(prefix).toHaveValue('feat/');
  await expect(page.getByTestId('app-settings-popover')).toBeVisible();
  await prefix.fill('my prefix/');
  await expect(prefix).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('new-task-prefix-result')).toHaveText('feat/the-cart-total-is-wrong');
  await prefix.fill('fix/');
  await prefix.press('Enter');
  await expect.poll(() => newTasksKept(page).kept[SHOP]?.prefix).toBe('fix/');
  expect(newTasksKept(page).sent, 'Return keeps once').toHaveLength(1);
  await expect.poll(() => newTasksKept(page).holderAsks, 'which projects hold a value is asked at the keep, not at a key').toBe(asked + 1);

  await page.getByTestId('app-settings-changed-only').click();
  await expect(page.getByTestId('app-settings-changed-value-new-task-prefix')).toContainText('fix/');
  await expect(page.getByTestId('app-settings-changed-open-new-task-prefix')).toContainText('New worktree · shop');
  await expect(page.getByTestId('app-settings-changed-value-new-task-starting-point')).toHaveCount(0);
  await page.getByTestId('app-settings-changed-reset-new-task-prefix').click();
  await expect(page.getByTestId('app-settings-changed-value-new-task-prefix')).toHaveCount(0);
  expect(newTasksKept(page).kept).toMatchObject({ [BLOG]: { prefix: 'post/', startingPoint: 'develop' } });

  await page.getByTestId('app-settings-nav-newTask').click();
  await page.getByTestId('new-task-project').click();
  await expect(page.getByRole('option', { name: 'blog' })).toHaveAccessibleName(/Has changed settings/);
  await expect(page.getByRole('option', { name: 'shop' })).not.toHaveAccessibleName(/changed/);
  await page.getByRole('option', { name: 'blog' }).click();
  await expect(prefix).toHaveValue('post/');
  await expect(page.getByTestId('new-task-starting-point-result')).toHaveText('develop');
});

test('says it where a reset in the Changed list was not saved', async ({ page }) => {
  await openNewTask(page, { kept: { [SHOP]: { prefix: 'feat/' } }, refusesToSave: true });
  await openNewTaskSettings(page);
  await expect(page.getByTestId('new-task-prefix')).toHaveValue('feat/');
  await page.getByTestId('app-settings-changed-only').click();
  await page.getByTestId('app-settings-changed-reset-new-task-prefix').click();
  await expect(page.getByTestId('app-settings-changed-list').getByRole('alert')).toContainText('could not be saved');
  await expect(page.getByTestId('app-settings-changed-value-new-task-prefix')).toContainText('feat/');
});

test('begins a damaged file anew only at the press that names every project', async ({ page }) => {
  await openNewTask(page, { file: 'damaged', kept: { [SHOP]: { prefix: 'feat/' } } });
  await openNewTaskSettings(page);
  await expect(page.getByTestId('new-task-file-note')).toContainText('every project back');
  await expect(page.getByTestId('new-task-prefix')).toHaveValue('');
  const controls = [page.getByTestId('new-task-starting-point'), page.getByTestId('new-task-prefix'), page.getByTestId('new-task-place')];
  for (const control of controls) {
    await expect(control).toBeDisabled();
    await expect(control).toHaveAccessibleDescription(/cannot be read/);
  }
  await page.getByTestId('new-task-start-over').click();
  for (const control of controls) await expect(control).toBeEnabled();
  await expect(page.getByTestId('new-task-file-note')).toHaveCount(0);
});

test('says that the file is as it was where beginning it anew was refused', async ({ page }) => {
  await openNewTask(page, { file: 'damaged', refusesToSave: true });
  await openNewTaskSettings(page);
  await page.getByTestId('new-task-start-over').click();
  await expect(page.getByTestId('new-task-file-note')).toContainText('could not be reset, and the file is as it was');
  await expect(page.getByTestId('new-task-prefix')).toBeDisabled();
});

test('says what the next task gets where the kept branch and folder are gone', async ({ page }) => {
  await openNewTask(page, { kept: { [SHOP]: { startingPoint: 'develop', place: '/Volumes/Work/trees' } }, gone: ['starting-point', 'place'] });
  await page.getByTestId('work-box-text').fill('Fix the cart total');
  await expect(page.getByTestId('work-box-start')).toBeDisabled();
  await page.getByTestId('work-box-branch').click();
  await expect(page.getByTestId('work-box-branch-field')).toHaveAttribute('placeholder', 'fix-the-cart-total');

  await openNewTaskSettings(page);
  await expect(page.getByTestId('new-task-starting-point-result')).toHaveText('origin/main');
  await expect(page.getByTestId('new-task-starting-point')).toHaveText('develop');
});

test('names the kept values it cannot read, and opens the first of them', async ({ page }) => {
  await openNewTask(page, { unreadable: ['place', 'prefix'] });
  await page.getByTestId('work-box-text').fill('Fix the cart total');
  await expect(page.getByTestId('work-box-says')).toContainText('The kept branch prefix and worktree location cannot be read');
  await page.getByTestId('work-box-settings').click();
  await expect(page.getByTestId('new-task-prefix')).toBeFocused();
});

test('says of a press that kept nothing that this task still starts as shown', async ({ page }) => {
  await openNewTask(page, { refusesToSave: true });
  await page.getByTestId('work-box-text').fill('Fix the cart total');
  await page.getByTestId('work-box-branch').click();
  await page.getByTestId('work-box-branch-field').fill('fix/cart-total');
  await page.getByTestId('work-box-keep').click();
  await expect(page.getByTestId('work-box-says')).toHaveText('Not kept for shop. This task still starts as shown here.');
  await expect(page.getByTestId('work-box-other-branch')).toHaveAccessibleName(/^Base branch: origin\/main/);
});
