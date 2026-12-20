import type { Page } from "@playwright/test";

import { countWheels, installFrameRecorder, readFrame, waitForWheel, type GestureFrame } from "./frame-recorder";
import { openGestureInput } from "./gesture-input";
import type { GestureTrace } from "./gesture-trace";
import { axisChange, MAP_AXES, type MapAxis, type MapPose, type PoseReader } from "./map-pose";

/** Playwright's page clock runs animation frames 16 ms apart. */
export const FRAME_MS = 16;

/** Frames recorded before the first event, where nothing may move. */
const LEAD_FRAMES = 3;

/** Matches `waitForMapStill`: a value that stays for eight frames has stopped, not paused at a turn. */
const STILL_FRAMES = 8;

/** Four seconds: more than twice the longest coast measured (80 frames), so only a map that never rests reaches it. */
const GIVE_UP_FRAMES = 250;

/** A hang detector for `drawUntil`, in real time: the answer it waits for is not on the page's clock. */
const ANSWER_LIMIT_MS = 15_000;

/** A step smaller than this draws the same picture: a twentieth of a pixel, at the map's outer edge for angles and zoom. */
export const REST_STEP: Readonly<Record<MapAxis, number>> = { x: 0.05, y: 0.05, scale: 1e-4, yaw: 1e-4, pitch: 1e-4 };

/** One gesture, frame by frame. `frames[0]` is the still map before it. */
export interface GestureRecording {
  frames: readonly GestureFrame[];
  /** Index of the first frame after the last event; the map is on its own from here. */
  handsOffIndex: number;
  /** Frames the map kept moving on its own, or `null` if it never came to rest. */
  settledAfterFrames: number | null;
}

/** Reads what the pose does not hold, such as the names drawn, after each drawn frame. */
export type EachFrame = () => Promise<void>;

export interface GestureStage {
  page: Page;
  play: (trace: GestureTrace, eachFrame?: EachFrame) => Promise<GestureRecording>;
  /** Records the frames that follow something other than a pointer or wheel trace, such as a key or a pinch. */
  record: (act: () => Promise<unknown>) => Promise<GestureRecording>;
  /** Draws and records frames until `done`, for an answer that arrives in real time, such as a saved file, while the hand rests. */
  drawUntil: (what: string, done: () => Promise<boolean>) => Promise<GestureRecording>;
  /** One event outside a recording, then one frame: for hovering a point to read what it offers. */
  hover: (x: number, y: number) => Promise<void>;
}

/**
 * Stops the page's clock and hands it to the stage, so every frame is drawn on request and a run
 * repeats to the last digit. Call `page.clock.install()` before the first `goto` and arrive at a
 * still map first. A map wait (`settle.ts`) counts only the frames this clock draws: resume it first.
 */
export async function takeMapStage(page: Page, readPose: PoseReader): Promise<GestureStage> {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  const now = await page.evaluate(() => performance.now());
  await page.clock.runFor(FRAME_MS - (now % FRAME_MS));
  await installFrameRecorder(page);
  const input = await openGestureInput(page);

  const nextFrame = async () => {
    await page.clock.runFor(FRAME_MS);
    return readFrame(page, readPose);
  };
  const lead = async () => recordLead(await readFrame(page, readPose), nextFrame);
  const settle = (frames: GestureFrame[], eachFrame?: EachFrame) => recordUntilRest(frames, nextFrame, eachFrame);

  return {
    page,
    play: async (trace, eachFrame) => {
      const frames = await lead();
      let elapsedMs = 0;
      let nextEvent = 0;
      while (nextEvent < trace.length) {
        const frameEndMs = elapsedMs + FRAME_MS;
        for (; nextEvent < trace.length && trace[nextEvent]!.atMs < frameEndMs; nextEvent += 1) {
          const event = trace[nextEvent]!;
          if (event.atMs > elapsedMs) await page.clock.runFor(event.atMs - elapsedMs);
          elapsedMs = Math.max(elapsedMs, event.atMs);
          const wheels = event.kind === "wheel" ? await countWheels(page) : 0;
          await input.send(event);
          if (event.kind === "wheel") await waitForWheel(page, wheels + 1);
        }
        await page.clock.runFor(frameEndMs - elapsedMs);
        elapsedMs = frameEndMs;
        frames.push(await readFrame(page, readPose));
        await eachFrame?.();
      }
      return settle(frames, eachFrame);
    },
    drawUntil: async (what, done) => {
      const frames = await lead();
      const giveUpAt = Date.now() + ANSWER_LIMIT_MS;
      while (!(await done())) {
        if (Date.now() > giveUpAt) throw new Error(`${frames.length} frames were drawn and still not: ${what}`);
        frames.push(await nextFrame());
      }
      return { frames, handsOffIndex: frames.length, settledAfterFrames: 0 };
    },
    record: async (act) => {
      const frames = await lead();
      await act();
      frames.push(await nextFrame());
      return settle(frames);
    },
    hover: async (x, y) => {
      await input.send({ atMs: 0, kind: "move", x, y });
      await nextFrame();
    },
  };
}

type NextFrame = () => Promise<GestureFrame>;

/** The still frames before the first event. */
export async function recordLead(first: GestureFrame, nextFrame: NextFrame): Promise<GestureFrame[]> {
  const frames = [first];
  while (frames.length < LEAD_FRAMES) frames.push(await nextFrame());
  return frames;
}

/** Goes on recording after the last event until the map rests. */
export async function recordUntilRest(frames: GestureFrame[], nextFrame: NextFrame, eachFrame?: EachFrame): Promise<GestureRecording> {
  const handsOffIndex = frames.length;
  let stillFrames = 0;
  while (stillFrames < STILL_FRAMES && frames.length - handsOffIndex < GIVE_UP_FRAMES) {
    const before = frames.at(-1)!;
    const after = await nextFrame();
    frames.push(after);
    await eachFrame?.();
    stillFrames = isRest(before.pose, after.pose) ? stillFrames + 1 : 0;
  }
  return { frames, handsOffIndex, settledAfterFrames: stillFrames < STILL_FRAMES ? null : frames.length - handsOffIndex - STILL_FRAMES };
}

/** Recordings made one after another, as the one gesture they are. */
export function joinRecordings(parts: readonly GestureRecording[]): GestureRecording {
  const last = parts.at(-1)!;
  const before = parts.slice(0, -1).reduce((sum, part) => sum + part.frames.length, 0);
  return { ...last, frames: parts.flatMap((part) => part.frames), handsOffIndex: before + last.handsOffIndex };
}

function isRest(before: MapPose, after: MapPose): boolean {
  return MAP_AXES.every((axis) => Math.abs(axisChange(before, after, axis)) <= REST_STEP[axis]);
}
