import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';

type Reading = { field: string | null; heading: string | null; rows: number };

test('a reset changes the field count, the heading count and the rows in the same frame', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('atlas.appearance.text-size', 'larger');
    window.localStorage.setItem('atlas.appearance.map-drag-speed', '2');
  });
  await installDesktopRailRuntime(page);
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  // The map brings its own gear, and a sheet opened from the one before it goes with it.
  await expect(page.getByTestId('ontology-map-canvas')).toBeVisible();
  await page.locator('[data-testid="app-settings-trigger"]:visible').click();
  await expect(page.getByTestId('app-settings-popover')).toBeVisible();
  await page.getByTestId('app-settings-changed-only').click();
  await expect(page.getByTestId('app-settings-changed-count')).toHaveText('2');

  // Every animation frame from the first reset until the list is empty reads the three together.
  await page.evaluate(() => {
    const probe = window as unknown as { settingsFrames: Reading[]; settingsSampling: boolean };
    probe.settingsFrames = [];
    probe.settingsSampling = true;
    const read = (): Reading => ({
      field: document.querySelector('[data-testid="app-settings-changed-only-count"]')?.textContent ?? null,
      heading: document.querySelector('[data-testid="app-settings-changed-count"]')?.textContent ?? null,
      rows: document.querySelectorAll('[data-testid="app-settings-popover"] [data-setting-result]').length,
    });
    const tick = () => {
      probe.settingsFrames.push(read());
      if (probe.settingsSampling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByTestId('app-settings-changed-reset-pan-speed').click();
  await expect(page.getByTestId('app-settings-changed-count')).toHaveText('1');
  await page.getByTestId('app-settings-changed-reset-type-size').click();
  await expect(page.getByTestId('app-settings-changed-empty')).toBeVisible();
  await expect(page.getByTestId('app-settings-changed-count')).toHaveText('0');
  await expect(page.getByTestId('app-settings-reset-all')).toHaveCount(0);

  const frames = await page.evaluate(() => {
    const probe = window as unknown as { settingsFrames: Reading[]; settingsSampling: boolean };
    probe.settingsSampling = false;
    return probe.settingsFrames;
  });
  expect(frames.length).toBeGreaterThan(0);
  const disagreeing = frames.filter((frame) => !(frame.field === frame.heading && Number(frame.field) === frame.rows));
  expect(disagreeing, 'frames whose counts and rows disagree').toEqual([]);
});
