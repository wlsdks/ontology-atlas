import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault } from '../../desktop-rail-arrival-harness';
import { installLibraryWorkHarness } from '../../library-work-harness';
import { digest, wiki } from './library-question-desk-harness';
import { openWikiPlace } from '../wiki-place';

const refund = '# Refund handling\nRefund approval queues a stock restoration job.\nThe job may complete in the next inventory batch.\n';
const inventory = '# Inventory state\nRefund approval does not immediately restore inventory.\nA separate stock restoration job updates quantity after it runs.\n';
const project = '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Refunds\nslug: refunds\n---\n';

/**
 * Thirteen leads for "refund": eight wiki claims over two pages and five source passages over two
 * files. The claims cite lines without the word, so no passage is the place a claim cites.
 */
function thirteenLeads(): Record<string, string> {
  const returns = '# Returns\nRefund window is 15 days.\nRefund fee is 3 percent.\nRefund goes to the card.\nRefund rule four.\nOpened items are excluded.\nThe fee is waived for defects.\nCards are credited in five days.\nRule four covers sales.\n';
  const notes = '# Notes\nRefund queue runs nightly.\nRefund audit is weekly.\nThe queue starts at midnight.\nThe audit reads one week.\nIt skips holidays.\nIt reports to finance.\n';
  const page = (title: string, source: string, text: string, from: number, firstCited: number) => [
    '---', `title: ${title}`, 'created_by: agent:fixture', 'compiled_at: 2026-09-20T00:00:00Z',
    'sources:', `  - ${source}`, 'source_hash:', `  ${source}: ${digest(text)}`, 'status: draft', `summary: ${title}.`, '---',
    '## Summary', `${title}.`, '## Facts',
    ...[0, 1, 2, 3].map((offset) => `- Refund claim ${from + offset} about refund approval. [[src:${source}#l${offset + firstCited}]]`),
    '## Decisions', '## Open questions', '## Not in sources',
  ].join('\n');
  return {
    'project.md': project,
    'sources/returns.md': returns,
    'sources/notes.md': notes,
    'wiki/returns.md': page('Returns', 'sources/returns.md', returns, 1, 6),
    'wiki/notes.md': page('Notes', 'sources/notes.md', notes, 5, 4),
  };
}

async function openWiki(page: Page) {
  await page.goto('/en/');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByRole('heading', { name: 'Map', exact: true })).toBeVisible();
  await page.goto('/en/library/?tab=wiki&guides=off');
  await expect(page.getByTestId('question-desk-input')).toBeVisible();
}

test('one saved answer makes the header door Open saved answer with the question as its tooltip, also inside the More list at 200 percent text on a narrow screen', async ({ page }) => {
  const title = 'Which original explains refund approval, inventory restoration timing, exceptions, and the next batch conditions?';
  await installLibraryWorkHarness(page, { files: {
    'project.md': project,
    'sources/refund-handling.md': refund,
    'wiki/answers/retained.md': wiki(title, 'sources/refund-handling.md', digest(refund), 'Approval queues a restoration job.')
      .replace('status: draft', 'status: draft\nanswer_thread: wiki/answers/retained'),
  } });
  await openWiki(page);
  // The door names its action; the kept answer's title is its tooltip. The desk carries no second door.
  const door = page.getByTestId('library-questions-open');
  await expect(door).toHaveText('Open saved answer');
  await door.hover();
  await expect(page.getByRole('tooltip')).toHaveText(title);
  await expect(door).toHaveCount(1);
  await expect(page.getByTestId('library-question-desk').getByTestId('library-questions-open')).toHaveCount(0);
  await expect(page.getByTestId('question-desk-saved')).toContainText(title);
  await expect(page.getByTestId('question-desk-originals')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
  // The hovered door is hidden below `lg`, so its hint closes rather than sitting over the bar.
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  // Below `lg` the doors fold into More, where the entry says the same and stays inside the screen.
  await page.getByTestId('library-home-overflow').click();
  const question = page.getByTestId('library-questions-open-overflow');
  await expect(question).toHaveText('Open saved answer');
  await expect(question).toHaveAttribute('title', title);
  await expect.poll(() => question.evaluate((element) => {
    const button = element.getBoundingClientRect();
    return Math.max(-button.left, button.right - window.innerWidth);
  })).toBeLessThanOrEqual(1);
  await question.click();
  await expect(page.getByTestId('retained-answer-context')).toBeVisible();
});

test('a folder with no wiki page and no saved question starts from three originals', async ({ page }) => {
  await installLibraryWorkHarness(page, { files: {
    'project.md': project,
    'sources/a.md': refund, 'sources/b.md': inventory, 'sources/c.md': refund, 'sources/d.md': inventory,
  } });
  await openWiki(page);
  const originals = page.getByTestId('question-desk-originals');
  await expect(originals.getByRole('button')).toHaveCount(3);
  await expect(originals.getByTestId('question-desk-other-originals')).toContainText('1');
  await expect(page.getByTestId('question-desk-saved')).toHaveCount(0);
});

test('coverage opens from the info glyph, closes on Escape, and Tab walks field, search, the meaning line, glyph, report, then rows', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 901 });
  await installLibraryWorkHarness(page, { files: thirteenLeads() });
  await openWiki(page);
  const desk = page.getByTestId('library-question-desk');
  await page.getByTestId('question-desk-input').fill('When is a refund approved?');
  await page.getByTestId('question-desk-search').click();
  await expect(page.getByTestId('question-desk-lead')).toHaveCount(3);
  await expect(desk.locator('details, svg.lucide-plus, svg.lucide-minus, [class*="lucide-chevron"]')).toHaveCount(0);

  const glyph = page.getByTestId('question-desk-coverage-info');
  await glyph.click();
  const popover = page.getByTestId('question-desk-coverage-info-popover');
  await expect(popover).toContainText('Wiki 2/2 · Sources 2/2');
  await expect(popover).toContainText('Source freshness does not establish');
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(glyph).toBeFocused();

  await page.getByTestId('question-desk-input').focus();
  const firstRow = page.getByTestId('question-desk-lead').first();
  const stops = [
    page.getByTestId('question-desk-search'), page.getByTestId('meaning-desk-setup'), glyph, page.getByTestId('question-desk-summarize'),
    firstRow.locator('[data-lead-open]'),
  ];
  for (const stop of stops) {
    await page.keyboard.press('Tab');
    await expect(stop).toBeFocused();
  }
  const jev = firstRow.getByRole('button', { name: 'Check claim with Jev' });
  for (let presses = 0; presses < 4 && !(await jev.evaluate((element) => element === document.activeElement)); presses += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(jev).toBeFocused();
  await expect(jev).toHaveCSS('opacity', '1');
});

test('Wiki question desk finds contradictory leads and keeps the no-key source path usable', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 901 });
  await installDesktopRailRuntime(page, {
    'sources/refund-handling.md': refund,
    'sources/inventory-state.md': inventory,
    'wiki/refund-overview.md': wiki('Refund overview', 'sources/refund-handling.md', 'f'.repeat(64), 'Refund approval immediately restores stock.'),
    'wiki/inventory-state.md': wiki('Inventory state', 'sources/inventory-state.md', digest(inventory), 'Refund approval does not immediately restore inventory.'),
  }, undefined, { replaceFixture: true });
  await mountDesktopVault(page, 'en');
  await page.goto('/en/library/?tab=wiki&guides=off');
  await openWikiPlace(page);
  await expect(page.getByTestId('library-question-desk')).toBeVisible();
  // The app reads the wiki pages in the background after the folder opens, and the index shows the answer of that
  // read: the page whose source changed says so. A search begun before then would say the folder changed after it.
  await expect(page.getByTestId('library-index').getByRole('heading', { name: /Needs a look/ })).toBeVisible();
  await page.getByTestId('question-desk-input').fill('Does refund approval immediately restore stock?');
  await page.getByTestId('question-desk-search').click();
  const results = page.getByTestId('question-desk-results');
  await expect(results).toBeVisible();
  await expect(page.getByText('The folder changed after this search. Search again to use the current files.')).toBeHidden();
  await page.getByTestId('question-desk-coverage-info').click();
  const coverage = page.getByTestId('question-desk-coverage-info-popover');
  await expect(coverage).toContainText('Wiki 2/2 · Sources 2/2');
  await expect(coverage).not.toContainText('leads omitted');
  await page.keyboard.press('Escape');
  await page.getByTestId('question-desk-show-more').click();
  await expect(results.getByRole('button', { name: 'Refund approval immediately restores stock.' })).toBeVisible();
  // The line the stale claim cites says something else, so it stands beside the claim; the
  // inventory line says the same sentence as the claim citing it, so that pair is one row.
  await expect(results.getByRole('button', { name: 'Refund approval queues a stock restoration job.' })).toHaveCount(1);
  await expect(results.getByRole('button', { name: 'Refund approval does not immediately restore inventory.' })).toHaveCount(1);
  await expect(page.getByTestId('question-desk-results-head').getByRole('heading')).toHaveText('5 passages found');
  const stale = page.getByTestId('question-desk-lead').filter({ has: page.getByRole('button', { name: 'Refund approval immediately restores stock.' }) });
  await expect(stale).toContainText('Source needs review');
  // With no coding agent connected the report press is offered but cannot be used, and says why.
  await expect(page.getByTestId('question-desk-summarize')).toBeDisabled();
  await page.setViewportSize({ width: 1040, height: 720 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByTestId('question-desk-input')).toBeVisible();
  await expect(page.getByTestId('library-index')).toBeHidden();
  await expect(results.getByRole('button', { name: 'Refund approval immediately restores stock.' })).toBeVisible();
  await page.getByTestId('question-desk-browse').click();
  await expect(page.getByTestId('library-index')).toBeVisible();
  await page.getByTestId('question-desk-back').click();
  await expect(page.getByTestId('library-question-desk')).toBeVisible();
  await page.setViewportSize({ width: 1512, height: 901 });
  await stale.getByRole('button', { name: 'refund-handling.md · line 2' }).click();
  await expect(page.getByTestId('library-source-passage')).toHaveAttribute('data-state', 'resolved');
  await page.getByTestId('library-index-home').click();
  await openWikiPlace(page);
  await expect(page.getByTestId('library-question-desk')).toBeVisible();
  await expect(page.getByTestId('question-desk-input')).toHaveValue('Does refund approval immediately restore stock?');
  await expect(page.getByTestId('question-desk-results')).toBeVisible();
  await page.getByTestId('question-desk-input').fill('Who owns the lunar migration?');
  await page.getByTestId('question-desk-search').click();
  await expect(page.getByTestId('question-desk-unknown')).toContainText('Word search can miss documents in another language');
});
