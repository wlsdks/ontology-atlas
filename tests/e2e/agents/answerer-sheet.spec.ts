import { expect, test } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';

const luna = { id: 'gpt-6-luna', name: 'GPT-6-Luna', efforts: ['low', 'high'] };
const small = { id: 'gpt-6-mini', name: 'GPT-6-Mini', efforts: ['low'] };

test('while one agent works, a model of another is one press away, and each starts with what was chosen for it', async ({ page }) => {
  await seedFirstRunSeen(page);
  const { agents } = await installLibraryWorkHarness(page, { runtimeIds: ['claude-acp', 'codex-acp'], models: { models: [luna, small], answers: luna, standsIn: null } });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('moru').click();
  // The chat that was left goes on in the page, out of sight.
  const onShow = (id: string) => page.getByTestId(id).filter({ visible: true });
  const panel = onShow('agent-talk-panel');
  const who = onShow('talk-runtime');
  const send = async (text: string) => {
    await panel.getByRole('textbox').fill(text);
    await onShow('talk-send').click();
    await expect(panel).toHaveAttribute('data-talk-status', 'thinking');
  };
  const opened = () => agents.calls.flatMap((call) => (call.method === 'opened' ? [{ program: call.params.program, model: call.params.model, effort: call.params.effort }] : []));

  await who.click();
  await page.getByRole('option', { name: 'Opus' }).click();
  await page.getByRole('radio', { name: 'Max' }).click();
  await page.keyboard.press('Escape');
  await expect(who).toBeFocused();
  await send('Which orders are late?');

  await who.click();
  await expect(page.getByRole('option', { name: 'Sonnet' })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('option', { name: 'GPT-6-Mini' }).click();
  await expect(page.getByTestId('talk-runtime-sheet')).toBeHidden();
  await expect(who).toContainText('GPT-6-Mini');
  await expect(panel.getByRole('textbox'), 'the next words go to the one picked').toBeFocused();
  await expect(onShow('talk-folder-busy')).toContainText('Claude Code is still working');
  expect(agents.calls.filter((call) => call.method === 'ended'), 'the first answer goes on').toEqual([]);

  await page.keyboard.type('And the paid ones?');
  await page.keyboard.press('Enter');
  await expect(panel).toContainText('And the paid ones?');
  expect(opened()).toHaveLength(1);
  agents.now.ends();
  await expect(onShow('talk-folder-busy')).toBeHidden();
  await expect(panel).toHaveAttribute('data-talk-status', 'thinking');
  await expect.poll(opened).toEqual([{ program: 'claude-code', model: 'opus', effort: 'max' }, { program: 'codex', model: 'gpt-6-mini', effort: null }]);

  await who.click();
  await page.getByRole('option', { name: 'Opus' }).click();
  await expect(panel, 'its chat stands there while it waits for the other one').toContainText('Which orders are late?');
  await expect(onShow('talk-folder-busy')).toContainText('Codex is still working');
  await expect(panel).not.toContainText('And the paid ones?');
  if (process.env.LOOK_OUT) await page.locator('[data-agent-dock-surface]').filter({ visible: true }).first().screenshot({ path: `${process.env.LOOK_OUT}/back.png` });
  agents.now.ends();
  await expect(onShow('talk-folder-busy')).toBeHidden();
  await send('And the unpaid ones?');
  await expect(panel).toContainText('Which orders are late?');
  expect(opened().at(-1)).toMatchObject({ program: 'claude-code', model: 'opus' });
});
