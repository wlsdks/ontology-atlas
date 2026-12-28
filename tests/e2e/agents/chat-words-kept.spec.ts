import { expect, test, type Page } from '@playwright/test';

import { installAgentTalks, type AgentTalksOptions } from '../agent-talks';
import { chooseDesktopFolder, DESKTOP_VAULT_ROOT, installDesktopRailRuntime, storefrontSampleFiles } from '../desktop-rail-arrival-harness';
import { fakeOperations } from '../fake-operations';
import { openMapOnApp, READY_AGENT } from '../map/open-map-on-app';
import { MAP_CHAT_DOOR } from '../map-chat-door';

/** What a person typed in the map's chat against the request that Ask writes there. */

const PAPER = '/Users/probe/paper';
const HALF_A_SENTENCE = 'Which parts of checkout still';
const ADDED = 'And say which test proves it.';
const REQUEST = 'Check whether "Shopping Cart" is missing any links';

const chat = (page: Page) => page.locator('[data-testid="agent-talk-panel"]:not([data-kept-agent-parking] *)');
const composer = (page: Page) => chat(page).getByRole('textbox');
const waiting = (page: Page) => chat(page).getByTestId('chat-words-aside');

async function openMap(page: Page, does: AgentTalksOptions = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installDesktopRailRuntime(page, {}, READY_AGENT, {
    replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT,
    folders: { [DESKTOP_VAULT_ROOT]: storefrontSampleFiles(), [PAPER]: storefrontSampleFiles() },
  });
  const agents = await installAgentTalks(page, does);
  await openMapOnApp(page, '/en/topology/?e2e=1&guides=off');
  return agents;
}

/** Chooses the concept as a person does and presses Ask the agent on its panel. */
async function askAboutCart(page: Page) {
  await page.getByTestId('topology-concept-search').click();
  await page.getByRole('combobox').fill('Shopping Cart');
  await page.locator('[cmdk-item]', { hasText: 'Shopping Cart' }).first().click();
  await page.getByTestId('map-detail-panel-action-ask-agent').click();
}

async function closeChat(page: Page) {
  await page.getByTestId('analysis-workbench-close').click();
  await expect(composer(page)).toBeHidden();
}

async function openChat(page: Page) {
  // The concept left open here comes back a moment after its folder and covers the chat button.
  await expect(async () => {
    if (await composer(page).isVisible()) return;
    await page.keyboard.press('Escape');
    await page.getByTestId(MAP_CHAT_DOOR).click({ timeout: 1000 });
  }).toPass();
  await expect(composer(page)).toBeVisible();
}

async function switchTo(page: Page, folder: string) {
  const tile = page.getByTestId('vault-switch-chip');
  const before = (await tile.getAttribute('aria-label')) ?? '';
  await chooseDesktopFolder(page, folder);
  await tile.click();
  await page.getByTestId('vault-switch-pick-other').click();
  await expect(tile).not.toHaveAttribute('aria-label', before, { timeout: 30_000 });
  await expect(tile).not.toHaveAttribute('data-busy', 'true');
}

test('half a sentence waits beside the request Ask writes, and comes back once that is gone', async ({ page }) => {
  await openMap(page);
  await openChat(page);
  await composer(page).fill(HALF_A_SENTENCE);
  await closeChat(page);

  await askAboutCart(page);
  await expect(composer(page)).toHaveValue(REQUEST);
  await expect(waiting(page)).toContainText(HALF_A_SENTENCE);

  await composer(page).fill('');
  await expect(composer(page)).toHaveValue(HALF_A_SENTENCE);
  await expect(waiting(page)).toHaveCount(0);
});

test('a second Enter while the agent starts leaves the request held and the half sentence in the box', async ({ page }) => {
  let lookedThrough = () => {};
  let started = () => {};
  const starts = new Promise<void>((resolve) => { started = resolve; });
  const agents = await openMap(page, { starts: () => starts });
  await openChat(page);
  await composer(page).fill(HALF_A_SENTENCE);
  await closeChat(page);
  // The agent starts as soon as the request is seated, so its start is held before that.
  const looks = new Promise<void>((resolve) => { lookedThrough = resolve; });
  await fakeOperations(page, { panel_talks: () => looks.then(() => ({ talks: [], unreadable: 0 })) });
  await askAboutCart(page);
  await expect(composer(page)).toHaveValue(REQUEST);
  const leavesTheHalfSentence = async () => {
    await expect(composer(page)).toHaveValue(HALF_A_SENTENCE);
    await expect(chat(page).getByTestId('talk-send')).toBeDisabled();
  };

  await composer(page).press('Enter');
  await composer(page).press('Enter');
  await expect(chat(page).getByTestId('talk-starting-held')).toContainText(REQUEST);
  await leavesTheHalfSentence();

  lookedThrough();
  await expect(chat(page).getByTestId('talk-whole-words'), 'the terminal is open').toBeVisible();
  await composer(page).press('Enter');
  await expect(chat(page).locator('[data-talk-entry="user"]')).toHaveText([new RegExp(REQUEST)]);
  await leavesTheHalfSentence();

  started();
  await expect(chat(page).getByTestId('talk-send'), 'the agent has begun').toBeEnabled();
  await expect(composer(page)).toHaveValue(HALF_A_SENTENCE);
  expect(agents.asked).toEqual([expect.stringContaining(REQUEST)]);
});

test('words added to a request outlive the screen and the folder, and the request does not', async ({ page }) => {
  await openMap(page);
  await askAboutCart(page);
  await expect(composer(page)).toHaveValue(REQUEST);
  await composer(page).press('End');
  await composer(page).pressSequentially(` ${ADDED}`);

  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Wiki', exact: true }).click();
  await expect(page).toHaveURL(/\/library\//);
  // The address changes before the screen, and a press on Map until then never leaves it.
  await expect(page.getByTestId('topology-concept-search')).toHaveCount(0);
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  // The chat was left open, so it opens again by itself.
  await expect(composer(page)).toHaveValue(ADDED);

  await switchTo(page, PAPER);
  await openChat(page);
  await expect(composer(page)).toHaveValue('');
  await switchTo(page, DESKTOP_VAULT_ROOT);
  await openChat(page);
  await expect(composer(page)).toHaveValue(ADDED);

  await closeChat(page);
  await askAboutCart(page);
  await expect(waiting(page)).toContainText(ADDED);
  await switchTo(page, PAPER);
  await openChat(page);
  await expect(composer(page), 'a request about one folder is not written in the chat of another').toHaveValue('');
});
