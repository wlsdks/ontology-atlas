import { expect, test, type Page } from '@playwright/test';

import { chooseDesktopFolder, installDesktopRailRuntime, storefrontFiles } from '../desktop-rail-arrival-harness';
import { seedFirstRunSeen } from '../first-run-seed';
import { READY_AGENT } from '../map/open-map-on-app';
import { MAP_CHAT_DOOR } from '../map-chat-door';

const SHOP = '/Users/probe/shop';
const PAPER = '/Users/probe/paper';
const HALF_A_SENTENCE = 'Which parts of checkout still';

const composer = (page: Page) => page.locator('[data-testid="agent-talk-panel"]:not([data-kept-agent-parking] *)').getByRole('textbox');

async function switchTo(page: Page, folder: string) {
  const tile = page.getByTestId('vault-switch-chip');
  const before = (await tile.getAttribute('aria-label')) ?? '';
  await chooseDesktopFolder(page, folder);
  await tile.click();
  await page.getByTestId('vault-switch-pick-other').click();
  await expect(tile).not.toHaveAttribute('aria-label', before, { timeout: 30_000 });
  await expect(tile).not.toHaveAttribute('data-busy', 'true');
}

async function openChat(page: Page) {
  if (!(await composer(page).isVisible())) await page.getByTestId(MAP_CHAT_DOOR).click();
  await expect(composer(page)).toBeVisible();
}

test('half a sentence waits in the chat of its folder, and of no other, until the person comes back', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 949 });
  await seedFirstRunSeen(page);
  await installDesktopRailRuntime(page, {}, READY_AGENT, {
    replaceFixture: true, vaultPick: SHOP, folders: { [SHOP]: storefrontFiles(), [PAPER]: storefrontFiles() },
  });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await openChat(page);
  await composer(page).fill(HALF_A_SENTENCE);

  await switchTo(page, PAPER);
  await openChat(page);
  await expect(composer(page)).toHaveValue('');

  await switchTo(page, SHOP);
  await openChat(page);
  await expect(composer(page)).toHaveValue(HALF_A_SENTENCE);
});
