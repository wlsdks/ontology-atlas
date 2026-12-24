import { expect, test, type Page } from '@playwright/test';

import { storefrontSampleFiles } from '../desktop-rail-arrival-harness';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';
import { stubUnknownRows } from '../unknowns/unknowns-screen-harness';

/** A screen that docks a conversation has its button in the title bar, so a closed one opens again. */

const LINE = { slug: 'capabilities/checkout', line: 4, statement: 'How a refund is rounded.', state: 'unread', paths: [] };
const ANSWER = 'The conversation is still here.';

const SCREENS = [
  { name: 'Review’s Unverified', address: '/en/changes/?view=unverified&guides=off', door: 'unknowns-open-conversation', dock: 'unknowns-agent-dock', start: (page: Page) => page.getByTestId('unknowns-settle').click() },
  {
    name: 'the Overview of a project', address: '/en/project/fallback/?slug=storefront&guides=off', door: 'project-open-conversation', dock: 'project-agent-dock',
    start: async (page: Page) => {
      await page.getByTestId('project-detail-more').click();
      await page.getByTestId('project-detail-brief-ask').click();
      await page.getByTestId('project-detail-brief-ask-open').click();
    },
  },
] as const;

const prompts = async (page: Page, harness: LibraryWorkHarness) => (await harness.snapshot(page)).calls.filter((call) => call.method === 'session/prompt').length;

for (const screen of SCREENS) {
  test(`the conversation of ${screen.name} opens again from its button and sends nothing`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const harness = await installLibraryWorkHarness(page, { runtimeId: 'claude-acp', files: storefrontSampleFiles() });
    await stubUnknownRows(page, [LINE]);
    await openFolderFromFirstRun(page, 'en');
    await page.goto(screen.address);
    const door = page.getByTestId(screen.door);
    const chat = page.getByTestId(screen.dock).getByTestId('acp-chat-panel');
    await expect(door).toHaveText('Conversation');
    await expect(door).toHaveAttribute('aria-expanded', 'false');

    await screen.start(page);
    await expect.poll(() => prompts(page, harness)).toBe(1);
    await expect(door).toHaveAttribute('aria-expanded', 'true');
    await door.click();
    await expect(page.getByTestId(`${screen.dock}-frame`)).toHaveAttribute('data-dock-state', 'put-away');
    await expect(door).toHaveAttribute('aria-expanded', 'false');
    await expect(door, 'a turn behind a shut dock shows on its button').toHaveAttribute('data-agent-running', 'true');
    await harness.answer(page, ANSWER);
    await expect(door).not.toHaveAttribute('data-agent-running', 'true');

    await door.click();
    await expect(chat.getByText(ANSWER)).toBeInViewport();
    expect(await prompts(page, harness), 'opening it asks the agent nothing').toBe(1);
  });
}
