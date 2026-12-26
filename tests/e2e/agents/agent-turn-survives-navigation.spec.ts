import { expect, test, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';
import { waitForAnimationsDone } from '../settle';
import { MAP_CHAT_DOOR } from '../map-chat-door';

type HarnessWindow = { __atlasLibraryWorkHarness?: { snapshot: () => { calls: Array<{ method: string }> } } };

const sessionStarts = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.snapshot().calls ?? [])
      .map((call) => call.method)
      .filter((method) => method === 'session/new' || method === 'session/load').length,
  );

/** Counts the agents the page ends, before the page is opened. */
const countAgentsEnded = (page: Page) => page.addInitScript(() => {
  const host = window as unknown as { __agentsEnded: number; __TAURI_INTERNALS__: { invoke(command: string, ...rest: unknown[]): Promise<unknown> } };
  const { invoke } = host.__TAURI_INTERNALS__;
  host.__agentsEnded = 0;
  host.__TAURI_INTERNALS__.invoke = (command, ...rest) => {
    if (command === 'acp_stop') host.__agentsEnded += 1;
    return invoke(command, ...rest);
  };
});
const agentsEnded = (page: Page) => page.evaluate(() => (window as unknown as { __agentsEnded: number }).__agentsEnded);

/** The panel on screen: a conversation of another screen may still be parked. */
const chatOnScreen = (page: Page) => page.locator('[data-testid="acp-chat-panel"]:not([data-kept-agent-parking] *)');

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
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('acp-chat-send').click();
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');
  expect(await sessionStarts(page)).toBe(1);

  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  await expect(page.locator('[data-kept-agent-parking] [data-testid="acp-chat-panel"]')).toHaveCount(1);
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
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('acp-chat-send').click();
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');

  const visitLibrary = async () => {
    await page.getByTestId('app-nav-rail-item-library').click();
    await expect(page).toHaveURL(/\/library\//);
    await expect(page.locator('[data-kept-agent-parking] [data-testid="acp-chat-panel"]')).toHaveCount(1);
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

/** Folder card of a dock whose folder another conversation still holds. */
const heldCard = (page: Page) => page.getByTestId('acp-folder-busy');

async function goToMap(page: Page) {
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
}

async function openLibraryChat(page: Page) {
  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  await page.getByTestId('library-open-conversation').click();
}

test('the chat of another screen waits for an answer still being written, and starts by itself after it', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { leftRunning: false });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('acp-chat-send').click();
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');

  await openLibraryChat(page);
  await expect(heldCard(page)).toContainText('The conversation on Map is working in this folder.');
  expect(await sessionStarts(page), 'the Library starts no agent over the one at work').toBe(1);
  await expect(page.locator('[data-kept-agent-parking] [data-testid="acp-chat-panel"]')).toHaveCount(1);

  await harness.answer(page, 'Two pages went stale.');
  await expect.poll(() => sessionStarts(page), { message: 'the Library starts once the answer has come' }).toBe(2);
  await expect(heldCard(page)).toHaveCount(0);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
});

for (const [from, to] of [['map', 'library'], ['library', 'map']] as const) {
  test(`opening the chat of the ${to} ends no command the ${from}'s agent left running, until Stop is pressed there`, async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 982 });
    await seedFirstRunSeen(page);
    await installLibraryWorkHarness(page, { leftRunning: true });
    await openFolderFromFirstRun(page, 'en');
    await page.goto('/en/topology/?guides=off');
    const open = { map: async () => {
      await goToMap(page);
      await openMapChat(page);
    }, library: () => openLibraryChat(page) };

    await open[from]();
    const chat = page.getByTestId('acp-chat-panel');
    await expect(chat).toHaveAttribute('data-acp-status', 'ready');
    expect(await sessionStarts(page)).toBe(1);

    await open[to]();
    await expect(heldCard(page)).toContainText(`A command that the conversation on ${from === 'map' ? 'Map' : 'Wiki'} started is still running.`);
    expect(await sessionStarts(page), 'the command still has its agent').toBe(1);
    await expect(page.locator('[data-kept-agent-parking] [data-testid="acp-chat-panel"]')).toHaveCount(1);

    await page.getByTestId('acp-folder-busy-stop').click();
    await expect.poll(() => sessionStarts(page), { message: 'the chat on screen starts' }).toBe(2);
    await expect(heldCard(page)).toHaveCount(0);
    // The person stopped it, so no message says that it ended.
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  });
}

const prompts = async (page: Page) => ((await page.evaluate(() => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.snapshot().calls ?? []))
  .filter((call) => call.method === 'session/prompt')).length;

const COMMAND = 'pnpm test --watch=false';

/** The map's agent, as recorded, leaves a command it waits for and says that it will report. */
async function leaveACommand(page: Page, harness: LibraryWorkHarness) {
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Run the tests and report.');
  await page.getByTestId('acp-chat-send').click();
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');
  await harness.toldWork(page, { subtype: 'session_state_changed', state: 'running' });
  await harness.tool(page, { toolCallId: 'toolu_1', title: COMMAND, kind: 'execute', status: 'completed', rawInput: { command: COMMAND, description: 'Run the tests', run_in_background: true } });
  await harness.toldWork(page, { subtype: 'background_tasks_changed', tasks: [{ task_id: 'b1', task_type: 'local_bash', description: 'Run the tests' }] });
  await harness.answer(page, 'The tests run. I will report when they end.');
  await harness.toldWork(page, { subtype: 'session_state_changed', state: 'idle' });
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
}

test('the report an agent writes by itself once its command ends goes before what another chat has to send', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { runtimeId: 'claude-acp', leftRunning: false });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await openMapChat(page);
  await leaveACommand(page, harness);
  await expect(page.getByTestId('acp-command-left'), 'the chat itself says what runs').toContainText(COMMAND);

  await openLibraryChat(page);
  await expect(heldCard(page)).toContainText('A command that the conversation on Map started is still running.');
  await expect(heldCard(page)).toContainText(COMMAND);
  const library = page.locator('[data-testid="acp-chat-panel"]:not([data-kept-agent-parking] *)');
  await library.getByRole('textbox').fill('Which pages went stale?');
  await library.getByTestId('acp-chat-send').click();
  await expect(library.getByTestId('acp-starting-held')).toHaveText('Which pages went stale?');
  await expect(library.getByTestId('acp-turn-tail-now')).toHaveText('Sent when the other conversation finishes');
  await expect(library.getByRole('textbox')).toHaveValue('');

  await harness.toldWork(page, { subtype: 'background_tasks_changed', tasks: [] });
  await harness.toldWork(page, { subtype: 'session_state_changed', state: 'running' });
  await expect(heldCard(page)).toContainText('The conversation on Map is working in this folder.');
  expect([await sessionStarts(page), await prompts(page)], 'nothing begins beside the report').toEqual([1, 1]);
  await harness.toldWork(page, { subtype: 'session_state_changed', state: 'idle' });

  await expect.poll(() => prompts(page), { message: 'the request goes by itself' }).toBe(2);
  expect(await sessionStarts(page)).toBe(2);
  await expect(heldCard(page)).toHaveCount(0);
  await expect(library).toContainText('Which pages went stale?');
});

test('Stop beside a command left running ends it and keeps the conversation', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { runtimeId: 'claude-acp', leftRunning: false, listsConversations: true });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await openMapChat(page);
  await leaveACommand(page, harness);
  await page.getByTestId('acp-command-left-stop').click();
  await expect.poll(() => sessionStarts(page), { message: 'the agent starts again' }).toBe(2);
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await expect(page.getByTestId('acp-command-left')).toHaveCount(0);
  await expect(chat).toContainText('The tests run. I will report when they end.');
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
});

test('a double click on Stop does not open a new chat', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { leftRunning: false });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await openMapChat(page);
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('acp-chat-send').click();
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');
  const stop = (await page.getByTestId('acp-chat-stop').boundingBox())!;
  // Right of the middle, where New chat stands in every language once Stop has gone.
  const at = { x: stop.x + stop.width * 0.7, y: stop.y + stop.height / 2 };
  const press = async (clickCount: number) => {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down({ clickCount });
    await page.mouse.up({ clickCount });
  };
  await press(1);
  await harness.answer(page, 'Two pages');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('data-testid'), at);
  expect(under, 'another button has come under the pointer').toBe('acp-chat-new');
  await press(2);
  await waitForAnimationsDone(page.locator('body'));
  await expect(chat).toContainText('Which pages went stale?');
  expect(await sessionStarts(page), 'the same conversation').toBe(1);
});

test('a double click on New chat leaves its question open, and picking the open chat only closes the list', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { leftRunning: true, listsConversations: true });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Start the dev server.');
  await page.getByTestId('acp-chat-send').click();
  await harness.answer(page, 'It is running.');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');

  const button = (await page.getByTestId('acp-chat-new').boundingBox())!;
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

  await page.getByTestId('acp-chat-history').click();
  await page.getByTestId('acp-chat-history-item').first().click();
  await expect(page.getByTestId('acp-chat-history-item')).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(chat).toContainText('It is running.');
  expect(await sessionStarts(page), 'the same agent all along').toBe(1);
});

test('a conversation at rest keeps its agent behind another screen, and gives it up to a chat opened there', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, { leftRunning: false });
  await countAgentsEnded(page);
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  await page.getByTestId('app-nav-rail-item-git').click();
  await expect(page).toHaveURL(/\/git\//);
  await goToMap(page);
  await expect(chatOnScreen(page)).toHaveAttribute('data-acp-status', 'ready');
  expect(await sessionStarts(page), 'the same agent').toBe(1);
  expect(await agentsEnded(page)).toBe(0);

  await openLibraryChat(page);
  await expect(chatOnScreen(page)).toHaveAttribute('data-acp-status', 'ready');
  await expect(heldCard(page)).toHaveCount(0);
  expect(await sessionStarts(page)).toBe(2);
  expect(await agentsEnded(page), 'two agents never stand in one folder').toBe(1);
});

test('a conversation whose agent left a command running goes on away from its screen, and New chat asks before it ends', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, { leftRunning: true });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  await expect(page.locator('[data-kept-agent-parking] [data-testid="acp-chat-panel"]')).toHaveCount(1);
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
  await expect(chatOnScreen(page)).toHaveAttribute('data-acp-status', 'ready');
  expect(await sessionStarts(page), 'the same agent, with what it left running').toBe(1);

  await page.getByTestId('acp-chat-new').click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText('A command this agent started is still running.');
  await question.getByRole('button', { name: 'Keep this chat' }).click();
  await expect(question).toHaveCount(0);
  expect(await sessionStarts(page)).toBe(1);
  await page.getByTestId('acp-chat-new').click();
  await question.getByRole('button', { name: 'Stop and leave' }).click();
  await expect.poll(() => sessionStarts(page), { message: 'the new conversation starts' }).toBe(2);
  await expect(question).toHaveCount(0);
});

test('a conversation at rest comes back with its question, its step and its answer', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { listsConversations: true });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('acp-chat-send').click();
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');
  await harness.read(page);
  await harness.answer(page, 'Two pages went stale.');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');

  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  await expect(page.locator('[data-kept-agent-parking] [data-testid="acp-chat-panel"]')).toHaveCount(1);
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
  await expect(chatOnScreen(page), 'the panel comes back open, so a press of its door would close it').toBeVisible();

  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await expect(chat.locator('[data-acp-entry="user"]')).toHaveText('Which pages went stale?');
  await expect(chat.locator('[data-acp-entry="tool"]')).toHaveAttribute('data-tool-outcome', 'unfinished');
  await expect(chat.locator('[data-acp-entry="agent"]')).toHaveText('Two pages went stale.');
  await expect(chat.locator('[data-tool-phase="running"]')).toHaveCount(0);
});
