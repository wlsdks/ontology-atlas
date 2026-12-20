import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime, mountDesktopVault } from './desktop-rail-arrival-harness';
import { installLibraryWorkHarness } from './library-work-harness';
import { openFolderFromFirstRun } from './open-folder';

/**
 * For you behind the desktop bridge. The documents' rows are what Rust's `for_you_rows` answers
 * (`src-tauri/crates/vault-document/src/for_you.rs` proves which lines it admits); here a stub
 * answers them, and every command the page sends is recorded so the visit is shown to write nothing.
 */
const VAULT_ROWS = {
  kept: [{ slug: 'capabilities/payment', note: null, questions: [{ line: 12, statement: 'Who owns refunds?' }, { line: 14, statement: 'Which currency first?' }], name: 'Payment', domain: 'Checkout' }],
  questions: [{ slug: 'capabilities/catalog', line: 8, statement: 'Is the catalog cached per region?', name: 'Catalog', domain: null }],
};

type CommandLog = { __forYouCommands: string[] };

async function answerVaultRows(page: Page) {
  await page.addInitScript((rows) => {
    const internals = (window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const log: string[] = [];
    (window as unknown as CommandLog).__forYouCommands = log;
    internals.invoke = (command, args = {}) => {
      log.push(command);
      if (command === 'for_you_rows') return Promise.resolve(rows);
      if (command === 'for_you_row_count') return Promise.resolve(rows.kept.length + rows.questions.length);
      return inner(command, args);
    };
  }, VAULT_ROWS);
}

test('admits a question and a kept concept, its questions in its detail, and writes nothing', async ({ page }) => {
  await installDesktopRailRuntime(page);
  await answerVaultRows(page);
  await mountDesktopVault(page);
  await expect(page.getByTestId('app-nav-rail-badge-workStatus')).toHaveText('2');

  await page.evaluate(() => (window as unknown as CommandLog).__forYouCommands.splice(0));
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'rows');

  const rows = page.getByTestId('for-you-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute('data-row-kind', 'kept');
  await expect(rows.nth(0)).toContainText('Payment is kept for your decision');
  await expect(rows.nth(1)).toContainText('Catalog');
  await expect(rows.nth(1)).toHaveText(/Is the catalog cached per region\?/);
  await expect(page.getByTestId('for-you-evidence')).toContainText('Who owns refunds?');
  await expect(page.getByTestId('for-you-evidence')).toContainText('Which currency first?');

  const sent = await page.evaluate(() => (window as unknown as CommandLog).__forYouCommands);
  expect(sent.filter((command) => /write|save|patch|delete|remove|rename|apply|keep_|undo/.test(command))).toEqual([]);
});

test('an old For you address and G Y open Agents with Needs input in view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 720 });
  await installDesktopRailRuntime(page);
  await answerVaultRows(page);
  await mountDesktopVault(page);

  await page.goto('/en/for-you/?guides=off');
  await expect(page).toHaveURL(/\/en\/work-status\/.*#needs-input$/);
  await expect(page.getByTestId('for-you')).toBeInViewport();
  await expect(page.getByTestId('app-nav-rail-item-workStatus')).toHaveAttribute('aria-current', 'page');

  await page.goto('/en/topology/?guides=off');
  await expect(page.getByTestId('app-nav-rail-item-map')).toBeVisible({ timeout: 15_000 });
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('g');
  await page.keyboard.press('y');
  await expect(page).toHaveURL(/\/en\/work-status\/.*#needs-input$/);
  await expect(page.getByTestId('for-you')).toBeInViewport();
});

test("an Atlas agent's ask stands first, opens its conversation, and leaves once rejected there", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  const harness = await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await page.getByTestId('topology-vault-agent-toggle').click();
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Write the architecture page.');
  await page.getByTestId('acp-chat-send').click();
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId('acp-permission-card')).toBeVisible();

  await page.getByTestId('app-nav-rail-item-workStatus').click();
  const first = page.getByTestId('for-you-row').first();
  await expect(first).toHaveAttribute('data-row-kind', 'ask');
  await expect(first).toContainText('wants to change');
  await expect(first).toContainText('waiting');
  await expect(page.getByTestId('for-you-evidence')).toContainText('Write the architecture page.');

  await page.getByTestId('for-you-action').click();
  await expect(page).toHaveURL(/\/topology\//);
  const card = page.getByTestId('acp-permission-card');
  await expect(card).toBeInViewport();
  await card.getByTestId('acp-permission-reject').click();
  await expect(card).toHaveCount(0);

  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page.getByTestId('for-you')).toBeVisible();
  await expect(page.locator('[data-testid="for-you-row"][data-row-kind="ask"]')).toHaveCount(0);
});
