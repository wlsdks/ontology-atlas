import { expect, test } from '@playwright/test';

import { installDesktopRailRuntime, removeDesktopFile, renameDesktopFile } from '../desktop-rail-arrival-harness';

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
