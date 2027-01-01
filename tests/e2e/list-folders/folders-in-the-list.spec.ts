import { expect, test } from '@playwright/test';

import { DEV } from '../projects-folder/projects-folder-fixture';
import { threeOpen, toWork } from '../projects-folder/three-projects-open';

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

test('keeps the folders made before the list had them in a place of their own, and which were folded', async ({ page }) => {
  await page.addInitScript((shop) => {
    if (sessionStorage.getItem('planted')) return;
    sessionStorage.setItem('planted', 'yes');
    localStorage.setItem('work-list-project-folders', JSON.stringify([{ id: 'one', name: 'In-house', projects: [shop] }]));
    localStorage.setItem('work-list-folded', JSON.stringify(['project-folder:one']));
  }, `${DEV}/shop-web`);
  await threeOpen(page);
  await toWork(page);
  const folder = page.getByTestId('work-folder');
  await expect(folder).toHaveAttribute('title', 'In-house');
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  await page.reload();
  await expect(folder).toHaveAttribute('title', 'In-house');
  await folder.click();
  await expect(page.getByTestId('work-folder-box').getByTestId('work-project-name')).toHaveText(['shop-web']);
});
