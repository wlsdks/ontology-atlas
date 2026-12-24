import { expect, test } from '@playwright/test';

import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';

const LOG = '.ontology-atlas/llm-audit.jsonl';
const line = (fields: Record<string, unknown>) =>
  JSON.stringify({ v: 1, at: '2026-12-24T07:00:00.000Z', provider: 'anthropic', host: 'api.anthropic.com', purpose: 'agent', scope: { vaultChars: 1020 }, outcome: 'ok', ...fields });

/** Rust reads the file here too (`site-data serve`), so this holds the words to the lines of a real log. */
test('the transfer log says how many of its lines are not in the list', async ({ page }) => {
  const log = [line({}), line({ v: 2 }), line({ v: 2 }), 'cut off', line({ purpose: 'embed-query', scope: { promptChars: 17 } }), ''].join('\n');
  await installDesktopRailRuntime(page, { [LOG]: log }, undefined, { models: {} });
  await mountDesktopVault(page);
  await page.goto('/en/agents/?tab=models&guides=off');
  const list = page.getByTestId('ai-audit-tail');
  await expect(list.getByTestId('ai-audit-count')).toHaveText('2 transfers recorded in this folder');
  await expect(list.getByTestId('ai-audit-newer')).toHaveText('Not listed here: 2 lines a newer Atlas wrote, which this Atlas cannot read.');
  await expect(list.getByTestId('ai-audit-damaged')).toContainText('Not listed here: 1 line that is damaged or cut short.');
  await expect(list.getByTestId('ai-audit-row')).toHaveText([
    /api\.anthropic\.com · Search by meaning · 17 characters of your question\s*Succeeded/,
    /api\.anthropic\.com · Question · 1,020 folder characters\s*Succeeded/,
  ]);
});

test('a transfer log with no line it can read says so and gives no count', async ({ page }) => {
  await installDesktopRailRuntime(page, { [LOG]: line({}).slice(0, -1) }, undefined, { models: {} });
  await mountDesktopVault(page);
  await page.goto('/en/agents/?tab=models&guides=off');
  const list = page.getByTestId('ai-audit-tail');
  await expect(list.getByTestId('ai-audit-damaged')).toContainText('Not listed here: 1 line that is damaged or cut short.');
  await expect(list.getByTestId('ai-audit-count')).toHaveCount(0);
  await expect(list.getByTestId('ai-audit-open')).toBeVisible();
});
