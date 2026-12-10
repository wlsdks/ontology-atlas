import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';

/** How many times the app asked the system for a folder picker. */
async function pickerRequests(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.filter(
        (call) => call.command === 'pick_vault_directory',
      ).length,
  );
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'example');
});

test('Code explains what it will do first; Continue opens the project picker', async ({ page }) => {
  await page.getByTestId('first-run-code-project').click();
  const explainer = page.getByTestId('code-explainer');
  await expect(explainer).toBeVisible();
  await expect(page.getByTestId('code-explainer-steps').locator('li')).toHaveCount(3);
  // The stage shows what Code makes while it is explained.
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-preview', 'code');
  expect(await pickerRequests(page)).toBe(0);

  // Continue holds focus, so Enter presses it.
  await expect(page.getByTestId('code-explainer-continue')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(explainer).toHaveCount(0);
  await expect.poll(() => pickerRequests(page)).toBe(1);
  await expect(page.getByTestId('build-from-code-path')).toBeVisible();
});

test('Escape closes the Code explainer with nothing picked and focus back on Code, however it opened', async ({ page }) => {
  await page.keyboard.press('1');
  await expect(page.getByTestId('code-explainer')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('code-explainer')).toHaveCount(0);
  await expect(page.getByTestId('first-run-code-project')).toBeFocused();
  expect(await pickerRequests(page)).toBe(0);
});

test('FDE opens a creation step: what it makes, the folder it writes, its name and place, and Create', async ({ page }) => {
  await page.getByTestId('first-run-organization').click();
  // The step takes focus after its first paint; a Tab pressed at once still starts from it.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('first-run-shape-back')).toBeFocused();
  const steps = page.getByTestId('new-folder-steps');
  await expect(steps).toHaveAttribute('data-step', 'where');
  await expect(page.getByTestId('new-folder-what')).not.toBeEmpty();
  // The stage is the one preview: it marks what Create writes, and the step does not list it again.
  await expect(page.getByTestId('new-folder-preview')).toHaveCount(0);
  const row = (path: string) => page.locator(`[data-testid="door-scene"] [data-scene-row="${path}"]`).last();
  await expect(row('organization/_template.md')).toHaveAttribute('data-written', 'true');
  await expect(row('sources/')).toHaveAttribute('data-written', 'true');
  await expect(row('organization/units/')).toHaveAttribute('data-later', 'true');

  const name = page.getByTestId('new-folder-name');
  await expect(name).toHaveValue('customer-organization');
  await name.fill('claims engagement');
  await expect(row('root')).toContainText('claims engagement/');
  await expect(page.getByTestId('first-run-just-start')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('first-run-just-start')).toContainText('~/Ontology Atlas/claims engagement');
  await expect(page.getByTestId('new-folder-create')).toBeEnabled();
  // A name that cannot be a folder holds Create back and says why.
  await name.fill('a/b');
  await expect(page.getByTestId('new-folder-create')).toBeDisabled();
  await expect(name).toHaveAttribute('aria-invalid', 'true');

  // The stage plays the organization unfolding, under the typed name, while the step is open.
  await name.fill('claims');
  const stage = page.getByTestId('door-stage');
  await expect(stage).toHaveAttribute('data-stage-preview', 'organization');
  await expect(page.locator('[data-testid="door-scene"] [data-scene-row="root"]').last()).toContainText('claims/');
});

test('a creation step leaves by Escape or Back to the starters, its stage back to the example, and its light comes to rest', async ({ page }) => {
  const stage = page.getByTestId('door-stage');
  for (const leave of ['Escape', 'back'] as const) {
    await page.getByTestId('first-run-organization').click();
    await expect(page.getByTestId('new-folder-steps')).toHaveAttribute('data-step', 'where');
    await expect(stage).toHaveAttribute('data-stage-preview', 'organization');
    // Every animation on the stage ends: the light walks a few times, then the picture rests.
    const endless = await page.getByTestId('door-scene').evaluate((scene) =>
      scene.getAnimations({ subtree: true }).filter((animation) => animation.effect?.getComputedTiming().iterations === Infinity).length,
    );
    expect(endless).toBe(0);
    if (leave === 'Escape') await page.keyboard.press('Escape');
    else await page.getByTestId('first-run-shape-back').click();
    await expect(page.getByTestId('new-folder-steps')).toHaveCount(0);
    await expect(page.getByTestId('door-starters')).toBeVisible();
    await expect(page.getByTestId('first-run-organization')).toBeFocused();
    await expect(stage).toHaveAttribute('data-stage-state', 'example');
  }
});
