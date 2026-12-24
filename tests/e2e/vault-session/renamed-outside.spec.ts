import { expect, test } from '@playwright/test';

import { installDesktopRailRuntime, removeDesktopFile, renameDesktopFile } from '../desktop-rail-arrival-harness';
import { visitInApp } from '../navigate-in-app';

const concept = (slug: string, kind: string, title: string, uid: string, extra: string[] = []) =>
  ['---', `uid: 11111111-1111-4111-8111-${uid}`, `kind: ${kind}`, `slug: ${slug}`, `title: ${title}`, ...extra, '---', '', `${title} is described here.`, ''].join('\n');

test('the open concept is followed when another program renames its file, and its page says when the file is deleted', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, {
    'shop.md': concept('shop', 'project', 'Shop', '000000000001', ['domains: [domains/support]']),
    'domains/support.md': concept('domains/support', 'domain', 'Support', '000000000002'),
  }, undefined, { replaceFixture: true, writable: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
  await page.getByTestId('topology-index-row').filter({ hasText: 'Support' }).first().click({ timeout: 30_000 });
  const panel = page.getByTestId('map-detail-panel');
  await expect(panel).toHaveAttribute('data-selected-node-title', 'Support', { timeout: 15_000 });

  await renameDesktopFile(page, 'domains/support.md', 'domains/help.md');
  await expect(page.locator('[data-sonner-toast]')).toContainText('help.md');
  await expect(page).toHaveURL(/p=domain%3Ahelp/);
  await expect(panel).toHaveAttribute('data-selected-node-title', 'Support');

  await panel.getByTestId('map-detail-panel-open-full-detail').click();
  await removeDesktopFile(page, 'domains/help.md');
  await expect(page.getByTestId('full-detail-gone')).toBeVisible();
  await expect(page.getByTestId('full-detail')).toContainText('Support is described here.');
});

test('a document being written is followed to its new name with the words typed in it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, {
    'shop.md': concept('shop', 'project', 'Shop', '000000000001', ['domains: [domains/support]']),
    'domains/support.md': concept('domains/support', 'domain', 'Support', '000000000002'),
  }, undefined, { replaceFixture: true, writable: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByTestId('topology-index-row').filter({ hasText: 'Support' }).first()).toBeVisible({ timeout: 30_000 });
  await visitInApp(page, '/en/docs/?slug=domains/support');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Markdown editor' });
  await editor.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(field.value.length, field.value.length));
  await editor.pressSequentially('Words not saved yet.');

  await renameDesktopFile(page, 'domains/support.md', 'domains/help.md');
  await expect(page).toHaveURL(/slug=domains(%2F|\/)help/);
  await expect(editor).toHaveValue(/Support is described here\.\n*Words not saved yet\./);
  await expect(page.getByTestId('editor-gone')).toHaveCount(0);
  await expect(page.getByTestId('editor-conflict')).toHaveCount(0);
});
