import { expect, test, type Page } from '@playwright/test';

import { waitFrames } from '../settle';
import { openWikiTurn, type WikiTurn } from './wiki-turn';

/** What the chat shows of a request that reads originals and writes wiki pages, and what its box undoes. */

const SOURCES = ['minutes', 'storage', 'refunds', 'interview'];

async function readAll(turn: WikiTurn, prefix = 'r') {
  for (const name of SOURCES) await turn.file(`${prefix}-${name}`, 'Read', `sources/${name}.md`);
}

test('a page is one row that opens it, finished reads are one line, and the rule is said once and changed there', async ({ page }) => {
  const turn = await openWikiTurn(page);
  await turn.ask('Write the wiki from the sources.');
  await readAll(turn);
  await turn.file('r-lost', 'Read', 'sources/lost.md', 'failed');
  await expect(page.locator('[data-file-step="read-source"]')).toHaveCount(5);

  await turn.writeUnasked();
  await turn.file('w-refunds', 'Edit', 'wiki/refunds.md', 'in_progress');
  const fold = page.getByTestId('acp-chat-reads-fold');
  await expect(fold).toHaveText(/Read 5 sources · sources\/minutes\.md and 4 more\s*done/);
  // The failed read explains the answer, so it stays a row; the running page is named and no press yet.
  await expect(page.locator('[data-file-step="read-source"]')).toHaveCount(1);
  await expect(page.locator('[data-file-step="change-page"]')).toContainText('wiki/refunds.md');
  await expect(page.getByTestId('acp-chat-open-page')).toHaveCount(1);
  await expect(page.locator('[data-notice="auto-allowed"]')).toHaveCount(0);
  await expect(page.getByTestId('acp-permission-card')).toHaveCount(0);

  const rule = page.getByTestId('acp-chat-wiki-rule');
  await expect(rule).toHaveCount(1);
  await expect(rule).toContainText('Only wiki pages are saved without asking');
  await page.getByTestId('acp-chat-wiki-rule-change').click();
  await expect(rule).toContainText('From the next page on, you are asked before saving');
  expect(await page.evaluate(() => localStorage.getItem('library.wikiWriteMode'))).toBe('ask');

  await fold.click();
  await expect(page.locator('[data-file-step="read-source"]')).toHaveCount(6);
  await page.getByTestId('acp-chat-open-page').click();
  await expect(page).toHaveURL(/page=wiki(%2F|\/)architecture/);
});

test('the box undoes this request but for an edited file, and closing it confirms nothing', async ({ page }) => {
  const turn = await openWikiTurn(page);
  await turn.ask('Write two pages.');
  await turn.leave([{ paths: ['wiki/a.md'] }, { paths: ['wiki/b.md'] }]);
  await turn.end('Written.');
  await turn.ask('Now two more, and fix the first.');
  await expect(page.getByTestId('agent-undo-saved-line')).toHaveText('2 files saved');
  await turn.leave([{ paths: ['wiki/a.md'], change: 'modified' }, { paths: ['wiki/c.md'], edited: true }, { paths: ['wiki/d.md'] }]);
  await turn.end('Done.');

  const box = page.getByTestId('agent-undo-changes');
  await expect(box.getByTestId('agent-undo-saved')).toHaveText('3 files, saved');
  await box.getByTestId('agent-undo-request-button').click();
  await expect(box.getByTestId('agent-undo-refused')).toContainText('wiki/c.md');
  await expect(box.getByTestId('agent-undo-saved')).toHaveText('1 file, saved');
  await expect(box.locator('[data-testid="agent-undo-file"][data-undone="true"]')).toHaveText([/wiki\/a\.md/, /wiki\/d\.md/]);

  await box.getByTestId('agent-undo-earlier-toggle').click();
  // Its page went back with this request, so nothing stands over the earlier one any more.
  await expect(box.getByTestId('agent-undo-group-button')).toBeEnabled();
  await expect(box.getByTestId('agent-undo-group')).not.toContainText('changed again later');

  await box.getByRole('button', { name: 'Collapse' }).click();
  await expect(page.getByTestId('agent-undo-saved-line')).toHaveText('3 files saved');
  await page.getByTestId('agent-undo-reopen').click();
  await expect(box.getByTestId('agent-undo-request-button')).toHaveText('Undo 1');
});

const LONG = Array.from({ length: 24 }, (_, index) => `Paragraph ${index + 1} of an answer that is long enough to scroll the conversation well past its rows.`).join('\n\n');

/** The largest distance the marked line travelled on screen until `until` holds, frame by frame. */
async function travelOf(page: Page, text: string, act: () => Promise<void>) {
  await page.getByTestId('acp-chat-transcript').evaluate((list, words) => {
    const line = [...list.querySelectorAll('p')].find((entry) => entry.textContent?.startsWith(words));
    if (!line) throw new Error(`no line starts with ${words}`);
    const probe = { max: 0, running: true };
    (window as unknown as { __travel: typeof probe }).__travel = probe;
    const from = line.getBoundingClientRect().top;
    const sample = () => {
      if (!probe.running) return;
      probe.max = Math.max(probe.max, Math.abs(line.getBoundingClientRect().top - from));
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, text);
  await act();
  await waitFrames(page, 30);
  return page.evaluate(() => {
    const { __travel: probe } = window as unknown as { __travel: { max: number; running: boolean } };
    probe.running = false;
    return probe.max;
  });
}

test.describe('reads folding under a reader', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('rows folding below what the person reads move nothing they read', async ({ page }) => {
    const turn = await openWikiTurn(page);
    await turn.ask('Say what you see.');
    await turn.end(LONG);
    await turn.ask('Once more, with the sources.');
    await readAll(turn);
    await page.getByTestId('acp-chat-transcript').hover();
    await page.mouse.wheel(0, -500);
    await waitFrames(page, 20);
    const travel = await travelOf(page, 'Paragraph 20', () => turn.file('w', 'Write', 'wiki/a.md', 'in_progress'));
    await expect(page.locator('[data-reads-folded="true"]')).toHaveCount(1);
    expect(travel).toBeLessThanOrEqual(1);
  });

  test('a stretch already scrolled past folds without moving the text under it', async ({ page }) => {
    const turn = await openWikiTurn(page, { height: 640 });
    // The app's WebKit keeps no scroll anchor; Chromium's would hide a missing correction.
    await page.addStyleTag({ content: '[data-chat-scroller] { overflow-anchor: none }' });
    await turn.ask('Read a great many of them.');
    for (let index = 0; index < 30; index += 1) await turn.file(`r-${index}`, 'Read', `sources/${index}.md`);
    // Failed reads stay rows at the end of the stretch: something to look at below the ones that fold.
    for (let index = 0; index < 30; index += 1) await turn.file(`f-${index}`, 'Read', `sources/lost-${index}.md`, 'failed');
    await page.getByTestId('acp-chat-transcript').hover();
    await page.mouse.wheel(0, -60);
    await waitFrames(page, 20);
    const travel = await travelOf(page, 'Read a source · sources/lost-20.md', () => turn.file('w', 'Write', 'wiki/a.md', 'in_progress'));
    await expect(page.locator('[data-reads-folded="true"]')).toHaveCount(1);
    expect(travel).toBeLessThanOrEqual(1);
  });

  test('a reader at the end still follows the conversation after the rows fold', async ({ page }) => {
    const turn = await openWikiTurn(page);
    await page.addStyleTag({ content: '[data-chat-scroller] { overflow-anchor: none }' });
    await turn.ask('Say what you see.');
    await turn.end(LONG);
    await turn.ask('Once more, with the sources.');
    // Eight rows in sight, so they close by moving and the end comes up to the reader.
    await readAll(turn);
    await readAll(turn, 'again');
    await waitFrames(page, 20);
    await turn.file('w', 'Write', 'wiki/a.md');
    await expect(page.locator('[data-reads-folded="true"]')).toHaveCount(1);
    await turn.harness.stream(page, [LONG], { perSecond: 60 });
    await expect.poll(() => page.getByTestId('acp-chat-transcript').evaluate((list) => {
      const distance = list.scrollHeight - list.clientHeight - list.scrollTop;
      return list.scrollTop > 0 && distance < 2;
    })).toBe(true);
    await expect(page.getByTestId('acp-chat-jump-latest')).toHaveCount(0);
  });
});
