import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

/** Opens a fixture through the door's Browse (`first-run-open`) and waits for its map before another route. */
export async function openFolderFromFirstRun(page: Page, locale: string = 'en') {
  await page.goto(`/${locale}/`);
  await page.getByTestId('first-run-open').click();
  await expect(
    page.getByRole('heading', { name: (JSON.parse(readFileSync(`messages/${locale}.json`, 'utf8')) as { navRail: { map: string } }).navRail.map, level: 1 }),
    'the folder is open once its map heading arrives',
  ).toBeVisible({ timeout: 30_000 });
}
