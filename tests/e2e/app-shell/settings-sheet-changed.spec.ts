import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { openSettings } from '../settings/settings-reading-harness';

test.use({ viewport: { width: 1040, height: 720 } });

/** What any screen sends to open the sheet at one setting; the contract `requestSettingsOpen` wraps. */
async function requestSetting(page: Page, settingId: string) {
  return page.evaluate((id) => {
    const detail = { claimed: false, settingId: id };
    window.dispatchEvent(new CustomEvent('ontology-atlas:open-settings', { detail }));
    return detail.claimed;
  }, settingId);
}

test('a changed text size is marked, listed under Changed only, and its reset empties the list', async ({ page }) => {
  await openSettings(page, 'en');
  const row = page.locator('[data-setting-id="type-size"]');
  await expect(row.locator('[data-setting-changed]')).toHaveCount(0);

  await page.getByTestId('app-settings-text-size-larger').click();
  await expect(row.locator('[data-setting-changed]')).toHaveText('Changed');
  await expect(page.locator('html')).toHaveAttribute('data-text-size', 'larger');

  const changedOnly = page.getByTestId('app-settings-changed-only');
  await changedOnly.click();
  await expect(changedOnly).toHaveAttribute('aria-pressed', 'true');
  // The changed-only view is its own list, each row "default -> now"; a row's name opens its pane.
  const listed = page.getByTestId('app-settings-changed-list').locator('[data-setting-result]');
  await expect(listed).toHaveCount(1);
  await expect(listed).toHaveAttribute('data-setting-result', 'type-size');

  await page.getByTestId('app-settings-changed-open-type-size').click();
  await expect(page.getByTestId('app-settings-pane-screen')).toBeVisible();
  await expect(row).toHaveAttribute('data-setting-landed', '');
  await expect(page.getByTestId('app-settings-text-size-larger')).toBeFocused();

  await page.getByRole('button', { name: 'Reset Text size to its default' }).click();
  await expect(page.getByTestId('app-settings-text-size-default')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('app-settings-text-size-default')).toBeFocused();
  await expect(page.locator('html')).not.toHaveAttribute('data-text-size', /.+/);
  await expect(row.locator('[data-setting-changed]')).toHaveCount(0);

  await changedOnly.click();
  await expect(page.getByTestId('app-settings-changed-empty')).toHaveText('Every setting is at its default.');
});

test('a request naming a setting opens the sheet on its row and lights it briefly', async ({ page }) => {
  await installDesktopRailRuntime(page);
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await expect(page.locator('[data-testid="app-settings-trigger"]:visible')).toHaveAttribute('aria-expanded', 'false');

  await expect.poll(() => requestSetting(page, 'zoom-speed')).toBe(true);
  await expect(page.getByTestId('app-settings-pane-map')).toBeVisible();
  const row = page.locator('[data-setting-id="zoom-speed"]');
  await expect(row).toHaveAttribute('data-setting-landed', '');
  expect(await row.evaluate((element) => element.getAnimations().length)).toBeGreaterThan(0);
  await expect(page.getByTestId('app-settings-map-zoom-speed-1')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('app-settings-map-zoom-speed-1.5')).toHaveAttribute('aria-checked', 'true');
  await expect(row.locator('[data-setting-changed]')).toHaveCount(1);
  await expect(row).not.toHaveAttribute('data-setting-landed', '');

  expect(await requestSetting(page, 'no-such-setting')).toBe(true);
  await expect(page.getByTestId('app-settings-pane-map')).toBeVisible();
  await expect(page.locator('[data-setting-landed]')).toHaveCount(0);
});
