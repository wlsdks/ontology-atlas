import { expect, test } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';

const big = { id: 'gpt-6-astra', name: 'GPT-6-Astra', efforts: ['low', 'high'] };
const small = { id: 'gpt-6-luna', name: 'GPT-6-Luna', efforts: ['low'] };

for (const where of ['card', 'sheet'] as const) test(`an account that lacks the model says so, and the same words go out with one picked in the ${where}`, async ({ page }) => {
  await seedFirstRunSeen(page);
  const { agents } = await installLibraryWorkHarness(page, { runtimeIds: ['claude-acp', 'codex-acp'], models: { models: [big, small], answers: big, standsIn: null } });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('moru').click();
  const onShow = (id: string) => page.getByTestId(id).filter({ visible: true });
  const panel = onShow('agent-talk-panel');
  await onShow('talk-runtime').click();
  await page.getByRole('option', { name: 'GPT-6-Astra' }).click();
  await panel.getByRole('textbox').fill('Which orders are late?');
  await onShow('talk-send').click();
  await expect(panel).toHaveAttribute('data-talk-status', 'thinking');
  agents.now.fails('no-such-model');

  const card = onShow('talk-error');
  await expect(card).toContainText('This account does not have this model');
  if (process.env.LOOK_OUT) await page.locator('[data-agent-dock-surface]').filter({ visible: true }).first().screenshot({ path: `${process.env.LOOK_OUT}/lacks.png` });
  await expect(card.getByRole('button', { name: 'GPT-6-Astra' }), 'the refused one is not offered again').toHaveCount(0);
  if (where === 'card') {
    await card.getByRole('button', { name: 'GPT-6-Luna' }).click();
    await expect(panel.getByRole('textbox')).toBeFocused();
  } else {
    await onShow('talk-runtime').click();
    await page.getByRole('option', { name: 'GPT-6-Luna' }).click();
    await page.keyboard.press('Escape');
    await panel.getByRole('textbox').click();
  }
  await expect(card).toBeHidden();
  await expect(panel.getByRole('textbox')).toHaveValue('Which orders are late?');
  await expect(onShow('talk-runtime')).toContainText('GPT-6-Luna');
  await page.keyboard.press('Enter');
  await expect(panel).toHaveAttribute('data-talk-status', 'thinking');
  const models = agents.calls.flatMap((call) => (call.method === 'opened' ? [call.params.model] : []));
  expect(models.at(-1)).toBe('gpt-6-luna');
});
