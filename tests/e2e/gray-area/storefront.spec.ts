import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import type { GrayAreaChange, GrayAreaSnapshot } from '../../../src/shared/lib/project-source/tauri-gray-area';
import evidence from './fixtures/storefront-evidence.json' with { type: 'json' };
import { checkGrayArea, folderFiles, grayAreaCalls, grayAreaPanel, installGrayAreaHarness, openChangedPage, openGrayAreaPreview, setGrayArea } from './harness';

/**
 * The online store example, where a capability names no code and its elements do. The evidence is
 * what the app's own check answered for Coupon Redemption on a repository with a file for each
 * element, whose last commit keeps a coupon used after a failed payment.
 */
const { changes, ...snapshot } = evidence;
const STORE = {
  concept: 'capabilities/coupon-redeem',
  files: folderFiles(join(process.cwd(), 'samples/storefront')),
  snapshot: snapshot as unknown as GrayAreaSnapshot,
  change: changes[0] as GrayAreaChange,
};
const BROKEN_SENTENCE = 'a failed payment must hand it back';

test('a capability without code shows the code of its element beside its own sentence', async ({ page }) => {
  await installGrayAreaHarness(page, { ...STORE, runtimeIds: ['claude-acp'] });
  await checkGrayArea(page);
  for (const _time of ['first', 'second']) {
    await expect(page.getByTestId('gray-area-changed-source')).toHaveCount(1);
    await expect(page.getByTestId('gray-area-changed-source')).toContainText('Coupon Wallet');
    await openChangedPage(page);
    await expect(page.getByTestId('gray-area-changed-code')).toContainText('the coupon stays used');
    await expect(page.getByTestId('gray-area-finding')).toContainText(BROKEN_SENTENCE);
    await grayAreaPanel(page).getByRole('button', { name: 'Back to the list' }).click();
  }
  await openChangedPage(page);
  await grayAreaPanel(page).getByRole('button', { name: 'Ask Claude Agent' }).click();
  await grayAreaPanel(page).getByRole('button', { name: 'See the prompt' }).click();
  await expect(page.getByTestId('gray-area-exact-request')).toContainText(BROKEN_SENTENCE);
});

test('a concept with no code around it is told so, and can be checked again once it has', async ({ page }) => {
  await installGrayAreaHarness(page, STORE);
  await setGrayArea(page, { refusal: { read: 'scope_no_code' } });
  await openGrayAreaPreview(page);
  await page.getByTestId('gray-area-scope-preview').getByRole('button').click();
  const refused = page.getByTestId('gray-area-unavailable');
  await expect(refused).toContainText('there is no code to compare');
  await expect(refused).not.toContainText('too large');
  await setGrayArea(page, { refusal: {} });
  await refused.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('gray-area-changed-source')).toBeVisible();
  expect(await grayAreaCalls(page, 'read_gray_area_evidence')).toBe(2);
});
