import { expect, test } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const lines = (text: string) => [{ kind: 'person' as const, text, added: null, written: 'here' as const }, { kind: 'words' as const, text: `About: ${text}`, shown: null, told: null, heard: { kind: 'whole' as const } }];

test('the chats of every agent stand in one list, and each opens with its own agent', async ({ page }) => {
  await seedFirstRunSeen(page);
  const { agents } = await installLibraryWorkHarness(page, {
    runtimeIds: ['claude-acp', 'codex-acp'],
    past: [
      { id: '00000000-0000-4000-8000-000000000001', title: 'Which orders are late?', lines: lines('Which orders are late?'), lastAt: ago(1), program: 'claude-code' },
      { id: '00000000-0000-4000-8000-000000000002', title: 'Sort the merge conflicts', lines: lines('Sort the merge conflicts'), lastAt: ago(2), program: 'codex' },
      { id: '00000000-0000-4000-8000-000000000003', title: 'What does a launch need?', lines: lines('What does a launch need?'), lastAt: ago(30), program: 'codex' },
    ],
  });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('moru').click();
  const onShow = (id: string) => page.getByTestId(id).filter({ visible: true });
  const panel = onShow('agent-talk-panel');
  await expect(panel).toContainText('About: Which orders are late?');

  await onShow('talk-new').click();
  const list = onShow('talk-rest-past');
  await expect(list.getByRole('button')).toHaveText([/Claude Code.*Which orders are late\?/, /Codex.*Sort the merge conflicts/, /Codex.*What does a launch need\?/]);
  if (process.env.LOOK_OUT) await page.locator('[data-agent-dock-surface]').filter({ visible: true }).first().screenshot({ path: `${process.env.LOOK_OUT}/past.png` });
  await list.getByRole('button', { name: /What does a launch need/ }).click();
  await expect(onShow('talk-runtime')).toContainText('Codex');
  await expect(panel, 'the one pressed, not the latest of that agent').toContainText('About: What does a launch need?');
  await expect(panel).not.toContainText('About: Sort the merge conflicts');
  expect(agents.calls.filter((call) => call.method === 'opened'), 'reading starts nothing').toEqual([]);

  await onShow('talk-history').click();
  if (process.env.LOOK_OUT) await page.locator('[data-agent-dock-surface]').filter({ visible: true }).first().screenshot({ path: `${process.env.LOOK_OUT}/past-list.png` });
  await onShow('talk-history-item').filter({ hasText: 'Sort the merge conflicts' }).click();
  await expect(panel).toContainText('About: Sort the merge conflicts');
  await onShow('talk-history').click();
  await onShow('talk-history-item').filter({ hasText: 'Which orders are late?' }).click();
  await expect(onShow('talk-runtime')).toContainText('Claude Code');
  await expect(panel).toContainText('About: Which orders are late?');
});
