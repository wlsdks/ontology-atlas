import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';
import { FIXTURE_VAULT } from '../fixture-vault';
import { DAY_ONE_TEXT } from './library-day-one-fixture';
import { openWikiPlace } from './wiki-place';

async function openLibrary(page: Page, files = { ...FIXTURE_VAULT, ...DAY_ONE_TEXT }) {
  await installDesktopRailRuntime(page, files, undefined, { replaceFixture: true });
  await mountDesktopVault(page, 'en');
  await page.goto('/en/library/?guides=off&e2e=1');
  await expect(page.getByTestId('library-workspace-panel')).toBeVisible();
}

test('closing New wiki page preserves the source passage underneath', async ({ page }) => {
  await openLibrary(page);
  await page.getByRole('button', { name: /settlement-policy\.md/ }).first().click();
  await page.getByRole('button', { name: 'Settlement cycle', exact: true }).click();
  await expect(page.getByTestId('library-source-passage')).toBeVisible();
  await openWikiPlace(page);
  await page.getByTestId('library-new-page').click();
  await expect(page.getByRole('dialog', { name: 'New wiki page' })).toBeVisible();

  await page.keyboard.press('Escape');

  await expect(page.getByRole('dialog', { name: 'New wiki page' })).toHaveCount(0);
  await expect(page.getByTestId('library-source-passage')).toBeVisible();
});
