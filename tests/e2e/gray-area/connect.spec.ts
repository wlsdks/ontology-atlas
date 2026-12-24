import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import type { GrayAreaLines, GrayAreaSnapshot } from '../../../src/shared/lib/project-source/tauri-gray-area';
import type { LibraryWorkHarness } from '../library-work-harness';
import evidence from './fixtures/storefront-evidence.json' with { type: 'json' };
import { folderFiles, grayAreaCalls, grayAreaPanel, installGrayAreaHarness, openGrayAreaPreview, setGrayArea } from './harness';

/** The online store beside a second project whose name comes first, in one repository nobody connected. */
const { changes, ...snapshot } = evidence;
const REPOSITORY = '/work/online-store';
const files = {
  ...folderFiles(join(process.cwd(), 'samples/storefront')),
  'academy.md': '---\nuid: 0f0f3f0a-3c1b-4d38-9d53-6f3b0c3b7a10\nslug: academy\nkind: project\ntitle: Academy\ndisplay_ko: 온라인 강의\ndomains: []\n---\nCourses.\n',
};
const STORE = {
  locale: 'ko', concept: 'capabilities/coupon-redeem', files, repository: REPOSITORY,
  snapshot: snapshot as unknown as GrayAreaSnapshot, change: changes[0] as GrayAreaLines,
} as const;

const boundProjects = async (page: Page, work: LibraryWorkHarness) => {
  const record = (await work.snapshot(page)).files['.ontology-atlas/project-sources.json'];
  return record ? (JSON.parse(record) as { bindings: { projectSlug: string; rootPath: string }[] }).bindings.map(({ projectSlug, rootPath }) => [projectSlug, rootPath]) : [];
};
async function openCheck(page: Page) {
  await page.getByTestId('map-detail-panel-more-menu-trigger').click();
  await page.getByTestId('map-detail-panel-action-gray-area').click();
}

test('a project with no code folder is connected from the check, which then runs', async ({ page }) => {
  const work = await installGrayAreaHarness(page, STORE);
  await openCheck(page);
  const failed = page.getByTestId('gray-area-unavailable');
  await expect(failed).toContainText('온라인 쇼핑몰의 코드 폴더를 아직 연결하지 않았어요.');
  await expect(failed).toContainText('online-store');
  expect(await boundProjects(page, work), 'nothing is written before the press').toEqual([]);
  await failed.getByRole('button', { name: '연결하고 검사하기' }).click();
  await expect(page.getByTestId('gray-area-changed-source')).toBeVisible();
  expect(await boundProjects(page, work)).toEqual([['storefront', REPOSITORY]]);
  expect(await grayAreaCalls(page, 'read_gray_area_evidence')).toBe(1);

  await grayAreaPanel(page).getByRole('button', { name: '닫기' }).first().click();
  await openGrayAreaPreview(page);
  await expect(page.getByTestId('gray-area-scope-preview'), 'the connection holds the second time').toContainText('online-store');
});

test('a check that failed does not cover the concept on the way back', async ({ page }) => {
  await installGrayAreaHarness(page, STORE);
  await openCheck(page);
  await expect(page.getByTestId('gray-area-unavailable')).toBeVisible();
  await page.getByTestId('app-nav-rail').getByRole('link', { name: '위키', exact: true }).click();
  // The address changes before the wiki stands; only then was the map left.
  await expect(grayAreaPanel(page)).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('map-detail-panel')).toBeVisible();
  await expect(grayAreaPanel(page)).toHaveCount(0);
});

test('a smaller scope chosen in the search is checked in the panel that asked for it', async ({ page }) => {
  await installGrayAreaHarness(page, STORE);
  await openCheck(page);
  await setGrayArea(page, { refusal: { read: 'scope_limit' } });
  await page.getByRole('button', { name: '연결하고 검사하기' }).click();
  const failed = page.locator('[data-testid="gray-area-unavailable"][data-failure="scopeTooLarge"]');
  await expect(failed).toBeVisible();
  await setGrayArea(page, { refusal: {} });
  await failed.getByRole('button', { name: '범위 선택' }).click();
  await page.getByRole('combobox').fill('보유 쿠폰함');
  await page.getByRole('option', { name: /보유 쿠폰함/ }).first().click();
  await expect(page.getByTestId('gray-area-evidence')).toBeVisible();
  await expect(page).toHaveURL(/coupon-wallet/);
  expect(await grayAreaCalls(page, 'read_gray_area_evidence')).toBe(2);
});
