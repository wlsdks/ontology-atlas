import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';

async function openEditor(page: import('@playwright/test').Page) {
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, 'ko');
  await page.goto('/ko/project/fallback/?slug=storefront&mode=edit&returnTo=%2Fproject%2Ffallback%2F%3Fslug%3Dstorefront&guides=off');
  await expect(page.getByRole('heading', { level: 1, name: '온라인 상점', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '이름', exact: true })).toHaveValue('Online Store');
}

/** Discard and Keep editing are proven in `ProjectEditorPage.loading.test.tsx`; this is where the refusal stands. */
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
