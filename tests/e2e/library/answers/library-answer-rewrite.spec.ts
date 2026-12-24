import { expect, test, type Page } from '@playwright/test';

import { openFolderFromFirstRun } from '../../open-folder';
import { seedFirstRunSeen } from '../../first-run-seed';
import { installLibraryWorkHarness } from '../../library-work-harness';
import { refundShop } from './refund-shop-fixture';

const band = (page: Page) => page.getByTestId('answer-band');
const topOf = async (page: Page, text: string) => (await page.getByTestId('library-reader').getByRole('heading', { name: text }).boundingBox())!.y;

/** The saved answer open, with a source about its question just come in. */
async function openAsking(page: Page) {
  const shop = refundShop('en');
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files: shop.files, writesNow: true });
  await openFolderFromFirstRun(page, 'en');
  await page.getByTestId('app-nav-rail-item-library').click();
  await page.getByTestId('library-questions-open').click();
  await harness.mutateSource(page, shop.decision.path, shop.decision.text);
  await expect(band(page)).toHaveAttribute('data-state', 'asks');
  await expect.poll(() => topOf(page, 'Facts'), { message: 'the band has settled' }).toBe(await topOf(page, 'Facts'));
  return { harness, shop };
}

async function press(page: Page, harness: Awaited<ReturnType<typeof openAsking>>['harness']) {
  await page.getByTestId('answer-refresh-start').click();
  await expect.poll(async () => (await harness.snapshot(page)).calls.map((call) => call.method)).toContain('session/prompt');
}

test('asking for a new answer moves nothing on the page', async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  const { harness } = await openAsking(page);
  const height = (await band(page).boundingBox())!.height;
  const facts = await topOf(page, 'Facts');
  await press(page, harness);
  await expect(band(page)).toHaveAttribute('data-state', 'writing');
  expect((await band(page).boundingBox())!.height).toBe(height);
  expect(await topOf(page, 'Facts')).toBe(facts);
  await expect(page.getByTestId('library-open-conversation')).toBeVisible();
});

test('an answer that arrives while the person reads further down leaves the text where it is', async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 600 });
  const { harness, shop } = await openAsking(page);
  await press(page, harness);
  await page.getByTestId('library-reader').getByRole('heading', { name: 'Decisions' }).evaluate((heading) => heading.scrollIntoView());
  const reading = await topOf(page, 'Decisions');
  await harness.answer(page, shop.rewritten);
  await expect(page.getByTestId(`library-wiki-${shop.answer}`)).toContainText('New answer ready');
  await expect(band(page)).toHaveAttribute('data-state', 'waits');
  expect(await topOf(page, 'Decisions')).toBe(reading);
  await band(page).scrollIntoViewIfNeeded();
  await page.getByTestId('answer-see-draft').click();
  await expect(page.getByTestId('answer-use-new')).toBeVisible();
});
