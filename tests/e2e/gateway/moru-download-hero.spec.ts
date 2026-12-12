import { expect, test } from '@playwright/test';

/** Moru on the Overview, beside the build section: its one playable home. */
test('keyboard petting and its context menu preserve focus and an explicit pause', async ({ page }) => {
  await page.goto('/en/overview/?guides=off');
  const pet = page.getByRole('button', { name: 'Pet Moru' });
  await pet.scrollIntoViewIfNeeded();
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
  await page.goto('/en/overview/?guides=off');
  const pet = page.getByRole('button', { name: 'Pet Moru' });
  await pet.scrollIntoViewIfNeeded();
  await pet.click();
  await expect(pet).toHaveAttribute('data-moru-reaction', 'shy');
  await expect(pet.locator('[data-moru-emote]')).toHaveCSS('opacity', '1');
  await expect(pet.locator('..').locator('..').getByRole('button')).toHaveCount(1);
  await pet.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Moru · reduced motion' })).toBeDisabled();
  expect(await pet.evaluate(element => element.closest('[data-moru-playground]')!.getAnimations({ subtree: true }).filter(a => !(a instanceof CSSTransition)).length)).toBe(0);
});
