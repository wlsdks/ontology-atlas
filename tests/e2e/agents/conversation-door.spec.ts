import { expect, test, type Page } from '@playwright/test';

import { askedOf, saidOf } from '../../../src/shared/lib/agent-chat/talk/talk.fixture';
import { storefrontSampleFiles } from '../desktop-rail-arrival-harness';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../library-work-harness';
import { takeMoruOff } from '../map-chat-door';
import { openFolderFromFirstRun } from '../open-folder';
import { FIXTURE_OVERVIEW } from '../organization/organization-bridge';
import { openWithAgent } from '../organization/organization-screen-harness';
import { waitForAnimationsDone } from '../settle';
import { stubUnknownRows } from '../unknowns/unknowns-screen-harness';

/** A page that docks a conversation of its own: the dock folds into Moru and opens from him, or from its button once he is off. */

const LINE = { slug: 'capabilities/checkout', line: 4, statement: 'How a refund is rounded.', state: 'unread', paths: [] };
const ANSWER = 'The conversation is still here.';

type Agent = Pick<NonNullable<Parameters<typeof installLibraryWorkHarness>[1]>, 'isSignedOut' | 'past' | 'readsPast'>;
const openAt = (address: string, files = storefrontSampleFiles()) => async (page: Page, agent: Agent = {}) => {
  const harness = await installLibraryWorkHarness(page, { runtimeId: 'claude-acp', files, ...agent });
  await stubUnknownRows(page, [LINE]);
  await openFolderFromFirstRun(page, 'en');
  await page.goto(address);
  return harness;
};
const SCREENS = [
  { name: 'Review’s Unverified', open: openAt('/en/changes/?view=unverified&guides=off'), door: 'unknowns-open-conversation', dock: 'unknowns-agent-dock' },
  { name: 'the Overview of a project', open: openAt('/en/project/fallback/?slug=storefront&guides=off'), door: 'project-open-conversation', dock: 'project-agent-dock' },
  { name: 'a wiki without sources', open: openAt('/en/library/?guides=off', { 'README.md': '# Notes\n' }), door: 'library-open-conversation', dock: 'library-agent-dock' },
  { name: 'an organization’s folder', open: (page: Page, agent: Agent = {}) => openWithAgent(page, FIXTURE_OVERVIEW, {}, undefined, agent), door: 'organization-open-conversation', dock: 'organization-agent-dock' },
] as const;

const prompts = async (page: Page, harness: LibraryWorkHarness) => (await harness.snapshot(page)).calls.filter((call) => call.method === 'asked').length;
const him = (page: Page) => page.getByTestId('moru');
const figures = (page: Page) => page.locator('[data-testid="moru-figure"], [data-testid="moru-seated-figure"]');

for (const screen of SCREENS) {
  for (const width of [1440, 1040]) {
    test(`on ${screen.name} its conversation folds into Moru and opens from him, at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const harness = await screen.open(page);
      const frame = page.getByTestId(`${screen.dock}-frame`);
      const chat = page.getByTestId(screen.dock).getByTestId('agent-talk-panel');
      await expect(him(page)).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId(screen.door), 'he is the door').toHaveCount(0);

      await him(page).click();
      await expect(frame).toHaveAttribute('data-dock-state', 'open');
      await expect(chat).toHaveAttribute('data-talk-status', 'ready');
      await waitForAnimationsDone(page.locator('body'));
      await expect(figures(page), 'one figure').toHaveCount(1);
      const head = (await page.getByTestId(screen.dock).getByTestId('talk-head').boundingBox())!;
      const seat = (await page.getByTestId('moru-seated').boundingBox())!;
      expect(Math.abs(seat.y + seat.height / 2 - head.y - head.height / 2), 'he sits on the line of the head').toBeLessThan(8);
      expect(await page.getByTestId('moru-seated').evaluate((button) => {
        const { left, top, width, height } = button.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, top + height / 2) === button;
      }), 'the dock lies under him').toBe(true);
      await expect(page.locator('[data-app-talk] [data-dock-frame="open"]'), 'no second conversation').toHaveCount(0);

      await chat.getByRole('textbox').fill('What does this folder hold?');
      await page.getByTestId('talk-send').click();
      await expect.poll(() => prompts(page, harness)).toBe(1);
      await page.keyboard.press('ControlOrMeta+j');
      await expect(frame).toHaveAttribute('data-dock-state', 'put-away');
      await expect(page.getByTestId('moru-figure')).toHaveAttribute('data-moru-state', 'working');
      await harness.answer(page, ANSWER);
      await expect(page.getByTestId('moru-figure')).toHaveAttribute('data-moru-state', /done/);

      await him(page).click();
      await expect(chat.getByText(ANSWER)).toBeInViewport();
      expect(await prompts(page, harness), 'opening it asks the agent nothing').toBe(1);
      await page.getByTestId(screen.dock).getByTestId('talk-dock-close').click();
      await expect(him(page)).toBeFocused();
    });
  }
}

for (const screen of SCREENS) {
  test(`on ${screen.name} with no agent ready he opens the panel with the ways to connect one`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await screen.open(page, { isSignedOut: true });
    await expect(him(page)).toBeVisible({ timeout: 30_000 });
    const isOrganization = screen.dock === 'organization-agent-dock';
    const before = await page.locator('main').first().evaluate((main) => main.getBoundingClientRect().width);
    await him(page).click();
    const panel = page.getByTestId('vault-agent-panel');
    await expect(panel.getByTestId('agent-choose-connection')).toBeVisible();
    if (isOrganization) await expect(panel, 'an organization without concepts is not an empty folder').not.toContainText('This folder is still empty');
    await waitForAnimationsDone(page.locator('body'));
    await expect(figures(page), 'one figure').toHaveCount(1);
    expect(await page.locator('main').first().evaluate((main) => main.getBoundingClientRect().width), 'the page makes room').toBeLessThan(before - 300);
    await expect(page.getByTestId(`${screen.dock}-frame`)).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+j');
    await expect(him(page)).toBeVisible();
  });
}

for (const screen of SCREENS) {
  test(`on ${screen.name} the panel stays empty until the talk of before is read, and never says that it connects`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const reading = Promise.withResolvers<void>();
    let isRead = false;
    await screen.open(page, {
      past: [{ id: '5b1f8a52-7f0c-4d53-9f0e-0a2f6f1b7c11', title: 'What is 3+3?', lines: [askedOf('What is 3+3?'), saidOf(ANSWER)] }],
      readsPast: () => { isRead = true; return reading.promise; },
    });
    await expect(him(page)).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => {
      const drawn = new Set<string>();
      Object.assign(window, { drawnBefore: () => [...drawn] });
      new MutationObserver(() => {
        for (const id of ['acp-starting', 'acp-chat-empty', 'acp-chat-stop-connecting']) if (document.querySelector(`[data-page-dock] [data-testid="${id}"]`)) drawn.add(id);
      }).observe(document.body, { childList: true, subtree: true });
    });
    await him(page).click();
    await expect.poll(() => isRead).toBe(true);
    await waitForAnimationsDone(page.locator('body'));
    reading.resolve();
    await expect(page.getByTestId(screen.dock).getByText(ANSWER)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { drawnBefore: () => string[] }).drawnBefore())).toEqual([]);
  });
}

test('an organization without an agent is not told to make its first map', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('atlas.talk.open', 'on'));
  await SCREENS[3].open(page, { isSignedOut: true });
  await expect(page.getByTestId('talk-first-words')).toBeVisible();
  await expect(page.getByTestId('talk-first-words')).not.toContainText('first map');
});

test('behind another tab of Review the Unverified dock is not what he stands for', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await SCREENS[0].open(page);
  await expect(page.getByTestId('unknowns-agent-dock-frame')).toBeAttached();
  await him(page).click();
  await expect(page.getByTestId('unknowns-agent-dock-frame')).toHaveAttribute('data-dock-state', 'open');
  await page.keyboard.press('ControlOrMeta+j');
  await page.getByTestId('changes-tab-merged').click();
  await him(page).click();
  await expect(page.locator('[data-app-talk] [data-dock-frame="open"]'), 'the app’s talk').toHaveCount(1);
  await expect(page.getByTestId('unknowns-agent-dock-frame')).not.toHaveAttribute('data-dock-state', 'open');
});

test('his way in and the dock’s are one movement over a page laid out for it at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await SCREENS[1].open(page);
  await expect(him(page)).toBeVisible();
  const under = await page.evaluate(async () => {
    const main = document.querySelector('main')!;
    const before = main.getBoundingClientRect().width;
    document.querySelector<HTMLElement>('[data-testid="moru"]')!.click();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const [dock] = document.querySelector('[data-page-dock]')!.getAnimations();
    const flight = document.querySelector('[data-testid="moru-flight"]')!.getAnimations({ subtree: true });
    const during = main.getBoundingClientRect().width;
    await dock?.finished;
    return { slides: dock !== undefined, flies: flight.length > 0, moved: before - during, after: during - main.getBoundingClientRect().width };
  });
  expect(under).toMatchObject({ slides: true, flies: true, after: 0 });
  expect(under.moved).toBeGreaterThan(300);
});

test('once he is off the screen the page has its own button again', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await takeMoruOff(page);
  const harness = await SCREENS[1].open(page);
  const door = page.getByTestId('project-open-conversation');
  await expect(door).toHaveText('Conversation');
  await door.click();
  await expect(door).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('project-agent-dock').getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready');
  await door.click();
  await expect(page.getByTestId('project-agent-dock-frame')).toHaveAttribute('data-dock-state', 'put-away');
  await expect(door).toBeFocused();
  expect(await prompts(page, harness)).toBe(0);
});
