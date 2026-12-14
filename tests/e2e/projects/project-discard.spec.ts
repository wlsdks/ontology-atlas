import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';

async function openEditor(page: import('@playwright/test').Page) {
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, 'ko');
  await page.goto('/ko/project/fallback/?slug=storefront&mode=edit&returnTo=%2Fproject%2Ffallback%2F%3Fslug%3Dstorefront&guides=off');
  await expect(page.getByRole('heading', { level: 1, name: '온라인 상점', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '이름', exact: true })).toHaveValue('Online Store');
}

test('unsaved project edits survive Escape and Keep editing, then leave only on explicit discard', async ({ page }) => {
  await openEditor(page);
  const name = page.getByRole('textbox', { name: '이름', exact: true });
  const original = await name.inputValue();
  const originalHeading = await page.getByRole('heading', { level: 1 }).innerText();
  await name.fill('Unsaved project probe');
  const cancel = page.getByRole('button', { name: '취소', exact: true }).first();
  await cancel.click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('project-discard-dialog')).toBeHidden();
  await expect(name).toHaveValue('Unsaved project probe');
  await cancel.click();
  const dialog = page.getByTestId('project-discard-dialog');
  await expect(dialog.getByRole('button', { name: '계속 편집' })).toBeFocused();
  await dialog.getByRole('button', { name: '계속 편집' }).click();
  await expect(dialog).toBeHidden();
  await expect(cancel).toBeFocused();
  await expect(name).toHaveValue('Unsaved project probe');
  await page.getByTestId('project-editor-back-link').click();
  await dialog.getByRole('button', { name: '버리고 나가기' }).click();
  await expect(page).toHaveURL(/\/project\/fallback\/\?slug=storefront$/);
  await expect(page.getByRole('heading', { name: originalHeading, exact: true })).toBeVisible();
  await page.goto('/ko/project/fallback/?slug=storefront&mode=edit&guides=off');
  await expect(page.getByRole('textbox', { name: '이름', exact: true })).toHaveValue(original);
});

test('discarding for Duplicate opens the requested copy from saved data', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('textbox', { name: '이름', exact: true }).fill('Unsaved duplicate probe');
  await page.getByTestId('project-editor-duplicate').click();
  await page.getByTestId('project-discard-dialog').getByRole('button', { name: '버리고 나가기' }).click();
  await expect(page).toHaveURL(/\/project\/new\/\?from=storefront&returnTo=/);
  await expect(page.getByRole('textbox', { name: '이름', exact: true })).not.toHaveValue('Unsaved duplicate probe');
});

test('a refused save names the folded error beside the button, clear of the title bar', async ({ page }) => {
  await openEditor(page);
  const links = page.getByTestId('project-input-links');
  await links.fill('홈페이지');
  await page.locator('[aria-controls="project-form-operations-content"]').scrollIntoViewIfNeeded();
  await page.locator('[aria-controls="project-form-story-content"]').click();
  await page.getByRole('textbox', { name: '이름', exact: true }).fill('');
  await page.getByTestId('project-save-top').click();
  const refusal = page.getByTestId('project-error-banner');
  await expect(refusal).toBeInViewport({ ratio: 1 });
  const inSight = (id: string) => page.getByTestId(id).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + 2));
  });
  await page.getByTestId('project-danger-row').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('project-danger-row')).toBeInViewport();
  await expect.poll(() => inSight('project-save-seat')).toBe(true);
  await expect.poll(() => inSight('project-error-banner')).toBe(true);

  await page.locator('[aria-controls="project-form-story-content"]').click();
  await expect(refusal).toBeHidden();
  await links.fill('홈페이지|https://example.com');
  await expect(page.getByTestId('project-error-links')).toBeHidden();
});
