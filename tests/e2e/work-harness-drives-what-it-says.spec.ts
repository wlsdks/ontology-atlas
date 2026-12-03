import { expect, test, type Page } from '@playwright/test';

import { openLibraryWorkScenario } from './library-work-harness';

/**
 * The harness must put the right tool name on the wire: `toPermissionRequest` derives the tool from
 * the correlated MCP payload, not the title. These assertions cover what the card receives, not how
 * it draws.
 */
const DISTINCT = '## Definition\n\nA sentence only this test would ever write.\n';

const review = (page: Page) => page.evaluate(() => ({
  scope: document.querySelector('[data-testid="task-review-scope"]')?.textContent?.trim() ?? null,
  headline: document.querySelector('[data-testid="acp-permission-card"] p')?.textContent?.trim() ?? null,
  units: [...document.querySelectorAll('[data-testid^="task-review-meaning-unit-"]')]
    .map((node) => (node.textContent ?? '').trim()),
}));

test('an ontology patch reaches the card as a concept update, not a folder write', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  const harness = await openLibraryWorkScenario(page, { permissionKind: 'ontology-patch' });
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId('acp-permission-card')).toBeVisible({ timeout: 15_000 });

  const shown = await review(page);
  expect(shown.scope).toContain('capabilities/task-review');
  expect(shown.scope, 'the card read the patch as a generic folder write').not.toMatch(/folder/i);
  expect(shown.headline).toBe('Changes the body of task-review');
});

test('a body the caller supplies is the body the card reviews', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  const harness = await openLibraryWorkScenario(page, {
    permissionKind: 'ontology-patch',
    permissionText: DISTINCT,
  });
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId('acp-permission-card')).toBeVisible({ timeout: 15_000 });

  const shown = await review(page);
  expect(
    shown.units.join('\n'),
    'the caller gave the harness a body and the card reviewed a different one',
  ).toContain('A sentence only this test would ever write.');
});

test('the wiki kind still drives the wiki tool', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  const harness = await openLibraryWorkScenario(page, {});
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId('acp-permission-card')).toBeVisible({ timeout: 15_000 });
  // The wire carries the wiki tool...
  const { events } = await harness.snapshot(page);
  expect(JSON.stringify(events)).toContain('mcp__atlas-vault__write_wiki_file');
  // The row names what it does to the wiki page; a call on our server that the label table does not
  // know reads as its ACP kind rather than its function name.
  const rows = await page.evaluate(() => [...document.querySelectorAll('[data-acp-entry="tool"]')]
    .map((row) => (row.textContent ?? '').trim()));
  expect(rows.join(' | ')).toContain('Edit · wiki/architecture.md');
});

/**
 * **Three surfaces this suite could not reach at all.**
 *
 * The past-conversation list, the slash-command menu and the agent's thinking are ordinary things
 * an adapter sends, and nothing here could produce any of them — so nothing had ever rendered
 * them. A harness that cannot reach a surface is why a surface goes unlooked-at.
 */
test('past conversations reach the history list', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await openLibraryWorkScenario(page, {
    pastSessions: [
      { sessionId: 's-1', title: 'Tidy the stale pages', updatedAt: '2026-09-18T04:00:00.000Z' },
      { sessionId: 's-2', updatedAt: '2026-09-15T08:00:00.000Z' },
    ],
  });
  await page.getByTestId('acp-chat-history').click();
  const rows = page.getByTestId('acp-chat-history-item');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Tidy the stale pages');
  // A row the client would discard for an unknown folder must not be how this passes.
  const heights = await rows.evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().height)));
  expect(new Set(heights).size, 'rows in one list do not share a height').toBe(1);
});

test('the command list reaches the slash menu', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await openLibraryWorkScenario(page, {
    slashCommands: [{ name: 'compact', description: 'Shorten the conversation' }, { name: 'review' }],
  });
  await page.getByTestId('acp-chat-panel').getByRole('textbox').fill('/');
  await expect(page.getByTestId('acp-chat-slash-menu')).toBeVisible();
  await expect(page.getByTestId('acp-chat-slash-menu')).toContainText('/compact');
  await expect(page.getByTestId('acp-chat-slash-menu')).toContainText('/review');
});

test('thinking reaches the work trace', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  const harness = await openLibraryWorkScenario(page, {});
  await harness.think(page, 'A thought the transcript gathers once the turn ends.');
  // In the flow it is at most one live line; the words themselves open in the turn's dialog.
  await expect(page.locator('[data-acp-entry="thought"]')).toBeHidden();
  await harness.answer(page, 'Done.');
  await page.getByTestId('acp-chat-turn-thoughts').click();
  await expect(page.getByTestId('acp-chat-thoughts-dialog').locator('[data-acp-entry="thought"]').first()).toContainText('gathers once the turn ends');
});
