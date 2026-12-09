import { expect, test, type Page } from '@playwright/test';
import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from '../desktop-rail-arrival-harness';

// Claude is listed first, so without a default every folder opens on it; the default picks Codex.
const RUNNERS = [
  { id: 'claude-acp', label: 'Claude Agent' },
  { id: 'codex-acp', label: 'Codex' },
].map((runner) => ({
  ...runner,
  verified: true,
  isolated: true,
  icon: null,
  brandInk: null,
  description: '',
  website: null,
  license: null,
  launchKind: 'npx',
  cliPath: '/fixture/cli',
  adapterPath: null,
  adapterPackage: null,
  state: 'ready',
}));

async function chooseConversationDefault(page: Page, label: string) {
  await page.locator('[data-testid="app-settings-trigger"]:visible').click();
  await page.getByTestId('app-settings-nav-agents').click();
  const select = page.getByTestId('app-settings-agent-default-conversation-select');
  await select.click();
  await page.getByTestId('app-settings-agent-default-conversation-select-listbox').getByRole('option', { name: new RegExp(label) }).click();
  await expect(select).toContainText(label);
  await expect(page.getByTestId('app-settings-agent-default-conversation')).toContainText(`New conversations start on ${label}`);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('app-settings-popover')).toBeHidden();
}

async function openConversation(page: Page) {
  await page.getByTestId('topology-vault-agent-toggle').click();
  const panel = page.getByTestId('acp-chat-panel');
  await expect(panel).toBeVisible();
  return panel;
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installDesktopRailRuntime(page, {}, { fast: RUNNERS, probed: RUNNERS });
});

test('a default agent picked in Settings opens the next conversation in a folder with no choice', async ({ page }) => {
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
  await chooseConversationDefault(page, 'Codex');
  await expect(await openConversation(page)).toHaveAttribute('aria-label', /Codex/);
  // The fixture stops at session creation; no turn or provider request runs.
  expect(await page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.some((call) => call.command === 'acp_send'))).toBe(false);
});

test("a folder's own last choice outranks the default agent", async ({ page }) => {
  await page.addInitScript((folder) => {
    window.localStorage.setItem('ontology-atlas:agent-choices', JSON.stringify({ v: 1, tools: [[folder, 'claude-acp']], models: [] }));
  }, DESKTOP_VAULT_ROOT);
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
  await chooseConversationDefault(page, 'Codex');
  await expect(await openConversation(page)).toHaveAttribute('aria-label', /Claude Agent/);
});
