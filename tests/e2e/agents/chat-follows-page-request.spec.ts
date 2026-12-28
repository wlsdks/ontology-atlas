import { expect, test, type Page } from '@playwright/test';

import { askedOf, saidOf } from '../../../src/shared/lib/agent-chat/talk/talk.fixture';
import { FIXTURE_OVERVIEW } from '../organization/organization-bridge';
import { openWithAgent } from '../organization/organization-screen-harness';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const LONG_ANSWER = [
  'I read the four sources and wrote what they say.',
  ...Array.from({ length: 12 }, (_, index) => `## Finding ${index + 1}\n\n- The stand-up says Monday and the call says Tuesday.\n- Both answers stand in the page, and the question asks which one is right.`),
].join('\n\n');

const EARLIER_CONVERSATION = {
  id: 'earlier-reading',
  title: 'Read 4 new sources',
  lastAt: '2026-11-23T10:00:00.000Z',
  lines: [askedOf('Read 4 new sources'), saidOf(LONG_ANSWER)],
};

const transcript = (page: Page) => page.getByTestId('talk-transcript');
const distanceFromEnd = (page: Page) =>
  transcript(page).evaluate((list) => list.scrollHeight - list.clientHeight - list.scrollTop);

/**
 * The Mac's engine lays the page out as the request lands and moves a box that became too short at once;
 * Chromium puts that off while it anchors scrolling.
 */
async function layOutWhenTheRequestLands(page: Page) {
  await page.addInitScript(() => {
    const insert = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function <T extends Node>(child: T, before: Node | null): T {
      const isRequest = child instanceof HTMLElement && child.textContent?.startsWith('Read 2 new sources') === true && (child.dataset.talkEntry === 'user' || child.querySelector('[data-talk-entry="user"]') !== null);
      const list = isRequest ? document.querySelector<HTMLElement>('[data-testid="talk-transcript"]') : null;
      if (list) {
        list.style.overflowAnchor = 'none';
        Object.assign(window, { __topBeforeTheRequest: list.scrollTop });
      }
      return insert.call(this, child, before) as T;
    };
    const append = Node.prototype.appendChild;
    Node.prototype.appendChild = function <T extends Node>(child: T): T {
      return this.isConnected ? this.insertBefore(child, null) : append.call(this, child) as T;
    };
  });
}

test('a request pressed on a page is in view in the conversation it reopens, and its answer is followed', async ({ page }) => {
  await layOutWhenTheRequestLands(page);
  const overview = structuredClone(FIXTURE_OVERVIEW);
  overview.sourcesUnread = ['sources/2026-11-25-standup.md', 'sources/2026-11-26-review.md'];
  const harness = await openWithAgent(page, overview, {}, undefined, { past: [EARLIER_CONVERSATION] });

  await page.getByTestId('organization-read-sources').click();
  const request = transcript(page).locator('[data-talk-entry="user"]').last();
  await expect(request.locator('p').first()).toHaveText('Read 2 new sources');
  expect(
    await page.evaluate(() => (window as unknown as { __topBeforeTheRequest?: number }).__topBeforeTheRequest),
    'the earlier answer stood on screen, scrolled to its end, when the request landed',
  ).toBeGreaterThan(0);
  await expect.poll(() => distanceFromEnd(page), 'the new turn is brought into view').toBeLessThanOrEqual(2);
  await expect(request).toBeInViewport();
  await expect(page.getByTestId('talk-jump-latest')).toBeHidden();

  await harness.stream(page, LONG_ANSWER.split(/(?<= )/u), { perSecond: 200 });
  await expect(transcript(page).locator('[data-talk-entry="agent"]').last()).toContainText('Finding 12');
  await expect.poll(() => distanceFromEnd(page), 'its answer is followed').toBeLessThanOrEqual(48);
});
