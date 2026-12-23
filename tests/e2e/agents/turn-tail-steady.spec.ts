import { expect, test, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';
import { openWikiPlace } from '../library/wiki-place';

/**
 * The conversation's last line comes and goes without moving the words above it: text already on
 * screen may rise as an answer grows, and never drops back.
 */

const lines = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => `- Line ${from + index}: the compile step rereads the sources this page cites.\n`);

async function openDockWithTurn(page: Page): Promise<LibraryWorkHarness> {
  await page.setViewportSize({ width: 1410, height: 840 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/library/?guides=off&e2e=1');
  await openWikiPlace(page);
  await page.getByTestId('library-open-conversation').click();
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Walk me through the whole compile.');
  await page.getByTestId('acp-chat-send').click();
  await expect(page.getByTestId('acp-turn-tail')).toHaveAttribute('data-tail', 'live');
  return harness;
}

/** Records, on every frame, where the first answer's first line sits and how tall the tail is. */
const sampleEveryFrame = (page: Page) => page.evaluate(() => {
  const probe = { tops: [] as number[], tails: [] as number[], running: true };
  Object.assign(window, { __tailProbe: probe });
  const first = document.querySelector('[data-testid="acp-chat-transcript"] [data-acp-entry="agent"] li');
  const sample = () => {
    if (!probe.running) return;
    probe.tops.push(first?.getBoundingClientRect().top ?? Number.NaN);
    probe.tails.push(document.querySelector('[data-testid="acp-turn-tail"]')?.getBoundingClientRect().height ?? 0);
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
});

test('the last line comes and goes through a whole turn without pushing the answer down', async ({ page }) => {
  const harness = await openDockWithTurn(page);
  const tail = page.getByTestId('acp-turn-tail');
  const transcript = page.getByTestId('acp-chat-transcript');

  await harness.stream(page, lines(1, 40), { perSecond: 60 });
  await expect(transcript.getByText('Line 40:')).toBeVisible();
  const overflow = await transcript.evaluate((list) => list.scrollHeight - list.clientHeight);
  expect(overflow, 'the transcript is full, so a taller tail would move its text').toBeGreaterThan(0);
  await sampleEveryFrame(page);

  await test.step('a pause brings the line back, and more text takes it away', async () => {
    await expect(tail).toHaveAttribute('data-tail', 'live');
    await harness.stream(page, lines(41, 6), { perSecond: 20 });
    await expect(tail).toHaveAttribute('data-tail', 'blank');
    await expect(transcript.getByText('Line 46:')).toBeVisible();
  });
  await test.step('an open call is the live line itself', async () => {
    const read = { toolCallId: 'read-one', title: 'mcp__atlas-vault__read_source', kind: 'read', rawInput: { file_path: 'sources/architecture.docx' } };
    await harness.tool(page, { ...read, status: 'in_progress' });
    await expect(page.locator('[data-acp-entry="tool"][data-tool-phase="running"]')).toBeVisible();
    await expect(tail).toHaveAttribute('data-tail', 'blank');
    await harness.tool(page, { ...read, status: 'completed' });
    await expect(tail).toHaveAttribute('data-tail', 'live');
  });
  await test.step('the last words land and the line says how long it took', async () => {
    await harness.stream(page, lines(47, 6), { perSecond: 20, endTurn: true });
    await expect(tail).toHaveAttribute('data-tail', 'took');
    await expect(transcript.getByText('Line 52:')).toBeVisible();
  });

  const { tops, tails } = await page.evaluate(() => {
    const probe = (window as unknown as { __tailProbe: { tops: number[]; tails: number[]; running: boolean } }).__tailProbe;
    probe.running = false;
    return { tops: probe.tops, tails: probe.tails };
  });
  const drop = Math.max(...tops.slice(1).map((top, index) => top - tops[index]!));
  console.log(`[turn-tail] ${tops.length} frames; largest drop ${drop.toFixed(2)}px; tail heights ${[...new Set(tails)].join(', ')}`);
  expect(tops.length, 'the turn was sampled').toBeGreaterThan(60);
  expect(drop, 'the answer was pushed down').toBeLessThanOrEqual(0.5);
  expect(new Set(tails), 'the tail changed height').toEqual(new Set([24]));
});
