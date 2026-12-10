import { expect, test } from '@playwright/test';
import { mountDesktopVault } from '../desktop-rail-arrival-harness';
import { installBriefingRuntime, openOriginals, startInBriefingMode } from './change-briefing-fixture';

test('unconnected desktop keeps Library reachable and repository cancellation returns focus', async ({ page }) => {
  await installBriefingRuntime(page);
  await page.addInitScript(() => {
    const runtime = window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown> } };
    const original = runtime.__TAURI_INTERNALS__.invoke;
    let choices = 0;
    runtime.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === 'pick_source_directory' && ++choices === 1) return null;
      return original(command, args);
    };
  });
  await page.goto('/en/changes/?guides=off');
  const stage = page.locator('[data-briefing-state="no-repository"]');
  await expect(stage).toBeVisible();
  const choose = page.getByRole('button', { name: 'Connect a Git repository', exact: true });
  await choose.click();
  await expect(stage).toBeVisible();
  await expect(choose).toBeFocused();
  const library = page.locator('[data-testid="app-nav-rail"] a[href*="/library"]');
  await expect(library).toBeVisible();
  await library.click();
  await expect(page).toHaveURL(/\/library/);
  await expect(page.locator('[data-library-state="no-folder"]')).toBeVisible();
  await expect(page.getByTestId('library-open-vault')).toBeVisible();
  await expect(page.getByTestId('vault-open-chip')).toBeVisible();
  await page.locator('[data-testid="app-nav-rail"] a[href*="/changes"]').click();
  await expect(stage).toBeVisible();
  await choose.click();
  await expect(stage).toHaveCount(0);
  await expect(page.getByTestId('change-digest')).toBeVisible();
  await openOriginals(page);
  await expect(page.getByTestId('briefing-prs')).toBeVisible();
});

test('opens on the story of the period and leads from a touched concept to its changes, the map and its document', async ({ page }) => {
  await startInBriefingMode(page, 'digest');
  await installBriefingRuntime(page);
  await mountDesktopVault(page);
  await page.goto('/en/changes/?guides=off');
  const story = page.getByTestId('change-digest-story');
  await expect(story).toContainText('4 changes touched code behind 결제 승인 on the map.');
  await expect(story).toContainText('29 changes touched only code no concept records.');
  await expect(page.getByTestId('change-digest-headline').getByTestId('change-digest-kinds').locator('[data-digest-kind="fix"]')).toHaveText(/^Fixes\s*23\s*fix$/);

  const reach = page.getByTestId('change-digest-map-reach');
  const card = reach.locator('[data-reach-concept]');
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('link', { name: 'Open the document of 결제 승인', exact: true })).toHaveAttribute('href', /\/docs\/\?slug=/);
  const change = card.getByRole('button', { name: 'Open this change: keep the camera steady on step 4', exact: true });
  await change.click();
  const row = page.locator('[data-digest-list="label:map"] [aria-pressed="true"]');
  await expect(row).toBeFocused();
  await expect(page.getByTestId('change-detail')).toContainText('keep the camera steady on step 4');

  await reach.locator('[data-reach-off-map]').getByRole('button', { name: 'See every change', exact: true }).click();
  await expect(page.getByTestId('change-digest-groups').getByRole('option', { name: 'map: 18 changes', exact: true })).toBeFocused();

  await card.getByRole('link', { name: 'Show 결제 승인 on the map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\/\?p=/);
});
