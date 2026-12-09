import { expect, test, type Page } from '@playwright/test';

import { COLD_START_WAIT_HOLD_MS } from '../../../src/app/providers/cold-start-cover';
import { MOTION } from '../../../src/shared/motion/tokens';

import { installDesktopRailRuntime, releaseDesktopReads, storefrontFiles } from '../desktop-rail-arrival-harness';

/*
 * A launch is one surface: the canvas, at most one named wait, then the screen whole. Each frame from the
 * document's start records which layer the person sees at the window's centre and what words the boot
 * frame and the launch cover carry, until a screen has stood uncovered for a few frames.
 */
type LaunchFrame = {
  t: number;
  layer: 'none' | 'boot' | 'cover' | 'stand-in' | 'screen';
  bootWords: string;
  coverWords: string;
  wait: string | null;
  waitOpacity: number;
  coverOpacity: number;
  leaving: boolean;
  door: boolean;
  map: boolean;
};

async function recordLaunches(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const target = window as unknown as { __launchFrames: LaunchFrame[]; __launchDone: boolean };
    target.__launchFrames = [];
    target.__launchDone = false;
    const words = (element: Element | null) => (element instanceof HTMLElement ? element.innerText.trim() : '');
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
      const frame: LaunchFrame = {
        t: performance.now(),
        layer,
        bootWords: words(document.getElementById('boot')),
        coverWords: words(cover),
        wait: cover?.getAttribute('data-cold-start-wait') ?? null,
        waitOpacity: Number(cover?.querySelector('[data-launch-wait]') ? getComputedStyle(cover.querySelector('[data-launch-wait]')!).opacity : 0),
        coverOpacity: cover ? Number(getComputedStyle(cover).opacity) : 0,
        leaving: cover?.classList.contains('launch-cover-out') ?? false,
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

test('a launch with no folder goes from the bare canvas to the door, with no word and no stand-in on the way', async ({ page }) => {
  await installDesktopRailRuntime(page);
  await recordLaunches(page);
  await page.goto('/en/?guides=off');
  const frames = await launchFrames(page);
  expect(frames.at(-1)?.door, 'the door never arrived').toBe(true);
  expect(frames.filter((frame) => frame.bootWords !== ''), 'the boot frame named a screen before the restore knew it').toEqual([]);
  expect(frames.filter((frame) => frame.wait === 'shown' || frame.coverWords !== ''), 'the cover named a wait though no folder opens').toEqual([]);
  expect(framesSeeing(frames, 'stand-in'), 'a stand-in reached the window on the way to the door').toEqual([]);
});

test('a launch that reopens a folder shows one wait, long enough to read, then the map whole', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { holdReadsUntilReleased: Object.keys(storefrontFiles()) });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await releaseDesktopReads(page);
  await page.getByTestId('topology-map-surface').waitFor();

  // The reload reads the remembered folder; its reads wait until the cover has named the wait.
  await recordLaunches(page);
  await page.reload();
  await page.waitForFunction(() =>
    document.querySelector('[data-cold-start-wait="shown"]') !== null ||
    (window as unknown as { __launchFrames: LaunchFrame[] }).__launchFrames.some((frame) => frame.layer === 'stand-in'),
  );
  await releaseDesktopReads(page);
  const frames = await launchFrames(page);

  expect(frames.at(-1)?.map, 'the map never arrived').toBe(true);
  expect(frames.filter((frame) => frame.bootWords !== ''), 'the boot frame named a screen before the restore knew it').toEqual([]);
  expect(framesSeeing(frames, 'stand-in'), 'a stand-in reached the window on the way to the map').toEqual([]);
  const shown = frames.findIndex((frame) => frame.wait === 'shown');
  const leaving = frames.findIndex((frame) => frame.leaving);
  expect(shown, 'the cover never named the wait').toBeGreaterThanOrEqual(0);
  expect(frames.slice(shown, leaving).every((frame) => frame.wait === 'shown' && frame.coverWords !== ''), 'the wait went away before the cover lifted').toBe(true);
  // Observed on animation frames, so the lift can read up to one frame early against the timer.
  expect(frames.filter((frame) => frame.waitOpacity > 0 && frame.coverOpacity < 1), 'the wait dissolved into the arrived screen').toEqual([]);
  const heldMs = frames[leaving]!.t - frames[shown]!.t;
  expect(heldMs, 'the wait left before it could be read').toBeGreaterThanOrEqual(MOTION.base.duration * 1000 + COLD_START_WAIT_HOLD_MS - 1000 / 60);
});
