import { expect, test, type Page } from '@playwright/test';

import { agentsOf } from '../agent-talks';
import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';
import { waitForAnimationsDone } from '../settle';
import { MAP_CHAT_DOOR } from '../map-chat-door';

const sessionStarts = async (page: Page) => agentsOf(page).count('opened');

const agentsEnded = async (page: Page) => agentsOf(page).count('ended');

/** The panel on screen: a conversation of another screen may still be parked. */
const chatOnScreen = (page: Page) => page.locator('[data-testid="agent-talk-panel"]:not([data-kept-agent-parking] *)');

async function openMapChat(page: Page) {
  const door = page.getByTestId(MAP_CHAT_DOOR);
  await expect(door, 'waiting for the map agent door').toBeVisible();
  await door.click();
  await expect(chatOnScreen(page)).toBeVisible();
}

test('an answer still being written survives a visit to another screen', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  const chat = page.getByTestId('agent-talk-panel');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('talk-send').click();
  await expect(chat).toHaveAttribute('data-talk-status', 'thinking');
  expect(await sessionStarts(page)).toBe(1);

  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  await expect(page.locator('[data-kept-agent-parking] [data-testid="agent-talk-panel"]')).toHaveCount(1);
  const filler = Array.from({ length: 80 }, (_, index) => `Checked page ${index + 1}.`).join('\n\n');
  await harness.answer(page, `${filler}\n\nTwo pages went stale while you were away.`);

  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
  await expect(chat).toContainText('Which pages went stale?');
  await expect(chat.getByText('Two pages went stale while you were away.')).toBeInViewport();
  expect(await sessionStarts(page)).toBe(1);
});

test('the conversation left open on the map is open there again, and one put away stays away with Moru as its door', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await openMapChat(page);
  const chat = chatOnScreen(page);
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('talk-send').click();
  await expect(chat).toHaveAttribute('data-talk-status', 'thinking');

  const visitLibrary = async () => {
    await page.getByTestId('app-nav-rail-item-library').click();
    await expect(page).toHaveURL(/\/library\//);
    await expect(page.locator('[data-kept-agent-parking] [data-testid="agent-talk-panel"]')).toHaveCount(1);
    await goToMap(page);
  };
  await visitLibrary();
  await expect(chat, 'no press opened it').toContainText('Which pages went stale?');
  await expect(chat.getByRole('textbox'), 'the person was not writing').not.toBeFocused();

  await page.getByTestId('analysis-workbench-close').click();
  await expect(chat).toBeHidden();
  await visitLibrary();
  await expect(page.getByTestId('moru-figure')).toHaveAttribute('data-moru-state', 'working');
  await expect(chat, 'the person had put it away').toBeHidden();
  await page.getByTestId('moru').click();
  await expect(chat).toContainText('Which pages went stale?');
});

/** An agent opens with the first message of its conversation, never with the chat alone. */
async function asksAndRests(page: Page, harness: LibraryWorkHarness, text = 'Which pages went stale?') {
  const chat = chatOnScreen(page);
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill(text);
  await chat.getByTestId('talk-send').click();
  await expect(chat).toHaveAttribute('data-talk-status', 'thinking');
  await harness.answer(page, 'Two pages went stale.');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
}

/** Folder card of a dock whose folder another conversation still holds. */
const heldCard = (page: Page) => page.getByTestId('talk-folder-busy');

async function goToMap(page: Page) {
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
  await expect(page.getByTestId('ontology-map-canvas')).toBeVisible();
}

async function openLibraryChat(page: Page) {
  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  // The address changes before the screen: Moru pressed over the map still on show opens the map's chat.
  await expect(page.getByTestId('library-page')).toBeVisible();
  await page.getByTestId('moru').click();
}

test('the chat of another screen waits for an answer still being written, and starts by itself after it', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { leftRunning: false });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  const chat = page.getByTestId('agent-talk-panel');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('talk-send').click();
  await expect(chat).toHaveAttribute('data-talk-status', 'thinking');

  await openLibraryChat(page);
  await expect(heldCard(page)).toContainText('The conversation on Map is working in this folder.');
  expect(await sessionStarts(page), 'the Library starts no agent over the one at work').toBe(1);
  await expect(page.locator('[data-kept-agent-parking] [data-testid="agent-talk-panel"]')).toHaveCount(1);

  await harness.answer(page, 'Two pages went stale.');
  await expect(heldCard(page), 'the Library is free once the answer has come').toHaveCount(0);
  await asksAndRests(page, harness);
  expect(await sessionStarts(page)).toBe(2);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
});

for (const [from, to] of [['map', 'library'], ['library', 'map']] as const) {
  test(`opening the chat of the ${to} ends no command the ${from}'s agent left running, until Stop is pressed there`, async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 982 });
    await seedFirstRunSeen(page);
    const harness = await installLibraryWorkHarness(page, { leftRunning: true });
    await openFolderFromFirstRun(page, 'en');
    await page.goto('/en/topology/?guides=off');
    const open = { map: async () => {
      await goToMap(page);
      await openMapChat(page);
    }, library: () => openLibraryChat(page) };

    await open[from]();
    await asksAndRests(page, harness);
    expect(await sessionStarts(page)).toBe(1);

    await open[to]();
    await expect(heldCard(page)).toContainText(`A command that the conversation on ${from === 'map' ? 'Map' : 'Wiki'} started is still running.`);
    expect(await sessionStarts(page), 'the command still has its agent').toBe(1);
    await expect(page.locator('[data-kept-agent-parking] [data-testid="agent-talk-panel"]')).toHaveCount(1);

    await page.getByTestId('talk-folder-busy-stop').click();
    await expect(heldCard(page)).toHaveCount(0);
    expect(await agentsEnded(page), 'the agent ended with its command').toBe(1);
    await asksAndRests(page, harness);
    expect(await sessionStarts(page), 'the chat on screen starts').toBe(2);
    // The person stopped it, so no message says that it ended.
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  });
}

const prompts = async (page: Page) => agentsOf(page).count('asked');

const COMMAND = 'pnpm test --watch=false';

/** The map's agent leaves a command it waits for and says that it will report. */
async function leaveACommand(page: Page, harness: LibraryWorkHarness, isRunning: { now: boolean }) {
  const chat = page.getByTestId('agent-talk-panel');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill('Run the tests and report.');
  await page.getByTestId('talk-send').click();
  await expect(chat).toHaveAttribute('data-talk-status', 'thinking');
  await harness.tool(page, { toolCallId: 'toolu_1', title: COMMAND, kind: 'execute', status: 'completed', rawInput: { command: COMMAND, description: 'Run the tests', run_in_background: true } });
  isRunning.now = true;
  await harness.answer(page, 'The tests run. I will report when they end.');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
}

test('the report an agent writes by itself once its command ends goes before what another chat has to send', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const isRunning = { now: false };
  const harness = await installLibraryWorkHarness(page, { runtimeId: 'claude-acp', leftRunning: () => isRunning.now && COMMAND });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await openMapChat(page);
  await leaveACommand(page, harness, isRunning);
  await expect(page.getByTestId('talk-command-left'), 'the chat itself says what runs').toContainText(COMMAND);

  await openLibraryChat(page);
  await expect(heldCard(page)).toContainText('A command that the conversation on Map started is still running.');
  await expect(heldCard(page)).toContainText(COMMAND);
  const library = page.locator('[data-testid="agent-talk-panel"]:not([data-kept-agent-parking] *)');
  await library.getByRole('textbox').fill('Which pages went stale?');
  await library.getByTestId('talk-send').click();
  await expect(library.getByTestId('talk-starting-held')).toHaveText('Which pages went stale?');
  await expect(library.getByTestId('talk-turn-tail-now')).toHaveText('Sent when the other conversation finishes');
  await expect(library.getByRole('textbox')).toHaveValue('');

  isRunning.now = false;
  harness.agents.now.begins();
  harness.agents.now.says('The tests ended.');
  await expect(heldCard(page)).toContainText('The conversation on Map is working in this folder.');
  expect([await sessionStarts(page), await prompts(page)], 'nothing begins beside the report').toEqual([1, 1]);
  await harness.answer(page, 'All of them pass.');

  await expect.poll(() => prompts(page), { message: 'the request goes by itself' }).toBe(2);
  expect(await sessionStarts(page)).toBe(2);
  await expect(heldCard(page)).toHaveCount(0);
  await expect(library).toContainText('Which pages went stale?');
});

test('Stop beside a command left running ends it and keeps the conversation', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const isRunning = { now: false };
  const harness = await installLibraryWorkHarness(page, { runtimeId: 'claude-acp', leftRunning: () => isRunning.now && COMMAND });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await openMapChat(page);
  await leaveACommand(page, harness, isRunning);
  await page.getByTestId('talk-command-left-stop').click();
  await expect.poll(() => agentsEnded(page), { message: 'the agent ends with its command' }).toBe(1);
  isRunning.now = false;
  const chat = page.getByTestId('agent-talk-panel');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await expect(page.getByTestId('talk-command-left')).toHaveCount(0);
  await expect(chat).toContainText('The tests run. I will report when they end.');
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await asksAndRests(page, harness);
  expect(harness.agents.now.opening.conversation, 'the next message goes on with the same conversation').toMatchObject({ kind: 'goes-on' });
});

test('a double click on Stop presses nothing that takes its place', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { leftRunning: false });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await openMapChat(page);
  const chat = page.getByTestId('agent-talk-panel');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('talk-send').click();
  await expect(chat).toHaveAttribute('data-talk-status', 'thinking');
  const stop = (await page.getByTestId('talk-stop').boundingBox())!;
  // Right of the middle, where the choice of who answers stands once Stop has gone.
  const at = { x: stop.x + stop.width * 0.7, y: stop.y + stop.height / 2 };
  const press = async (clickCount: number) => {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down({ clickCount });
    await page.mouse.up({ clickCount });
  };
  await press(1);
  await harness.answer(page, 'Two pages');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('data-testid'), at);
  expect(under, 'another button has come under the pointer').toBe('talk-runtime');
  await press(2);
  await waitForAnimationsDone(page.locator('body'));
  await expect(page.getByTestId('talk-runtime')).toHaveAttribute('aria-expanded', 'false');
  await expect(chat).toContainText('Which pages went stale?');
  expect(await sessionStarts(page), 'the same conversation').toBe(1);
});

test('a double click on New chat leaves its question open, and picking the open chat only closes the list', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { leftRunning: true });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  const chat = page.getByTestId('agent-talk-panel');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill('Start the dev server.');
  await page.getByTestId('talk-send').click();
  await harness.answer(page, 'It is running.');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');

  const button = (await page.getByTestId('talk-new').boundingBox())!;
  const press = async (clickCount: number) => {
    await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
    await page.mouse.down({ clickCount });
    await page.mouse.up({ clickCount });
  };
  await press(1);
  const question = page.getByRole('alertdialog');
  await expect(question).toBeVisible();
  // The second press of the same double click, on the question's scrim, which now covers the button.
  await press(2);
  await waitForAnimationsDone(page.locator('body'));
  await expect(question, 'the second press closed the question').toHaveCount(1);
  await question.getByRole('button', { name: 'Keep this chat' }).click();
  await expect(question).toHaveCount(0);

  await page.getByTestId('talk-history').click();
  await page.getByTestId('talk-history-item').first().click();
  await expect(page.getByTestId('talk-history-item')).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(chat).toContainText('It is running.');
  expect(await sessionStarts(page), 'the same agent all along').toBe(1);
});

test('a conversation at rest keeps its agent behind another screen, and gives it up to a chat opened there', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { leftRunning: false });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  await asksAndRests(page, harness);
  await page.getByTestId('app-nav-rail-item-git').click();
  await expect(page).toHaveURL(/\/git\//);
  await goToMap(page);
  await expect(chatOnScreen(page)).toHaveAttribute('data-talk-status', 'ready');
  expect(await sessionStarts(page), 'the same agent').toBe(1);
  expect(await agentsEnded(page)).toBe(0);

  await openLibraryChat(page);
  await expect(chatOnScreen(page)).toHaveAttribute('data-talk-status', 'ready');
  await expect(heldCard(page)).toHaveCount(0);
  await asksAndRests(page, harness);
  expect(await sessionStarts(page)).toBe(2);
  expect(await agentsEnded(page), 'two agents never stand in one folder').toBe(1);
});

test('a conversation whose agent left a command running goes on away from its screen, and New chat asks before it ends', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { leftRunning: true });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  await asksAndRests(page, harness);
  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  await expect(page.locator('[data-kept-agent-parking] [data-testid="agent-talk-panel"]')).toHaveCount(1);
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
  await expect(chatOnScreen(page)).toHaveAttribute('data-talk-status', 'ready');
  expect(await sessionStarts(page), 'the same agent, with what it left running').toBe(1);

  await page.getByTestId('talk-new').click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText('A command this agent started is still running.');
  await question.getByRole('button', { name: 'Keep this chat' }).click();
  await expect(question).toHaveCount(0);
  expect(await sessionStarts(page)).toBe(1);
  await page.getByTestId('talk-new').click();
  await question.getByRole('button', { name: 'Stop and leave' }).click();
  await expect.poll(() => agentsEnded(page), { message: 'the agent ends with its command' }).toBe(1);
  await expect(question).toHaveCount(0);
  await expect(chatOnScreen(page).locator('[data-talk-entry="user"]')).toHaveCount(0);
  await asksAndRests(page, harness);
  expect(await sessionStarts(page), 'the new conversation starts').toBe(2);
});

test('a conversation at rest comes back with its question, its step and its answer', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page);
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  const chat = page.getByTestId('agent-talk-panel');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('talk-send').click();
  await expect(chat).toHaveAttribute('data-talk-status', 'thinking');
  await harness.read(page);
  await harness.answer(page, 'Two pages went stale.');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');

  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  await expect(page.locator('[data-kept-agent-parking] [data-testid="agent-talk-panel"]')).toHaveCount(1);
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
  await expect(chatOnScreen(page), 'the panel comes back open, so a press of its door would close it').toBeVisible();

  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await expect(chat.locator('[data-talk-entry="user"]')).toHaveText('Which pages went stale?');
  await expect(chat.locator('[data-talk-entry="tool"]')).toHaveAttribute('data-tool-outcome', 'unfinished');
  await expect(chat.locator('[data-talk-entry="agent"]')).toHaveText('Two pages went stale.');
  await expect(chat.locator('[data-tool-phase="running"]')).toHaveCount(0);
});
