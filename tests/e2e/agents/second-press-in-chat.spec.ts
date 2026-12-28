import { expect, test, type Page } from '@playwright/test';

import { waitForAnimationsDone } from '../settle';
import { agentTurnFolder, openAgentTurnMap } from './agent-turn-on-map';

/** One press of a double click; the browser counts it, as the system does, wherever the page moved meanwhile. */
async function press(page: Page, at: { x: number; y: number }, clickCount: number) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down({ clickCount });
  await page.mouse.up({ clickCount });
}

test('the second press on the changed files’ fold sends no suggestion', async ({ page }) => {
  const turn = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1440, height: 900, reducedMotion: true });
  const sent = async () => (await turn.harness.snapshot(page)).calls.filter((call) => call.method === 'asked').length;
  await turn.send('Fix the order steps.');
  const files = agentTurnFolder();
  await turn.write(Object.fromEntries([1, 2, 3].map((step) => [`capabilities/orders-${step}.md`, `${files[`capabilities/orders-${step}.md`]}\nIt holds stock.\n`])));
  // Longer than the panel, so the end of the conversation keeps to the composer as the box above it folds.
  await turn.harness.answer(page, Array.from({ length: 14 }, (_, step) => `Step ${step + 1} now holds its stock.`).join('\n\n'));
  const fold = page.getByTestId('agent-undo-fold');
  await expect(fold).toBeVisible();
  await expect(page.getByTestId('talk-post-turn-suggestion-rows')).toBeVisible();
  await waitForAnimationsDone(page.locator('body'));
  const box = (await fold.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const before = await sent();

  await press(page, at, 1);
  await expect(page.getByTestId('agent-undo-reopen')).toBeVisible();
  await waitForAnimationsDone(page.locator('body'));
  await press(page, at, 2);

  await expect(page.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready');
  expect(await sent(), 'nothing was sent').toBe(before);
  const row = (await page.getByTestId('talk-post-turn-suggestion-rows').getByRole('button').first().boundingBox())!;
  const on = { x: row.x + row.width / 2, y: row.y + row.height / 2 };
  await press(page, on, 2);
  expect(await sent(), 'a second press on a suggestion sends nothing either').toBe(before);
  await press(page, on, 1);
  await expect.poll(() => sent(), { message: 'a press of its own sends it' }).toBe(before + 1);
});
