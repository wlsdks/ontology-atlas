import { expect, test, type Page } from '@playwright/test';

import { agentTurnFolder, openAgentTurnMap } from '../agents/agent-turn-on-map';
import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { MAP_CHAT_DOOR } from '../map-chat-door';
import { openMapOnApp } from '../map/open-map-on-app';
import { waitForAnimationsDone, waitForMapStill } from '../settle';

/** The page is one rounded sheet on the window's frame, and the conversation stands beside it. */

const GAP = 8;
/** The bar at the foot of the window, which the sheet ends over. */
const BAR = 32;
const RADIUS = 14;
/** The sheet rounds its foot; the title bar over it draws the two corners it starts with. */
const FOOT = `0px 0px ${RADIUS}px ${RADIUS}px`;
const TITLE_BAR = 44;
/** The frame's ground and the sheet's, `--color-canvas` and `--color-elevated` of `tokens.css`. */
const FRAME = 'rgb(29, 28, 27)';
const SHEET = 'rgb(41, 40, 39)';
const WINDOWS = [{ width: 1728, height: 1085 }, { width: 1920, height: 1050 }, { width: 1040, height: 720 }];

interface Sheet { left: number; right: number; top: number; bottom: number; radius: string; ground: string; frame: string; sideways: number }

const sheet = (page: Page): Promise<Sheet> => page.locator('[data-app-shell-pane-frame]').evaluate((pane) => {
  const { left, right, top, bottom } = pane.getBoundingClientRect();
  const slot = pane.querySelector('[data-app-shell-pane]')!;
  return {
    left, right, top, bottom,
    radius: getComputedStyle(pane).borderRadius,
    ground: getComputedStyle(pane).backgroundColor,
    frame: getComputedStyle(document.body).backgroundColor,
    sideways: Math.max(document.documentElement.scrollWidth - window.innerWidth, slot.scrollWidth - slot.clientWidth),
  };
});
/** Where the title bar ends, and how tall the two corners it draws under itself are. */
const headCorners = (page: Page) => page.locator('[data-page-header-bar]').first().evaluate((bar) => ({ bar: bar.getBoundingClientRect().bottom, corners: getComputedStyle(bar, '::after').height }));
/** What a press meets just inside a corner's square and past its curve: the sheet, or what it stands on. */
const isOnSheet = (page: Page, x: number, y: number) => page.evaluate(([at, down]) => Boolean(document.elementFromPoint(at!, down!)?.closest('[data-app-shell-pane-frame]')), [x, y]);

for (const { width, height } of WINDOWS) {
  test(`at ${width}x${height} a page lies on the frame as a sheet, and the talk beside it`, async ({ page }) => {
    await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width, height, reducedMotion: true });
    await page.getByTestId('analysis-workbench-close').click();
    await page.getByTestId('app-nav-rail-item-git').click();
    await expect(page.locator('html[data-route-crossfade]')).toHaveCount(0);
    await expect(page.locator('[data-page-header-bar]').first()).toBeVisible();

    const rail = (await page.getByTestId('app-nav-rail').boundingBox())!;
    const alone = await sheet(page);
    expect(alone).toMatchObject({ left: rail.x + rail.width, right: width - GAP, top: 0, bottom: height - BAR - GAP, radius: FOOT, ground: SHEET, frame: FRAME, sideways: 0 });
    expect(await headCorners(page)).toEqual({ bar: TITLE_BAR, corners: `${RADIUS}px` });
    for (const [x, y] of [[alone.left + 1, alone.bottom - 1], [alone.right - 1, alone.bottom - 1]] as const) {
      expect(await isOnSheet(page, x, y), `the corner at ${x},${y} is cut`).toBe(false);
    }

    await page.getByTestId('moru').click();
    const panel = page.getByTestId('agent-talk-panel');
    await expect(panel).toBeVisible();
    await waitForAnimationsDone(page.locator('body'));
    const beside = await sheet(page);
    expect((await panel.boundingBox())!.x, 'the panel stands past the sheet').toBeGreaterThan(beside.right);
    expect(beside).toMatchObject({ bottom: height - BAR - GAP, radius: FOOT, sideways: 0 });
  });

  test(`at ${width}x${height} the map is that sheet, and ends before the talk`, async ({ page }) => {
    await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width, height, reducedMotion: true });
    await waitForAnimationsDone(page.locator('body'));
    const open = await sheet(page);
    expect(open).toMatchObject({ right: width - GAP, bottom: height - BAR - GAP, radius: FOOT, sideways: 0 });
    expect(await headCorners(page)).toEqual({ bar: TITLE_BAR, corners: `${RADIUS}px` });
    const ground = page.locator('[data-talk-ground]');
    const [frame, panel] = [(await ground.boundingBox())!, (await page.getByTestId('agent-talk-panel').boundingBox())!];
    await expect(ground).toHaveCSS('background-color', FRAME);
    expect(panel.x, 'the frame shows between the map and the panel').toBeGreaterThan(frame.x);
    expect(frame.x + frame.width).toBe(open.right);

    await page.getByTestId('analysis-workbench-close').click();
    await waitForAnimationsDone(page.locator('body'));
    await expect.poll(async () => (await ground.boundingBox())!.x, { message: 'the map takes the room back' }).toBeGreaterThanOrEqual(width - GAP);
    // Bringing a control into view scrolls whatever can scroll, and the ground waits past the edge.
    await ground.evaluate((element) => element.scrollIntoView({ inline: 'end' }));
    expect((await ground.boundingBox())!.x, 'the map does not slide sideways to it').toBeGreaterThanOrEqual(width - GAP);
  });
}

test('the window stays where it is while the talk first slides in beside the map', async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installDesktopRailRuntime(page);
  await openMapOnApp(page, '/en/topology/?guides=off&e2e=1');
  await waitForMapStill(page);
  await page.evaluate(() => {
    const seen = new Set<number>();
    Object.assign(window, { __railLefts: seen });
    const read = () => {
      seen.add(document.querySelector('[data-testid="app-nav-rail"]')!.getBoundingClientRect().left);
      requestAnimationFrame(read);
    };
    read();
  });
  await page.getByTestId(MAP_CHAT_DOOR).click();
  await expect(page.getByRole('complementary', { name: 'Chat' })).toBeVisible();
  await waitForAnimationsDone(page.locator('body'));
  expect(await page.evaluate(() => [...(window as unknown as { __railLefts: Set<number> }).__railLefts]), 'where the rail stood on any frame').toEqual([0]);
});

test('while the map comes, the talk beside the page and the bar at the foot stay in sight', async ({ page }) => {
  await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1440, height: 900, reducedMotion: true });
  await page.getByTestId('app-nav-rail-item-git').click();
  await expect(page.locator('html[data-route-crossfade]')).toHaveCount(0);
  await expect(page.getByTestId('agent-talk-panel')).toBeVisible();
  const met = page.evaluate(() => new Promise<{ isTalk: boolean; isBar: boolean }>((resolve) => {
    const talk = document.querySelector('[data-testid="agent-talk-panel"]')!.getBoundingClientRect();
    const look = () => {
      if (!document.querySelector('[data-testid="map-navigation-wait"]')) return requestAnimationFrame(look);
      const meets = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('[data-testid="map-navigation-wait"]') === null;
      resolve({ isTalk: meets(talk.left + talk.width / 2, talk.top + talk.height / 2), isBar: meets(innerWidth / 2, innerHeight - 8) });
      return undefined;
    };
    look();
  }));
  await page.getByTestId('app-nav-rail-item-map').click();
  expect(await met).toEqual({ isTalk: true, isBar: true });
});
