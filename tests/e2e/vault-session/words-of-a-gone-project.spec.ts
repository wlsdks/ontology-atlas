import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime, removeDesktopFile } from '../desktop-rail-arrival-harness';
import { visitInApp } from '../navigate-in-app';

const project = (slug: string, title: string, uid: string) =>
  ['---', `uid: 11111111-1111-4111-8111-${uid}`, 'kind: project', `slug: ${slug}`, `title: ${title}`, `description: ${title} sells things.`, '---', '', `${title} is described here.`, ''].join('\n');

const FILES = {
  'shop.md': project('shop', 'Shop', '000000000001'),
  'stock.md': project('stock', 'Stock', '000000000002'),
};

async function openFolder(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, FILES, undefined, { replaceFixture: true, writable: true });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void Object.assign(window, { __copied: text }) } });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByTestId('topology-index-row').filter({ hasText: 'Shop' }).first()).toBeVisible({ timeout: 30_000 });
}

const copied = (page: Page) => page.evaluate(() => (window as unknown as { __copied?: string }).__copied);

async function takeAway(page: Page, says: string) {
  await removeDesktopFile(page, 'shop.md');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByTestId(says)).toBeVisible({ timeout: 15_000 });
}

test('a description being written on the page of a project whose file is deleted stays to be copied', async ({ page }) => {
  await openFolder(page);
  await visitInApp(page, '/en/project/fallback/?slug=shop');
  await page.getByTestId('project-detail-description').click();
  const field = page.getByTestId('project-detail-description');
  await field.pressSequentially(' And it ships abroad.');
  await takeAway(page, 'inline-gone');
  await expect(field).toHaveValue(/And it ships abroad\.$/);

  // A press elsewhere saves nothing and takes nothing away.
  await page.getByRole('link', { name: 'Harness', exact: true }).click();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(field).toHaveValue(/And it ships abroad\.$/);
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect.poll(() => copied(page)).toMatch(/And it ships abroad\.$/);

  await page.getByRole('button', { name: 'Discard my text' }).click();
  await expect(page).not.toHaveURL(/slug=shop/);
  await expect(page.getByTestId('inline-gone')).toHaveCount(0);
});

test('words in the quick edit of a project whose file is deleted stay, and the page goes with them', async ({ page }) => {
  await openFolder(page);
  await visitInApp(page, '/en/project/fallback/?slug=shop');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Edit project info' }).click();
  await page.getByTestId('public-quick-edit-owner').fill('The night shift');
  await page.getByTestId('public-quick-edit-tags').fill('till, returns');
  await takeAway(page, 'public-quick-edit-gone');
  await expect(page.getByTestId('public-quick-edit-apply')).toHaveCount(0);
  await page.getByTestId('public-quick-edit-copy').click();
  await expect.poll(() => copied(page)).toMatch(/The night shift\n\n[^\n]+\ntill, returns$/);

  // Closed, the words are still named and one press away.
  await page.keyboard.press('Escape');
  await page.getByTestId('project-quick-edit-kept').getByRole('button').click();
  await expect(page.getByTestId('public-quick-edit-owner')).toHaveValue('The night shift');
  await page.getByTestId('public-quick-edit-reset').click();
  await expect(page).not.toHaveURL(/slug=shop/);
});

test('words in the editor of a project whose file is deleted stay until they are copied or let go', async ({ page }) => {
  await openFolder(page);
  await visitInApp(page, '/en/project/fallback/?slug=shop&mode=edit');
  await page.getByTestId('project-input-description').fill('Sells lamps by post.');
  await takeAway(page, 'project-form-gone');
  await expect(page.getByTestId('project-save-top')).toHaveCount(0);
  await expect(page.getByTestId('project-danger-row')).toHaveCount(0);
  await page.getByTestId('project-form-copy').click();
  await expect.poll(() => copied(page)).toBe('Short description\nSells lamps by post.');
  await page.getByRole('link', { name: 'Harness', exact: true }).click();
  await page.getByRole('button', { name: 'Discard and leave' }).click();
  await expect(page.getByRole('heading', { name: 'Harness', level: 1 })).toBeVisible();
});
