import { expect, test, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../../first-run-seed';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../../library-work-harness';
import { openFolderFromFirstRun } from '../../open-folder';
import { refundShop } from './refund-shop-fixture';

const files = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Refunds\nslug: refunds\n---\n',
  'sources/refund-policy.md': '# Refund policy\nRefunds are asked for within 14 days.\nMoney goes back within three days.\n',
  'wiki/refunds.md': '---\ntitle: Refund rules\ncreated_by: agent:claude\nsources:\n  - sources/refund-policy.md\nstatus: draft\nsummary: Rules.\n---\n\n## Summary\n\nRules.\n',
};
const report = [
  '## Answer', 'Money goes back within three days. [[src:sources/refund-policy.md#l3]] The rule names no amount.',
  '## Source-backed evidence', '- A refund is asked for within 14 days. [[src:sources/refund-policy.md#l2]]',
  '## Disagreements or changed claims', '- None.', '## Unknowns and search limits', '- None.',
].join('\n');

const said = (page: Page) => page.getByTestId('acp-chat-panel').locator('[data-acp-entry="agent"]').last();
const place = (page: Page) => page.getByTestId('acp-chat-answer-place');
const door = (page: Page) => page.getByTestId('acp-chat-answer-door');
const dock = (page: Page) => page.getByTestId('library-agent-dock-frame');

async function askReport(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files, writesNow: true });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/library/?tab=wiki&guides=off&e2e=1');
  await page.getByTestId('question-desk-input').fill('When does the money go back?');
  await page.getByTestId('question-desk-search').click();
  await page.getByTestId('question-desk-summarize').click();
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'thinking');
  return harness;
}

const shortened = async (page: Page) => {
  await expect(said(page)).toContainText('Money goes back within three days.');
  await expect(said(page)).not.toContainText('The rule names no amount.');
};

test('a report in the reader is one cited sentence in the chat, wherever the reader goes and after it is saved', async ({ page }) => {
  const harness: LibraryWorkHarness = await askReport(page, { width: 1512, height: 950 });
  await harness.answer(page, report);
  await expect(page.getByTestId('question-desk-report')).toContainText('The rule names no amount.');
  await shortened(page);
  await expect(said(page).locator('button[data-citation-address]')).toHaveCount(1);
  await expect(place(page)).toHaveText('The report is open on the left.');
  await expect(page.getByTestId('library-file-answer'), 'the desk saves it').toHaveCount(0);

  // The reader moves on, and the way back stands where the report was named.
  await page.getByRole('button', { name: /^Refund rules/ }).first().click();
  await expect(page.getByTestId('library-wiki-title')).toHaveText('Refund rules');
  await door(page).click();
  await expect(page.getByTestId('question-desk-report')).toBeVisible();
  await expect(place(page)).toBeVisible();

  // Another tab and back: the chat is as short as it was left.
  await page.getByTestId('app-nav-rail-item-map').click();
  await page.getByTestId('app-nav-rail-item-library').click();
  if (await dock(page).getAttribute('data-dock-state').catch(() => null) !== 'open') await page.getByTestId('library-open-conversation').click();
  await shortened(page);

  await page.getByTestId('question-desk-file-report').click();
  await expect(page.getByTestId('library-page')).toHaveAttribute('data-library-state', 'wiki');
  await shortened(page);
  await expect(place(page)).toBeVisible();
});

test('in the smallest window the chat gives way to the report it names', async ({ page }) => {
  const harness = await askReport(page, { width: 1040, height: 720 });
  await harness.answer(page, report);
  await shortened(page);
  await door(page).click();
  await expect(dock(page)).toHaveAttribute('data-dock-state', 'put-away');
  await expect(page.getByTestId('question-desk-report')).toBeInViewport();
});

test('an answer the desk no longer holds stands whole in the chat', async ({ page }) => {
  const harness = await askReport(page, { width: 1512, height: 950 });
  await page.getByTestId('question-desk-input').fill('Something else');
  await harness.answer(page, report);
  await expect(said(page)).toContainText('The rule names no amount.');
  await expect(place(page).or(door(page))).toHaveCount(0);
});

test('a new answer to a saved question is one sentence in the chat until the person keeps the earlier one', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 950 });
  const shop = refundShop('en');
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files: shop.files, writesNow: true });
  await openFolderFromFirstRun(page, 'en');
  await page.getByTestId('app-nav-rail-item-library').click();
  await page.getByTestId('library-questions-open').click();
  await harness.mutateSource(page, shop.decision.path, shop.decision.text);
  await page.getByTestId('answer-refresh-start').click();
  await expect.poll(async () => (await harness.snapshot(page)).calls.map((call) => call.method)).toContain('session/prompt');
  await harness.answer(page, shop.rewritten);
  await expect(page.getByTestId('answer-use-new')).toBeVisible();
  await page.getByTestId('library-open-conversation').click();
  await expect(place(page)).toHaveText('The new answer is on the left.');
  await expect(said(page)).not.toContainText('## Facts');
  const short = await said(page).innerText();

  await page.getByTestId('answer-use-new').click();
  await expect(page.getByTestId('answer-use-new')).toHaveCount(0);
  await expect(place(page)).toBeVisible();
  expect(await said(page).innerText()).toBe(short);
});
