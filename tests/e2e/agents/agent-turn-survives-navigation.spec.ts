import { expect, test, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';

type HarnessWindow = { __atlasLibraryWorkHarness?: { snapshot: () => { calls: Array<{ method: string }> } } };

const sessionStarts = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.snapshot().calls ?? [])
      .map((call) => call.method)
      .filter((method) => method === 'session/new' || method === 'session/load').length,
  );

async function openMapChat(page: Page) {
  const door = page.getByTestId('topology-vault-agent-toggle');
  await expect(door, 'waiting for the map agent door').toBeVisible();
  await door.click();
  await expect(page.getByTestId('acp-chat-panel')).toBeVisible();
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
  await openMapChat(page);
  await expect(chat).toContainText('Which pages went stale?');
  await expect(chat.getByText('Two pages went stale while you were away.')).toBeInViewport();
  expect(await sessionStarts(page)).toBe(1);
});

test('a question is said not to have finished when a conversation of another screen ends it', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('acp-chat-send').click();
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');

  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page.locator('[data-kept-agent-parking] [data-testid="acp-chat-panel"]')).toHaveCount(1);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await page.getByTestId('library-open-conversation').click();
  await expect.poll(() => sessionStarts(page), { message: 'the Library starts its own conversation' }).toBe(2);
  await expect(chat).toHaveCount(1);
  const said = page.locator('[data-sonner-toast]');
  await expect(said).toHaveCount(1);
  await expect(said).toContainText('another conversation started in this folder');
  await expect(said).toContainText('Which pages went stale?');
});

test('a conversation at rest is not kept running after its screen is left', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, { leftRunning: false });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');

  await openMapChat(page);
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page).toHaveURL(/\/library\//);
  await expect(page.locator('[data-kept-agent-parking] [data-testid="acp-chat-panel"]')).toHaveCount(0);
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
  await openMapChat(page);
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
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
  await expect(page.locator('[data-kept-agent-parking] [data-testid="acp-chat-panel"]')).toHaveCount(0);
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
  await openMapChat(page);

  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await expect(chat.locator('[data-acp-entry="user"]')).toHaveText('Which pages went stale?');
  await expect(chat.locator('[data-acp-entry="tool"]')).toHaveAttribute('data-tool-outcome', 'unfinished');
  await expect(chat.locator('[data-acp-entry="agent"]')).toHaveText('Two pages went stale.');
  await expect(chat.locator('[data-tool-phase="running"]')).toHaveCount(0);
});
