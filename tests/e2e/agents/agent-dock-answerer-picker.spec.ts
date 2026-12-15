import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';

/*
 * The dock's picker of who answers, with a coding agent connected and an Anthropic key stored: the
 * coding agents and the direct connections under their headings, a switch by keyboard that asks
 * for consent before anything is sent, a switch back, and a choice that outlives a restart.
 * `AGENT_PANEL_CAPTURES=<folder>` keeps the pictures there.
 */

const ANSWERER_KEY = 'ontology-atlas:dock-answerer';

async function capture(page: Page, name: string, locale: string) {
  const folder = process.env.AGENT_PANEL_CAPTURES;
  const file = `answerer-${name}-${locale}.png`;
  const target = folder ? path.join(folder, file) : test.info().outputPath(file);
  mkdirSync(path.dirname(target), { recursive: true });
  await page.screenshot({ path: target, animations: 'disabled', caret: 'hide' });
}

/** Both answers the app waits for at start: which tools are ready and which keys are stored. */
async function waitForDetection(page: Page, harness: LibraryWorkHarness) {
  await expect.poll(async () => {
    const calls = (await harness.snapshot(page)).calls;
    return calls.filter((call) => call.method === 'acp_detect_runtimes').length >= 2
      && calls.filter((call) => call.method === 'secret_status').length >= 3;
  }).toBe(true);
}

/** Opens the dock by its door; a stored key may already have opened it on its own. */
async function openDock(page: Page) {
  const toggle = page.getByTestId('topology-vault-agent-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'true') {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  }
  await toggle.click();
}

async function openMap(page: Page, locale: 'en' | 'ko') {
  await page.setViewportSize({ width: 1512, height: 949 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { storedKeys: ['anthropic'] });
  await openFolderFromFirstRun(page, locale);
  await page.goto(`/${locale}/?guides=off&e2e=1`);
  await waitForDetection(page, harness);
  return harness;
}

const sentToProvider = async (page: Page, harness: LibraryWorkHarness) =>
  (await harness.snapshot(page)).calls.filter((call) => call.method.startsWith('llm_') || call.method.startsWith('agent_turn')).length;

test.describe('the dock picker of who answers', () => {
  test.use({ colorScheme: 'dark' });

  for (const locale of ['en', 'ko'] as const) {
    test(`${locale}: switches by keyboard to the key with consent first, and back to the coding agent`, async ({ page }) => {
      const harness = await openMap(page, locale);
      await openDock(page);
      await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');

      const agentPicker = page.getByTestId('acp-chat-runtime');
      await agentPicker.focus();
      await page.keyboard.press('ArrowDown');
      const agentList = page.getByTestId('acp-chat-runtime-listbox');
      await expect(agentList.getByRole('group')).toHaveCount(2);
      await expect(agentList.getByRole('option')).toHaveCount(2);
      await capture(page, 'picker-open', locale);

      // The second key goes in at once, while the docks are still swapping.
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowDown');
      const keyPicker = page.getByTestId('vault-agent-answerer');
      await expect(keyPicker).toBeFocused();
      await expect(page.getByTestId('vault-agent-answerer-listbox')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(keyPicker).toBeFocused();
      const keyDock = page.getByTestId('vault-agent-panel');
      await expect(keyDock).toHaveAttribute('data-agent-panel-state', 'open');
      await expect(keyDock.getByTestId('agent-connection-identity')).toHaveAttribute('data-connection-kind', 'key');
      await expect(page.getByTestId('agent-scope-sheet')).toBeVisible();
      await expect(page.getByTestId('vault-agent-input')).toHaveCount(0);
      expect(await sentToProvider(page, harness)).toBe(0);
      await capture(page, 'consent', locale);

      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Home');
      await page.keyboard.press('Enter');
      await expect(agentPicker).toBeFocused();
      await expect(keyDock).toHaveAttribute('data-agent-panel-state', 'closed');
      await expect(page.locator('[data-agent-dock-frame] [data-testid="agent-connection-identity"]')).toHaveAttribute('data-connection-kind', 'program');
      await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
      expect(await sentToProvider(page, harness)).toBe(0);
      await capture(page, 'switched-back', locale);
    });
  }

  test('the choice outlives a restart and asks for consent again', async ({ page }) => {
    const harness = await openMap(page, 'en');
    await openDock(page);
    await page.getByTestId('acp-chat-runtime').click();
    await page.getByTestId('acp-chat-runtime-listbox').getByRole('option', { name: /Anthropic/ }).click();
    await expect(page.getByTestId('agent-scope-sheet')).toBeVisible();
    await page.getByTestId('agent-scope-accept').click();
    await expect(page.getByTestId('vault-agent-input')).toBeVisible();
    expect(await page.evaluate((key) => window.localStorage.getItem(key), ANSWERER_KEY)).toBe('anthropic');

    await page.reload();
    await waitForDetection(page, harness);
    await openDock(page);
    const keyDock = page.getByTestId('vault-agent-panel');
    await expect(keyDock.getByTestId('agent-connection-identity')).toHaveAttribute('data-connection-kind', 'key');
    await expect(page.getByTestId('agent-scope-sheet')).toBeVisible();
  });

  test('a stored choice no longer set up falls back to the coding agent without an error', async ({ page }) => {
    await page.addInitScript((key) => window.localStorage.setItem(key, 'gemini'), ANSWERER_KEY);
    await openMap(page, 'en');
    await openDock(page);
    await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
    await expect(page.getByTestId('vault-agent-panel')).toHaveAttribute('data-agent-panel-state', 'closed');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('while the coding agent answers, the key waits for the turn to end', async ({ page }) => {
    const harness = await openMap(page, 'en');
    await openDock(page);
    await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
    await page.getByTestId('acp-chat-panel').getByRole('textbox').fill('What does this folder hold?');
    await page.getByTestId('acp-chat-send').click();
    await harness.read(page);
    await expect(page.getByTestId('acp-chat-stop')).toBeVisible();

    await page.getByTestId('acp-chat-runtime').focus();
    await page.keyboard.press('ArrowDown');
    const key = page.getByTestId('acp-chat-runtime-listbox').getByRole('option', { name: /Anthropic/ });
    await expect(key).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('vault-agent-panel')).toHaveAttribute('data-agent-panel-state', 'closed');
    await expect(page.getByTestId('acp-chat-stop')).toBeVisible();
  });
});
