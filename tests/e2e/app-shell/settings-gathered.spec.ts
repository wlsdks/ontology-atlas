import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { bridgeCalls, CLAUDE, main, openWorkStatus, working } from '../work-status-bridge';

/**
 * Settings that used to live only on their screens, now also in the sheet: both places write one
 * stored value, so a change in either shows in the other at once, and the sheet's changed list
 * names them. The handles' defaults and resets are proven in `catalog/gathered-handles.test.ts`.
 */

test.use({ viewport: { width: 1040, height: 720 } });

const trigger = (page: Page) => page.locator('[data-testid="app-settings-trigger"]:visible');

async function openSheetAt(page: Page, section: string) {
  await trigger(page).click();
  await expect(page.getByTestId('app-settings-popover')).toBeVisible();
  await page.getByTestId(`app-settings-nav-${section}`).click();
  await expect(page.getByTestId(`app-settings-pane-${section}`)).toBeVisible();
}

async function closeSheet(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('app-settings-popover')).toBeHidden();
}

const changedMark = (page: Page, settingId: string) =>
  page.locator(`[data-setting-id="${settingId}"] [data-setting-changed]`);

test('the map view chosen in settings is the map\'s, and the map\'s own pick shows in settings', async ({ page }) => {
  await installDesktopRailRuntime(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  const chip = page.getByTestId('topology-view-3d');
  await expect(chip).toHaveAttribute('data-map-view', 'flat', { timeout: 60_000 });

  await openSheetAt(page, 'map');
  await expect(changedMark(page, 'map-view')).toHaveCount(0);
  await page.getByTestId('app-settings-map-view-hex').click();
  await expect(page.getByTestId('app-settings-map-view-hex')).toHaveAttribute('aria-checked', 'true');
  await expect(changedMark(page, 'map-view')).toHaveCount(1);
  await page.getByTestId('app-settings-hex-relief').getByRole('radio', { name: 'On' }).click();
  await expect(changedMark(page, 'hex-relief')).toHaveCount(1);
  await closeSheet(page);

  await expect(chip).toHaveAttribute('data-map-view', 'hex');
  await expect(page.getByTestId('hex-board-map')).toBeVisible({ timeout: 60_000 });

  await chip.click();
  await page.getByTestId('topology-view-3d-choice-3d').click();
  await expect(chip).toHaveAttribute('data-map-view', '3d');

  await openSheetAt(page, 'map');
  await expect(page.getByTestId('app-settings-map-view-3d')).toHaveAttribute('aria-checked', 'true');

  const changedOnly = page.getByTestId('app-settings-changed-only');
  await changedOnly.click();
  const listed = page.getByTestId('app-settings-search-results').locator('[data-setting-result]');
  await expect(listed).toHaveCount(2);
  await expect(listed.nth(0)).toHaveAttribute('data-setting-result', 'map-view');
  await expect(listed.nth(1)).toHaveAttribute('data-setting-result', 'hex-relief');
  await listed.nth(0).click();
  await page.getByRole('button', { name: 'Reset Map view to its default' }).click();
  await expect(page.getByTestId('app-settings-map-view-flat')).toHaveAttribute('aria-checked', 'true');
  await closeSheet(page);
  await expect(chip).toHaveAttribute('data-map-view', 'flat');
});

test('a Workshop read switched in settings stops on the Workshop, and the Workshop\'s switch shows in settings', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openWorkStatus(page, [main, working('feat/solo', CLAUDE)], {}, { width: 1040, height: 720 });
  await expect(page.getByTestId('work-room').first()).toBeVisible();

  await openSheetAt(page, 'workshop');
  const pulse = page.getByTestId('app-settings-workshop-pulse');
  await pulse.getByRole('radio', { name: 'Off' }).click();
  await expect(pulse.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await expect(changedMark(page, 'workshop-read-pulse')).toHaveCount(1);
  await closeSheet(page);

  await expect.poll(async () => (await bridgeCalls(page)).pulseOn).toBe(false);
  await page.getByTestId('work-status-reads-open').click();
  const panelPulse = page.getByTestId('work-status-pulse-switch');
  await expect(panelPulse.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('work-status-load-switch').getByRole('radio', { name: 'Off' }).click();
  await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(false);
  await page.keyboard.press('Escape');

  await trigger(page).click();
  await page.getByTestId('app-settings-changed-only').click();
  const listed = page.getByTestId('app-settings-search-results').locator('[data-setting-result]');
  await expect(listed).toHaveCount(2);
  await expect(listed.nth(0)).toHaveAttribute('data-setting-result', 'workshop-read-pulse');
  await expect(listed.nth(1)).toHaveAttribute('data-setting-result', 'workshop-read-load');
  await page.getByTestId('app-settings-nav-workshop').click();
  await expect(page.getByTestId('app-settings-workshop-load').getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
});

test('a press inside a pane\'s own dialog keeps the sheet open', async ({ page }) => {
  await installDesktopRailRuntime(page);
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await openSheetAt(page, 'workspace');
  await page.getByTestId('app-settings-reset-open').click();
  const dialog = page.getByTestId('app-settings-reset-dialog');
  await expect(dialog).toBeVisible();
  await dialog.click({ position: { x: 20, y: 20 } });
  await expect(dialog).toBeVisible();
  await page.getByTestId('app-settings-reset-cancel').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('app-settings-pane-workspace')).toBeVisible();
});
