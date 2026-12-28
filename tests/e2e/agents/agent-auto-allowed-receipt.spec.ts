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
    writeMode: 'auto', filePermission: true, permissionText: FITTING_PAGE, askBeforeEveryWrite: false,
  });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/library/?tab=wiki&guides=off&e2e=1');
  await page.getByTestId('question-desk-input').fill('What does the architecture build?');
  await page.getByTestId('question-desk-search').click();
  await page.getByTestId('question-desk-summarize').click();
  await expect(page.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'thinking');
  await harness.read(page);
  await harness.wait(page);
  const permission = page.getByTestId('talk-permission-card');
  await expect(permission).toBeVisible();
  expect((await harness.snapshot(page)).writes).toEqual([]);
  await permission.getByRole('button', { name: 'Deny', exact: true }).click();
  await expect(permission).toHaveCount(0);
  expect((await harness.snapshot(page)).writes).toEqual([]);
});

type Harness = Awaited<ReturnType<typeof installLibraryWorkHarness>>;

const requestsSent = async (_page: Page, harness: Harness) => harness.agents.asked;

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

async function pickCodex(page: Page) {
  await page.getByTestId('talk-runtime').click();
  await page.getByRole('group', { name: 'Codex', exact: true }).getByRole('option').first().click();
}

test('a report handed to Codex is not begun, since only Claude Code can be held to reading, and the chat says so', async ({ page }) => {
  const harness = await investigateWithTwoAgents(page);
  await pickCodex(page);
  await expect(page.getByTestId('agent-talk-panel')).toContainText(enMessages.agentTalk.talk.notBegun['needs-claude-code']);
  expect(harness.agents.count('ended'), 'the agent that worked on it is gone').toBe(1);
  expect(await requestsSent(page, harness), 'Codex was asked').toHaveLength(1);
  expect(harness.agents.talks.map(({ opening }) => opening.program)).toEqual(['claude-code']);
  expect((await harness.snapshot(page)).writes).toEqual([]);
});

test('a report retains strict filing instead of becoming an ordinary answer', async ({ page }) => {
  const harness = await investigateWithTwoAgents(page);
  await harness.answer(page, 'This freeform response is not a four-section report. [[src:sources/architecture.docx#p1]]');
  // The desk saves what stands on it; the conversation offers no second save.
  await expect(page.getByTestId('library-file-answer')).toHaveCount(0);
  await page.getByTestId('question-desk-file-report').click();
  await expect(page.getByTestId('question-desk-report').getByRole('alert')).toHaveText(enMessages.library.questionDesk.report.fileRefused.shape);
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
  await expect(page.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready');
  await nothingOffered();
  await pickCodex(page);
  // Codex could take a request now, so one sent on its own would have gone out.
  await expect(page.getByTestId('library-agent-dock').getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready');
  await nothingOffered();
  expect(await requestsSent(page, harness), 'the next agent was sent the old question').toHaveLength(1);
  expect((await harness.snapshot(page)).writes).toEqual([]);
});
