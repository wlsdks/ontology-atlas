import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';

/** The screencast may hand over the frame on screen when it starts; anything past it was painted. */
const FRAMES_ALLOWED_AT_REST = 1;

test("the door's example map comes to rest and paints nothing once its motion ends", async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  await page.goto('/en/?guides=off');
  const scene = page.getByTestId('door-scene');
  await expect(scene).toBeVisible();
  // The picture builds, the light walks once, then every animation on the stage has ended.
  await expect
    .poll(() => scene.evaluate((element) => element.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length))
    .toBe(0);

  const cdp = await page.context().newCDPSession(page);
  let painted = 0;
  cdp.on('Page.screencastFrame', (frame) => {
    painted += 1;
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 10, maxWidth: 320, maxHeight: 200, everyNthFrame: 1 });
  // measurement window: a door at rest produces no compositor frame in this second.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1000)));
  await cdp.send('Page.stopScreencast');
  expect(painted, 'frames painted by a door at rest').toBeLessThanOrEqual(FRAMES_ALLOWED_AT_REST);
});
