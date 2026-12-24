import { expect, test, type Page } from '@playwright/test';
import enMessages from '../../../messages/en.json' with { type: 'json' };

import { seedFirstRunSeen } from '../first-run-seed';
import { openFolderFromFirstRun } from '../open-folder';
import { installLibraryWorkHarness } from '../library-work-harness';

const FITTING_PAGE = [
  '---',
  'title: Architecture',
  'created_by: agent:claude',
  'compiled_at: 2026-09-20T00:00:00.000Z',
  'sources:',
  '  - sources/architecture.docx',
  'source_hash: abc123',
  'status: compiled',
  'summary: What the architecture page records and where it came from.',
  '---',
  '',
  '## Summary',
  '',
  'The renderer is a custom canvas surface. [[src:sources/architecture.docx#p1]]',
  '',
  '## Facts',
  '',
  '- State lives in React and the URL. [[src:sources/architecture.docx#p2]]',
  '',
  '## Decisions',
  '',
  '- Another renderer needs a decision. [[src:sources/architecture.docx#p3]]',
  '',
  '## Open questions',
  '',
  '- Nothing outstanding.',
  '',
  '## Not in sources',
  '',
  '- Nothing.',
].join('\n');

test('an explicit question report still asks before a write when the folder allows automatic Wiki writes', async ({ page }) => {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {
    writeMode: 'auto', filePermission: true, permissionText: FITTING_PAGE, askBeforeEveryWrite: false, pathVerdict: 'allow-inside-vault',
  });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/library/?tab=wiki&guides=off&e2e=1');
  await page.getByTestId('question-desk-input').fill('What does the architecture build?');
  await page.getByTestId('question-desk-search').click();
  await page.getByTestId('question-desk-summarize').click();
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'thinking');
  await harness.read(page);
  await harness.wait(page);
  const permission = page.getByTestId('acp-permission-card');
  await expect(permission).toBeVisible();
  expect((await harness.snapshot(page)).writes).toEqual([]);
  await permission.getByRole('button', { name: 'Deny', exact: true }).click();
  await expect(permission).toHaveCount(0);
  expect((await harness.snapshot(page)).writes).toEqual([]);
});

type Harness = Awaited<ReturnType<typeof installLibraryWorkHarness>>;

const requestsSent = async (page: Page, harness: Harness) => (await harness.snapshot(page)).calls
  .filter((call) => call.method === 'session/prompt')
  .map((call) => (call.params as { params: { prompt: unknown } }).params.prompt);

async function investigateWithTwoAgents(page: Page) {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {
    runtimeIds: ['claude-acp', 'codex-acp'], writeMode: 'auto', filePermission: true, permissionText: FITTING_PAGE,
  });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/library/?tab=wiki&guides=off&e2e=1');
  await page.getByTestId('question-desk-input').fill('What does the architecture build?');
  await page.getByTestId('question-desk-search').click();
  await page.getByTestId('question-desk-summarize').click();
  await expect.poll(async () => (await requestsSent(page, harness)).length).toBe(1);
  return harness;
}

async function pickCodex(page: Page, harness: Harness) {
  await page.getByTestId('acp-chat-runtime').click();
  await page.getByRole('option', { name: 'Codex', exact: true }).click();
  await expect.poll(async () => (await harness.snapshot(page)).calls.filter((call) => call.method === 'session/new').length).toBe(2);
}

/** Picking another agent ends the turn that runs, and the agent picked sends its request once. */
async function handReportToCodex(page: Page) {
  const harness = await investigateWithTwoAgents(page);
  await pickCodex(page, harness);
  await expect.poll(async () => (await requestsSent(page, harness)).length).toBe(2);
  const [first, handed] = await requestsSent(page, harness);
  expect(handed, 'Codex is asked exactly what the first agent was asked').toEqual(first);
  return harness;
}

test('a report handed to another runtime keeps its read-only authority', async ({ page }) => {
  const harness = await handReportToCodex(page);
  await harness.read(page);
  await harness.wait(page);
  const permission = page.getByTestId('acp-permission-card');
  await expect(permission).toBeVisible();
  await permission.getByRole('button', { name: 'Deny', exact: true }).click();
  await expect(permission).toHaveCount(0);
  expect((await harness.snapshot(page)).writes).toEqual([]);
  expect(await requestsSent(page, harness), 'the report was handed over more than once').toHaveLength(2);
});

test('a switched-runtime report retains strict filing instead of becoming an ordinary answer', async ({ page }) => {
  const harness = await handReportToCodex(page);
  await harness.answer(page, 'This freeform response is not a four-section report. [[src:sources/architecture.docx#p1]]');
  const file = page.getByTestId('library-file-answer');
  await expect(file).toBeVisible();
  await file.click();
  await expect.poll(async () => {
    if ((await harness.snapshot(page)).writes.length > 0) return 'wrote';
    return await page.getByTestId('library-file-answer-note').isVisible() ? 'refused' : 'pending';
  }).toBe('refused');
  await expect(page.getByTestId('library-file-answer-note')).toHaveText(enMessages.library.questionDesk.report.fileRefused.shape);
  await expect(page.getByTestId('question-desk-report')).toBeVisible();
  await expect(page.locator('#question-desk-report-title')).toHaveText('What does the architecture build?');
  await expect(page.getByTestId('question-desk-report-raw')).toBeVisible();
  expect((await harness.snapshot(page)).writes).toEqual([]);
});

test('editing the question leaves the old report nowhere to land, on this agent or the next', async ({ page }) => {
  const harness = await investigateWithTwoAgents(page);
  await page.getByTestId('question-desk-input').fill('A different current question');
  const nothingOffered = async () => {
    await expect(page.getByTestId('question-desk-input')).toHaveValue('A different current question');
    await expect(page.getByTestId('question-desk-report')).toHaveCount(0);
    await expect(page.getByTestId('library-file-answer')).toHaveCount(0);
  };
  await harness.answer(page, 'An old report reply. [[src:sources/architecture.docx#p1]]');
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  await nothingOffered();
  await pickCodex(page, harness);
  // Codex could take a request now, so one sent on its own would have gone out.
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  await nothingOffered();
  expect(await requestsSent(page, harness), 'the next agent was sent the old question').toHaveLength(1);
  expect((await harness.snapshot(page)).writes).toEqual([]);
});
