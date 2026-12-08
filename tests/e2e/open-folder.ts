import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

/**
 * Opens a fixture from the first-run screen and waits for its map before another route. With no
 * folder known the Open door is the picker (`first-run-open`); once one is known it leads to the
 * recent list first (`first-run-open-step`), whose Browse is the picker.
 */
export async function openFolderFromFirstRun(page: Page, locale: string = 'en') {
  await page.goto(`/${locale}/`);
  const browse = page.getByTestId('first-run-open');
  const openStep = page.getByTestId('first-run-open-step');
  await expect(browse.or(openStep), 'waiting for the open-folder door').toBeVisible();
  if (await openStep.isVisible()) await openStep.click();
  await browse.click();
  await expect(
    page.getByRole('heading', { name: (JSON.parse(readFileSync(`messages/${locale}.json`, 'utf8')) as { navRail: { map: string } }).navRail.map, level: 1 }),
    'the folder is open once its map heading arrives',
  ).toBeVisible({ timeout: 30_000 });
}
