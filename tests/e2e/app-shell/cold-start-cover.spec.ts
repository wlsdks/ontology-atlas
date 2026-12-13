import { expect, test, type Page } from '@playwright/test';

import { COLD_START_WAIT_HOLD_MS } from '../../../src/app/providers/cold-start-cover';
import { MOTION } from '../../../src/shared/motion/tokens';

import { installDesktopRailRuntime, NATIVE_LATENCY_MS, releaseDesktopReads, storefrontFiles } from '../desktop-rail-arrival-harness';
import { LARGE_FOLDER_UNREAD_UNTIL_DRAWN, largeFolderFiles } from '../large-folder-fixture';

/*
 * A launch is one surface: the canvas, at most one named wait, then the screen whole. Each frame from the
 * document's start records which layer the person sees at the window's centre, what the boot frame and
 * the launch cover say, and whether the shell under the cover could take focus or speak, until a screen
 * has stood uncovered for a few frames.
 */
type LaunchFrame = {
  t: number;
  layer: 'none' | 'boot' | 'cover' | 'stand-in' | 'screen';
  at: 'door' | 'map' | 'other';
  bootWords: string;
  coverWords: string;
  wait: string | null;
  waitOpacity: number;
  coverOpacity: number;
  coverUp: boolean;
  leaving: boolean;
  liftedBy: string | null;
  reading: string | null;
  shellInert: boolean;
  movingUnderCover: string[];
  speakingOutsideCover: number;
  focusInShell: boolean;
  focused: string;
  door: boolean;
  map: boolean;
};

type TabPress = { coverUp: boolean } | null;

async function recordLaunches(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const target = window as unknown as { __launchFrames: LaunchFrame[]; __launchDone: boolean; __tabPress: TabPress };
    target.__launchFrames = [];
    target.__launchDone = false;
    target.__tabPress = null;
    const words = (element: Element | null) => (element instanceof HTMLElement ? element.innerText.trim() : '');
    const coverIsUp = (cover: Element | null) => cover !== null && !cover.classList.contains('launch-cover-out');
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') target.__tabPress = { coverUp: coverIsUp(document.querySelector('[data-testid="cold-start-cover"]')) };
    }, true);
    let screenFrames = 0;
    const tick = () => {
      const cover = document.querySelector('[data-testid="cold-start-cover"]');
      const top = document.body ? document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) : null;
      // The document itself under the centre: no layer of the app is drawn yet (the dev server styles late).
      const layer: LaunchFrame['layer'] = !top || top === document.documentElement || top === document.body
        ? 'none'
        : top.closest('#boot')
          ? 'boot'
          : top.closest('[data-testid="cold-start-cover"]')
            ? 'cover'
            : top.closest('[data-route-loading], main[aria-busy="true"]')
              ? 'stand-in'
              : 'screen';
      const active = document.activeElement;
      const wait = cover?.querySelector('[data-launch-wait]') ?? null;
      const frame: LaunchFrame = {
        t: performance.now(),
        layer,
        at: top?.closest('main[data-door-step]') ? 'door' : top?.closest('[data-testid="topology-map-surface"]') ? 'map' : 'other',
        bootWords: words(document.getElementById('boot')),
        coverWords: words(cover),
        wait: cover?.getAttribute('data-cold-start-wait') ?? null,
        waitOpacity: wait ? Number(getComputedStyle(wait).opacity) : 0,
        coverOpacity: cover ? Number(getComputedStyle(cover).opacity) : 0,
        coverUp: coverIsUp(cover),
        leaving: cover?.classList.contains('launch-cover-out') ?? false,
        liftedBy: cover?.getAttribute('data-cold-start-lift') ?? null,
        reading: document.querySelector('[data-vault-load-progress]')?.getAttribute('data-vault-load-progress') ?? null,
        shellInert: document.querySelector('[data-app-shell-pane-frame]')?.closest('[inert]') != null,
        movingUnderCover: coverIsUp(cover) ? document.getAnimations().flatMap((motion) => {
          const effect = motion.effect as KeyframeEffect | null;
          const timed = motion instanceof CSSAnimation || motion instanceof CSSTransition;
          const greets = effect?.target?.classList.contains('atlas-moru-greeting');
          if (!timed || greets || !effect?.target?.closest('#root')) return [];
          return Number(effect.getTiming().duration) > 1 ? [motion instanceof CSSAnimation ? motion.animationName : motion.transitionProperty] : [];
        }) : [],
        speakingOutsideCover: [...document.querySelectorAll('[role="status"], [aria-live]')].filter(
          (region) => !cover?.contains(region) && !region.closest('[inert], [aria-hidden="true"]') && (region.textContent ?? '').trim() !== '',
        ).length,
        focusInShell: active !== null && active !== document.body && !cover?.contains(active),
        focused: active instanceof HTMLElement ? `${active.tagName.toLowerCase()}#${active.id}` : '',
        door: document.querySelector('[data-testid="door-pane"]') !== null,
        map: document.querySelector('[data-testid="topology-map-surface"]') !== null,
      };
      target.__launchFrames.push(frame);
      screenFrames = layer === 'screen' && cover === null && (frame.door || frame.map) ? screenFrames + 1 : 0;
      if (screenFrames >= 10 || performance.now() > 20_000) target.__launchDone = true;
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function launchFrames(page: Page): Promise<LaunchFrame[]> {
  await page.waitForFunction(() => (window as unknown as { __launchDone: boolean }).__launchDone);
  return page.evaluate(() => (window as unknown as { __launchFrames: LaunchFrame[] }).__launchFrames);
}

function framesSeeing(frames: LaunchFrame[], layer: LaunchFrame['layer']): number[] {
  return frames.flatMap((frame, index) => (frame.layer === layer ? [index] : []));
}

/** Under the cover the shell takes no focus, says nothing and moves nothing; the cover is the one surface. */
function expectTheCoverIsModal(frames: LaunchFrame[]): void {
  const covered = frames.filter((frame) => frame.coverUp);
  expect(covered.length, 'the cover was never seen up').toBeGreaterThan(0);
  expect(covered.filter((frame) => !frame.shellInert), 'the shell took input under the cover').toEqual([]);
  expect(covered.filter((frame) => frame.speakingOutsideCover > 0), 'a status under the cover spoke beside it').toEqual([]);
  expect(covered.flatMap((frame) => frame.movingUnderCover), 'something moved under the cover, which keeps its layers in memory').toEqual([]);
  expect(covered.filter((frame) => frame.focusInShell), 'focus reached the shell under the cover').toEqual([]);
}

test('a launch with no folder goes from the bare canvas to the door, with no word and no stand-in on the way', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
  await recordLaunches(page);
  await page.goto('/en/?guides=off');
  const frames = await launchFrames(page);
  expect(frames.at(-1)?.door, 'the door never arrived').toBe(true);
  expect(frames.filter((frame) => frame.bootWords !== ''), 'the boot frame named a screen before the restore knew it').toEqual([]);
  expect(frames.filter((frame) => frame.wait === 'shown' || frame.coverWords !== ''), 'the cover named a wait though no folder opens').toEqual([]);
  expect(framesSeeing(frames, 'stand-in'), 'a stand-in reached the window on the way to the door').toEqual([]);
  expect(frames.find((frame) => frame.leaving)?.liftedBy, 'the cover outlasted the door and gave way at its limit').toBe('screen');
  expect(frames.filter((frame) => frame.layer === 'screen' && frame.at !== 'door'), 'the cover lifted onto something other than the door').toEqual([]);
  expectTheCoverIsModal(frames);
  expect(frames.at(-1)?.focused, 'the door did not take the focus the cover held').toBe('main#main');
});

test('a slow relaunch shows one wait, long enough to read, under which the app takes no key, then the map whole', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS, holdReadsUntilReleased: Object.keys(storefrontFiles()) });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await releaseDesktopReads(page);
  await page.getByTestId('topology-map-surface').waitFor();

  // The relaunch reads nothing until the cover has named the wait, so a Tab press lands under it.
  await recordLaunches(page);
  await page.reload();
  await page.locator('[data-cold-start-wait="shown"]').waitFor();
  await page.keyboard.press('Tab');
  await releaseDesktopReads(page);
  const frames = await launchFrames(page);
  const tabPress = await page.evaluate(() => (window as unknown as { __tabPress: TabPress }).__tabPress);

  expect(frames.at(-1)?.map, 'the map never arrived').toBe(true);
  expect(frames.filter((frame) => frame.bootWords !== ''), 'the boot frame named a screen before the restore knew it').toEqual([]);
  expect(framesSeeing(frames, 'stand-in'), 'a stand-in reached the window on the way to the map').toEqual([]);
  expect(frames.find((frame) => frame.leaving)?.liftedBy, 'the cover gave way at its limit').toBe('screen');
  expect(frames.filter((frame) => frame.layer === 'screen' && frame.at !== 'map'), 'the cover lifted onto something other than the map').toEqual([]);

  const shown = frames.findIndex((frame) => frame.wait === 'shown');
  const leaving = frames.findIndex((frame) => frame.leaving);
  expect(shown, 'the cover never named the wait').toBeGreaterThanOrEqual(0);
  expect(frames.slice(shown, leaving).every((frame) => frame.wait === 'shown' && frame.coverWords !== ''), 'the wait went away before the cover lifted').toBe(true);
  expect(frames.filter((frame) => frame.waitOpacity > 0 && frame.coverOpacity < 1), 'the wait dissolved into the arrived screen').toEqual([]);
  // Observed on animation frames, so the lift can read up to one frame early against the timer.
  const heldMs = frames[leaving]!.t - frames[shown]!.t;
  expect(heldMs, 'the wait left before it could be read').toBeGreaterThanOrEqual(MOTION.base.duration * 1000 + COLD_START_WAIT_HOLD_MS - 1000 / 60);

  expect(tabPress, 'Tab was pressed after the cover lifted, so it proved nothing').toEqual({ coverUp: true });
  expectTheCoverIsModal(frames);
  expect(frames.at(-1)?.focused, 'the map did not take the focus the cover held').toBe('main#main');
});

test('relaunching a large folder uncovers its map while the rest is still read', async ({ page }) => {
  await installDesktopRailRuntime(page, largeFolderFiles(), undefined, {
    latency: NATIVE_LATENCY_MS,
    replaceFixture: true,
    holdReadsUntilReleased: LARGE_FOLDER_UNREAD_UNTIL_DRAWN,
  });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await page.getByTestId('topology-map-surface').waitFor();
  await releaseDesktopReads(page);
  await expect(page.locator('[data-vault-load-progress]')).toHaveCount(0);

  // The relaunch holds the same half of the folder again, so its map can only be drawn in part.
  await recordLaunches(page);
  await page.reload();
  const frames = await launchFrames(page);

  expect(frames.find((frame) => frame.leaving)?.liftedBy, 'the cover hid the part-drawn map until its limit').toBe('screen');
  expect(
    frames.filter((frame) => frame.layer === 'screen' && frame.at === 'map' && frame.reading !== null).length,
    'the map stayed covered until the whole folder was read',
  ).toBeGreaterThan(0);
  expect(frames.filter((frame) => frame.bootWords !== ''), 'the boot frame named a screen before the restore knew it').toEqual([]);
  expect(framesSeeing(frames, 'stand-in'), 'a stand-in reached the window on the way to the map').toEqual([]);
  expect(frames.filter((frame) => frame.layer === 'screen' && frame.at !== 'map'), 'the cover lifted onto something other than the map').toEqual([]);
  expect(frames.filter((frame) => frame.waitOpacity > 0 && frame.coverOpacity < 1), 'a wait dissolved into the arrived screen').toEqual([]);
  expectTheCoverIsModal(frames);
  expect(frames.at(-1)?.focused, 'the map did not take the focus the cover held').toBe('main#main');

  await releaseDesktopReads(page);
  await expect(page.locator('[data-vault-load-progress]')).toHaveCount(0);
});
