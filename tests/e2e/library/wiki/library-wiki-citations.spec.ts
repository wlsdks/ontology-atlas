import { expect, test, type Page } from '@playwright/test';

import { openAgentTurnMap } from '../../agents/agent-turn-on-map';
import { seedFirstRunSeen } from '../../first-run-seed';
import { installLibraryWorkHarness } from '../../library-work-harness';
import { openFolderFromFirstRun } from '../../open-folder';

const files = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Refunds\nslug: refunds\n---\n',
  'sources/refund-policy.md': '# Refund policy\nRefunds are asked for within 14 days.\nMoney goes back within three days.\n',
  'wiki/refunds.md': '---\ntitle: Refund rules\ncreated_by: agent:claude\nsources:\n  - sources/refund-policy.md\nstatus: draft\nsummary: Rules.\n---\n\n## Summary\n\nRules.\n',
};
const answer = [
  '## Answer',
  'Money goes back within three days. [[src:sources/refund-policy.md#l3]] [[src:sources/refund-policy.md#l2]]',
  '## Source-backed evidence',
  '- [[wiki/refunds]] says the same. [[src:sources/refund-policy.md#l3]]',
  '## Disagreements or changed claims',
  '- None.',
  '## Unknowns and search limits',
  '- None.',
].join('\n');

async function reportWritten(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/library/?tab=wiki&guides=off&e2e=1');
  await page.getByTestId('question-desk-input').fill('When does the money go back?');
  await page.getByTestId('question-desk-search').click();
  await page.getByTestId('question-desk-summarize').click();
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'thinking');
  await harness.answer(page, answer);
  await expect(page.getByTestId('question-desk-report')).toBeAttached();
}

const citedLine = (page: Page) => page.getByTestId('wiki-citation-popover').getByTestId('wiki-citation-cited');

test('a report cites as a page does, and prints the full address', async ({ page }) => {
  await reportWritten(page, { width: 1512, height: 950 });
  const report = page.getByTestId('question-desk-report');
  const citations = report.locator('button[data-citation-address]');
  await expect(citations).toHaveText(['refund policy, line 3', 'line 2', 'refund policy, line 3']);
  // The evidence keeps to the sentence's last row.
  const lead = citations.first().locator('xpath=..');
  await expect(lead).toHaveCSS('white-space', 'nowrap');
  await expect(lead).toHaveText('days.refund policy, line 3');

  await citations.first().click();
  await expect(citedLine(page)).toHaveText('Money goes back within three days.');
  // A second press on the open citation closes it.
  await citations.first().click();
  await expect(page.getByTestId('wiki-citation-popover')).toHaveCount(0);

  await page.emulateMedia({ media: 'print' });
  await expect(citations.first().locator('span')).toBeHidden();
  expect(await citations.first().evaluate((button) => getComputedStyle(button, '::after').content)).toBe('"sources/refund-policy.md#l3"');
  await page.emulateMedia({ media: 'screen' });

  await report.getByRole('button', { name: 'Refund rules' }).click();
  await expect(page.getByTestId('library-wiki-title')).toHaveText('Refund rules');
});

test('a citation in a chat that covers the Wiki shows its passage, and its source is not left behind the chat', async ({ page }) => {
  await reportWritten(page, { width: 1040, height: 720 });
  const chat = page.getByTestId('acp-chat-panel');
  const citation = chat.locator('button[data-citation-address]').first();
  await expect(citation).toHaveText('refund policy, line 3');
  await expect(chat.locator('[data-acp-entry="agent"]')).not.toContainText('[[');
  await citation.click();
  await expect(citedLine(page)).toHaveText('Money goes back within three days.');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wiki-citation-popover')).toHaveCount(0);
  // Escape closed the passage, not the chat.
  await expect(chat).toBeVisible();
  await expect(citation).toBeFocused();

  await citation.click();
  await page.getByTestId('wiki-citation-open-source').click();
  await expect(page.getByTestId('library-agent-dock-frame')).toHaveAttribute('data-dock-state', 'put-away');
  await expect(page.getByTestId('library-source-arrival')).toContainText('Money goes back within three days.');

  // Coming back finds the conversation, and the citation opens again.
  await page.getByTestId('library-open-conversation').click();
  await citation.click();
  await expect(citedLine(page)).toHaveText('Money goes back within three days.');
});

test('a citation in the chat beside the map opens over the map, and its source opens in the Wiki', async ({ page }) => {
  const { harness, send } = await openAgentTurnMap(page, { files, locale: 'en', width: 1512, height: 950, reducedMotion: true });
  await send('When does the money go back?');
  await harness.answer(page, 'Within three days. [[src:sources/refund-policy.md#l3]]');
  const citation = page.getByTestId('acp-chat-panel').locator('button[data-citation-address]');
  await citation.click();
  const popover = page.getByTestId('wiki-citation-popover');
  await expect(citedLine(page)).toHaveText('Money goes back within three days.');
  // Nothing of the map or the dock stands over it.
  await expect.poll(() => popover.evaluate((panel) => {
    const box = panel.getBoundingClientRect();
    return panel.contains(document.elementFromPoint(box.left + box.width / 2, box.top + 12));
  })).toBe(true);
  await page.getByTestId('wiki-citation-open-source').click();
  await expect(page).toHaveURL(/\/library\/\?.*source=/u);
  await expect(page.getByTestId('library-source-arrival')).toContainText('Money goes back within three days.');
});
