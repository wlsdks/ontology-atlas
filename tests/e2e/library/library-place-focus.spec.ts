import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';
import { FIXTURE_VAULT } from '../fixture-vault';
import { DAY_ONE_TEXT } from './library-day-one-fixture';

async function openWiki(page: Page) {
  await installDesktopRailRuntime(page, { ...FIXTURE_VAULT, ...DAY_ONE_TEXT }, undefined, { replaceFixture: true });
  await mountDesktopVault(page, 'en');
  await page.goto('/en/library/?tab=wiki&guides=off&e2e=1');
  await expect(page.getByTestId('library-open-sources')).toBeVisible();
}

const home = (page: Page) => page.getByTestId('library-index-home');
const reader = (page: Page) => page.getByTestId('library-reader');

test('Enter on Sources and back on Wiki each leave focus on the new place', async ({ page }) => {
  await openWiki(page);
  await page.getByTestId('library-open-sources').press('Enter');
  await expect(home(page)).toHaveText('Overview');
  await expect(home(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('library-add-files')).toBeFocused();

  await page.getByTestId('library-sources-back').press('Enter');
  await expect(home(page)).toHaveText('Find evidence');
  await expect(home(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('library-open-sources')).toBeFocused();
});

test('a switch with a source open keeps it open, even while Enter is held', async ({ page }) => {
  await openWiki(page);
  await page.getByTestId('library-open-sources').click();
  await page.getByRole('button', { name: /settlement-policy\.md/ }).first().click();
  await expect(page.getByTestId('library-page')).toHaveAttribute('data-library-state', 'source');
  await page.getByTestId('library-sources-back').focus();
  await page.keyboard.down('Enter');
  await expect(home(page)).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.getByTestId('library-page')).toHaveAttribute('data-library-state', 'source');

  await page.keyboard.press('Enter');
  await expect(page.getByTestId('library-question-desk')).toBeVisible();
});

test('the search link to the other place lands on the first match', async ({ page }) => {
  await openWiki(page);
  await page.getByTestId('library-index').getByRole('searchbox').or(page.getByTestId('library-index').getByRole('textbox')).first().fill('settlement-policy');
  await page.getByTestId('library-search-other-half').press('Enter');
  await expect(page.getByTestId('library-source-list').locator('[data-row-index="0"]')).toBeFocused();
});

test('back to Wiki in a narrow window lands on the reader, whose index is hidden', async ({ page }) => {
  await openWiki(page);
  await page.getByTestId('library-open-sources').click();
  await expect(page.getByTestId('library-sources-back')).toBeVisible();
  await page.setViewportSize({ width: 900, height: 800 });
  await page.getByTestId('library-sources-back').press('Enter');
  await expect(page.getByTestId('library-question-desk')).toBeVisible();
  await expect(reader(page)).toBeFocused();
});
