import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime } from './desktop-rail-arrival-harness';

test.beforeEach(async ({ page }) => {
  await installDesktopRailRuntime(page);
});

test('a pending folder choice replaces play with the existing waiting state', async ({ page }) => {
  // The folder dialog stays open: its answer never comes.
  await page.addInitScript(() => {
    const runtime = window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown> } };
    const answer = runtime.__TAURI_INTERNALS__.invoke;
    runtime.__TAURI_INTERNALS__.invoke = (command, args) => command === 'pick_vault_directory' ? new Promise(() => {}) : answer(command, args);
  });
  await page.goto('/en/?guides=off');
  const stage = page.locator('[data-moru-playground]');
  await expect(stage).toHaveAttribute('data-moru-context', 'folder');
  const previousStage = await stage.elementHandle();
  await page.getByRole('button', { name: /Open (?:a|my) folder/ }).click();
  await expect(stage).toHaveCount(0);
  await expect(page.locator('[role="status"][data-wait-stage]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pet Moru' })).toHaveCount(0);
  expect(await previousStage!.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
});

test('keyboard petting and its context menu preserve focus and an explicit pause', async ({ page }) => {
  await page.goto('/en/?guides=off');
  const pet = page.getByRole('button', { name: 'Pet Moru' });
  await pet.focus();
  await page.keyboard.press('Enter');
  await expect(pet).toHaveAttribute('data-moru-reaction', 'shy');
  await expect(pet).toBeFocused();
  await expect(pet).not.toHaveAttribute('data-moru-reaction');
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Pause Moru animation' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pet).toBeFocused();
  await pet.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pause Moru animation' }).click();
  await pet.click();
  await expect(pet).toHaveAttribute('data-moru-paused', 'true');
  await expect(pet).toHaveAttribute('data-moru-reaction');
  await expect(pet).not.toHaveAttribute('data-moru-reaction', 'shy');
  await expect.poll(() => pet.evaluate(element => element.closest('[data-moru-playground]')!.getAnimations({ subtree: true }).filter(a => !(a instanceof CSSTransition)).every(a => a.playState === 'paused'))).toBe(true);
});

test('reduced motion offers still feedback without starting any animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en/?guides=off');
  const pet = page.getByRole('button', { name: 'Pet Moru' });
  await pet.click();
  await expect(pet).toHaveAttribute('data-moru-reaction', 'shy');
  await expect(pet.locator('[data-moru-emote]')).toHaveCSS('opacity', '1');
  await expect(pet.locator('..').locator('..').getByRole('button')).toHaveCount(1);
  await pet.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Moru · reduced motion' })).toBeDisabled();
  expect(await pet.evaluate(element => element.closest('[data-moru-playground]')!.getAnimations({ subtree: true }).filter(a => !(a instanceof CSSTransition)).length)).toBe(0);
});
