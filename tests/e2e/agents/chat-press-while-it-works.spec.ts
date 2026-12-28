import { expect, test } from '@playwright/test';

import { agentTurnFolder, openAgentTurnMap } from './agent-turn-on-map';

test('a press for the chat gives the message box the keyboard while the agent works', async ({ page }) => {
  const map = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1728, height: 1085 });
  await map.send('Which orders are late?');
  await page.getByTestId('app-nav-rail-item-agents').click();
  await page.getByTestId('agents-tab-agents').click();
  const chat = page.getByTestId('app-settings-runtime-chat-claude-acp');
  await expect(chat).toBeVisible();
  const panel = page.getByTestId('agent-talk-panel');
  for (const round of [1, 2]) {
    await page.getByTestId('analysis-workbench-close').click();
    await expect(panel).toBeHidden();
    await chat.click();
    await expect(panel).toHaveAttribute('data-talk-status', 'thinking');
    await expect(panel.getByRole('textbox'), `round ${round}`).toBeFocused();
  }
});
