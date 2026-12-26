import { expect, test, type Page } from '@playwright/test';
import en from '../../../messages/en.json' with { type: 'json' };

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';
import { MAP_CHAT_DOOR } from '../map-chat-door';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/**
 * One press maps the rest of the code (`docs/specs/2026-11-23-one-press-maps-the-rest.md`): the
 * planted agent rewrites the project's line between requests, as the server's measure has it do.
 * The rule at each request's end (a draft, a press, a usage limit) is proven in
 * `src/features/work-run/model/mapping-run.test.ts`; Stop, a waiting card and a busy folder in
 * `src/widgets/acp-chat-panel/model/use-mapping-run.test.ts` and `AcpChatPanel.mapping-run.test.tsx`.
 */

const projectNote = (uncovered: number | null) => `---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n\n## Uncertainty\n\n${uncovered === null ? 'Every area is mapped.' : `- Not mapped yet: 3 of 9 areas, ${uncovered} of 120 abilities.`}\n`;

type HarnessWindow = {
  __atlasLibraryWorkHarness?: {
    snapshot(): { calls: Array<{ method: string; params?: unknown }>; writes: Array<{ relativePath: string; content: string }> };
    mutateSource(path: string, text: string): void;
    answer(text: string): void;
    emitRead(): void;
    emitWait(): void;
  };
};

const calls = (page: Page) =>
  page.evaluate(() => ((window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.snapshot().calls ?? []).map((call) => ({ method: call.method, params: call.params })));
const prompts = async (page: Page) => (await calls(page)).filter((call) => call.method === 'session/prompt').length;
/** The agent rewrites the project's line, as a request ends, and ends its turn. */
async function requestEnds(page: Page, uncovered: number | null) {
  await page.evaluate(({ note }) => {
    const harness = (window as unknown as HarnessWindow).__atlasLibraryWorkHarness;
    harness?.mutateSource('project.md', note);
    harness?.answer('Mapped the next areas and rewrote the project lines.');
  }, { note: projectNote(uncovered) });
}

const row = (page: Page) => page.getByTestId('mapping-run-row');
/** The row's and the history's name for one press, read from the catalog: the figures are what these tests check. */
const RUN_NAME = en.workCard.mapping.startTitle;

/** The requests the open conversation shows: one line each; the instruction the agent receives only once asked for. */
const requestLines = (page: Page) => page.getByTestId('acp-chat-panel').locator('[data-acp-entry="user"]');
async function expectOneRequestLine(page: Page, part: number) {
  await expect(requestLines(page)).toHaveText([`${RUN_NAME} · request ${part}`]);
  await expect(page.getByTestId('acp-chat-panel')).not.toContainText('Map the next part now');
}

async function openMapConversation(page: Page, { permissionCommand }: { permissionCommand?: string } = {}) {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  // Each request opens a conversation of its own, as a real agent's does, so History has them to group.
  await installLibraryWorkHarness(page, { files: { 'project.md': projectNote(96), 'sources/architecture.docx': 'Architecture evidence\n' }, listsConversations: true, permissionCommand });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await page.getByTestId(MAP_CHAT_DOOR).click();
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  await expect(row(page)).toContainText(RUN_NAME);
  for (const figure of ['120 features', 'only 24 (20%)']) await expect(row(page)).toContainText(figure);
}

async function press(page: Page) {
  await page.getByTestId('mapping-run-action').click();
  await expect.poll(() => prompts(page), { message: 'the first request reaches the agent' }).toBe(1);
  await expect(row(page)).toHaveAttribute('data-mapping-state', 'running');
}

/**
 * The longest frame interval while the row's own count or bar was moving, and how many frames it
 * moved for: the turn's closing work and the folder's reload are timed to pass before it moves.
 */
async function longestRowMotionFrame(page: Page, act: () => Promise<void>) {
  await page.evaluate(() => {
    const log = window as unknown as { __frames: Array<[number, boolean]>; __framesOn: boolean };
    log.__frames = [];
    log.__framesOn = true;
    const tick = (time: number) => {
      const moving = document.querySelector('[data-testid="mapping-run-row"]')?.getAnimations({ subtree: true })
        .some((animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity) ?? false;
      log.__frames.push([time, moving]);
      if (log.__framesOn) window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  });
  await act();
  const frames = await page.evaluate(() => {
    const log = window as unknown as { __frames: Array<[number, boolean]>; __framesOn: boolean };
    log.__framesOn = false;
    return log.__frames;
  });
  const intervals = frames.slice(1).flatMap(([time, moving], index) => {
    const [before, movingBefore] = frames[index]!;
    return moving || movingBefore ? [time - before] : [];
  });
  return { longestMs: Math.max(0, ...intervals), movingFrames: intervals.length };
}

test.describe('one press maps the rest of the code', () => {
  test('sends request after request, each count on the row and then on the card', async ({ page }) => {
    await openMapConversation(page);
    await press(page);
    await expect(row(page)).toContainText('Request 1');
    await expectOneRequestLine(page, 1);
    await page.getByTestId('acp-chat-panel').getByTestId('acp-chat-request-full').click();
    await expect(page.getByTestId('acp-chat-request-dialog')).toContainText('Map the next part now');
    await page.getByTestId('acp-chat-request-dialog').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('acp-chat-request-dialog')).toHaveCount(0);

    await requestEnds(page, 72);
    await expect.poll(() => prompts(page), { message: 'the second request goes out by itself' }).toBe(2);
    await expect(row(page)).toContainText('Request 2');
    await expectOneRequestLine(page, 2);
    await expect(row(page)).toContainText('48 of 120 features on the map (40%)');

    const motion = await longestRowMotionFrame(page, async () => {
      await requestEnds(page, 40);
      await expect.poll(() => prompts(page)).toBe(3);
      await expect(row(page).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '67');
      await page.waitForFunction(() => document.querySelector('[data-testid="mapping-run-row"]')?.getAnimations({ subtree: true }).every((animation) => animation.playState !== 'running') ?? false);
    });
    console.log(`longest frame while the row's count and bar moved: ${motion.longestMs.toFixed(1)} ms over ${motion.movingFrames} frames`);
    expect(motion.movingFrames, 'the row never moved, so no frame was timed').toBeGreaterThan(0);
    // A shared CI runner shares its few cores with the app's Rust program, so a frame there times the runner.
    if (process.env.PLAYWRIGHT_STATIC && !process.env.CI) {
      expect(motion.longestMs, 'a frame over 50 ms while the bar moved').toBeLessThanOrEqual(50);
    }
    await expect(row(page)).toContainText('80 of 120 features on the map (67%)');
    // Three requests, three lines: a request the folder's reload refused would have left a second one.
    await expectOneRequestLine(page, 3);
    // One run reads as one conversation: the finished requests stand above the live one, and History holds one row.
    await expect(page.getByTestId('mapping-run-request')).toHaveText([
      /^Request 1 · 24 features put on the map · /,
      /^Request 2 · 32 features put on the map · /,
    ]);
    await page.getByTestId('acp-chat-history').click();
    await expect(page.getByTestId('acp-chat-history-run')).toHaveCount(1);
    await expect(page.getByTestId('acp-chat-history-run')).toContainText(new RegExp(`^${RUN_NAME} · [23] requests`));
    // The only other row is the conversation the dock opened before the press.
    await expect(page.getByTestId('acp-chat-history-item')).toHaveCount(1);
    await expect(page.getByTestId('acp-chat-history-item')).toHaveAttribute('data-session-id', 'library-acp-session-1');
    await page.getByTestId('acp-chat-history-scrim').click();

    await page.getByTestId('app-nav-rail-item-library').click();
    await expect(page).toHaveURL(/\/library\//);
    await expect(page.getByTestId('work-run-figures')).toContainText('80 of 120 features on the map');
    await requestEnds(page, 10);
    await expect.poll(() => prompts(page), { message: 'the run goes on away from the map' }).toBe(4);
    await expect(page.getByTestId('work-run-figures')).toContainText('110 of 120 features on the map');

    await requestEnds(page, null);
    await expect(page.getByTestId('work-run-title')).toHaveText('Every feature found in the code is on the map');
    expect(await prompts(page)).toBe(4);
  });
});

test('a command waiting for an answer is read whole in a small window, and the offer comes back after it', async ({ page }) => {
  await openMapConversation(page, { permissionCommand: 'pnpm install --frozen-lockfile && pnpm build --filter=web' });
  await page.setViewportSize({ width: 1040, height: 720 });
  await page.getByTestId('acp-chat-composer').getByRole('textbox').fill('Build the web app');
  await page.keyboard.press('Enter');
  await expect.poll(() => prompts(page)).toBe(1);
  await page.evaluate(() => {
    const agent = (window as unknown as HarnessWindow).__atlasLibraryWorkHarness;
    agent?.emitRead();
    agent?.emitWait();
  });

  const card = page.getByTestId('acp-permission-card');
  await expect(card).toBeVisible();
  await card.evaluate((el) => Promise.all(el.closest('[data-surface-state]')!.getAnimations({ subtree: true }).map((motion) => motion.finished)));
  const cutOff = await card.getByText('pnpm install --frozen-lockfile && pnpm build --filter=web').last().evaluate((command) => {
    const text = command.getBoundingClientRect();
    let hidden = 0;
    for (let frame = command.parentElement; frame; frame = frame.parentElement) {
      if (!/auto|scroll|hidden|clip/.test(getComputedStyle(frame).overflowY)) continue;
      const box = frame.getBoundingClientRect();
      hidden = Math.max(hidden, box.top - text.top, text.bottom - box.bottom);
    }
    return Math.round(hidden);
  });
  expect(cutOff, 'pixels of the command out of sight').toBeLessThanOrEqual(1);

  await card.getByTestId('acp-permission-reject').click();
  await expect(row(page)).toContainText(RUN_NAME);
});
