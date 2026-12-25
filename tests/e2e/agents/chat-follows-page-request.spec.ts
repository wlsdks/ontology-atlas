import { expect, test, type Page } from '@playwright/test';

import { FIXTURE_OVERVIEW } from '../organization/organization-bridge';
import { openWithAgent } from '../organization/organization-screen-harness';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const LONG_ANSWER = [
  'I read the four sources and wrote what they say.',
  ...Array.from({ length: 12 }, (_, index) => `## Finding ${index + 1}\n\n- The stand-up says Monday and the call says Tuesday.\n- Both answers stand in the page, and the question asks which one is right.`),
].join('\n\n');

const EARLIER_CONVERSATION = {
  sessionId: 'earlier-reading',
  title: 'Read 4 new sources',
  updatedAt: '2026-11-23T10:00:00.000Z',
  told: [
    { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Read 4 new sources' }, messageId: 'u-1' },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: LONG_ANSWER }, messageId: 'a-1' },
  ],
};

const transcript = (page: Page) => page.getByTestId('acp-chat-transcript');
const distanceFromEnd = (page: Page) =>
  transcript(page).evaluate((list) => list.scrollHeight - list.clientHeight - list.scrollTop);

/**
 * The Mac's engine lays the page out between the starting row's leaving and the request's landing, and
 * moves a box that became too short at once; Chromium puts that off while it anchors scrolling.
 */
async function layOutWhenTheStartingRowLeaves(page: Page) {
  await page.addInitScript(() => {
    const remove = Node.prototype.removeChild;
    Node.prototype.removeChild = function <T extends Node>(child: T): T {
      const removed = remove.call(this, child) as T;
      if (removed instanceof HTMLElement && removed.dataset.testid === 'acp-starting') {
        const list = document.querySelector<HTMLElement>('[data-testid="acp-chat-transcript"]')!;
        list.style.overflowAnchor = 'none';
        Object.assign(window, { __topBeforeTheRequest: list.scrollTop });
      }
      return removed;
    };
  });
}

test('a request pressed on a page is in view in the conversation it reopens, and its answer is followed', async ({ page }) => {
  await layOutWhenTheStartingRowLeaves(page);
  const overview = structuredClone(FIXTURE_OVERVIEW);
  overview.sourcesUnread = ['sources/2026-11-25-standup.md', 'sources/2026-11-26-review.md'];
  const harness = await openWithAgent(page, overview, {}, undefined, { pastSessions: [EARLIER_CONVERSATION] });

  await page.getByTestId('organization-read-sources').click();
  const request = transcript(page).locator('[data-acp-entry="user"]').last();
  await expect(request).toHaveText('Read 2 new sources');
  expect(
    await page.evaluate(() => (window as unknown as { __topBeforeTheRequest?: number }).__topBeforeTheRequest),
    'the earlier answer stood on screen, scrolled to its end, when the request landed',
  ).toBeGreaterThan(0);
  await expect.poll(() => distanceFromEnd(page), 'the new turn is brought into view').toBeLessThanOrEqual(2);
  await expect(request).toBeInViewport();
  await expect(page.getByTestId('acp-chat-jump-latest')).toBeHidden();

  await harness.stream(page, LONG_ANSWER.split(/(?<= )/u), { perSecond: 200 });
  await expect(transcript(page).locator('[data-acp-entry="agent"]').last()).toContainText('Finding 12');
  await expect.poll(() => distanceFromEnd(page), 'its answer is followed').toBeLessThanOrEqual(48);
});
