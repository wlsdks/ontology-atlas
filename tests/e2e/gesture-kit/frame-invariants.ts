/**
 * What must hold on every frame of a gesture. Each rule is pure, takes a recording and returns one
 * line per broken frame, so `gesture-kit.spec.ts` proves each can fail without a browser.
 */

import type { GestureFrame } from "./frame-recorder";
import { FRAME_MS, REST_STEP, type GestureRecording } from "./gesture-stage";
import type { HandGain, HandGains } from "./hand-gains";
import { axisChange, MAP_AXES, type MapAxis } from "./map-pose";

/** `--map-hysteresis-px` is 7: past it a pressed hand is dragging, so a map that has not moved is stuck. */
const DRAG_STARTS_BY_PX = 7;

/** A release speed is read over 80 ms (`--map-camera-release-velocity-window-ms`), five frames. */
const RELEASE_WINDOW_FRAMES = Math.ceil(80 / FRAME_MS);

/** A tenth of a pixel: thinner than any stroke the map draws. */
const DRAWN_TOLERANCE_PX = 0.1;

type Tolerance = Partial<Record<MapAxis, number>>;

const gainEntries = (gains: HandGains) => Object.entries(gains) as [MapAxis, HandGain][];
const toleranceOf = (axis: MapAxis, tolerance: Tolerance = {}) => tolerance[axis] ?? REST_STEP[axis];
const stepAt = (frames: readonly GestureFrame[], index: number, axis: MapAxis) =>
  index === 0 ? 0 : axisChange(frames[index - 1]!.pose, frames[index]!.pose, axis);
const handTravel = (frame: GestureFrame, hand: HandGain["hand"]) =>
  hand === "x" ? frame.input.travelX : hand === "y" ? frame.input.travelY : Math.abs(frame.input.wheel);

function describe(frames: readonly GestureFrame[], index: number, text: string): string {
  return `frame ${index} (${Math.round(frames[index]!.atMs - frames[0]!.atMs)} ms): ${text}`;
}

const figure = (value: number) => Number(value.toPrecision(4)).toString();

/** Enough to see the shape of a fault; one that lasts a whole coast would bury the rules after it. */
const SHOWN_FRAMES = 4;

function shorten(problems: string[]): string[] {
  const hidden = problems.length - SHOWN_FRAMES;
  return hidden > 1 ? [...problems.slice(0, SHOWN_FRAMES), `and ${hidden} more like the last`] : problems;
}

/** The frame the hand let go in, or the frame after the last when it never did. */
function releaseIndex(frames: readonly GestureFrame[]): number {
  const index = frames.findIndex((frame) => frame.input.touched && !frame.input.held);
  return index === -1 ? frames.length : index;
}

/**
 * Hand travel as the map may spend it: a press moves nothing until it becomes a drag, and then all
 * of it arrives at once, in the first frame any of the gained axes moves.
 */
function handPerFrame(frames: readonly GestureFrame[], gains: HandGains) {
  const entries = gainEntries(gains);
  const started = frames.findIndex((frame, index) => frame.input.touched && entries.some(([axis]) => Math.abs(stepAt(frames, index, axis)) > REST_STEP[axis]));
  const zero = { x: 0, y: 0, wheel: 0, travelX: 0, travelY: 0 };
  let waiting = { ...zero };
  const spendable = frames.map((frame, index) => {
    const total = {
      x: waiting.x + frame.input.x,
      y: waiting.y + frame.input.y,
      wheel: frame.input.wheel,
      travelX: waiting.travelX + frame.input.travelX,
      travelY: waiting.travelY + frame.input.travelY,
    };
    if (frame.input.touched && (started === -1 || index < started)) {
      waiting = { ...total, wheel: 0 };
      return { ...zero, wheel: total.wheel };
    }
    waiting = { ...zero };
    return total;
  });
  return { spendable, started };
}

/** A NaN or infinite camera blanks the canvas and never recovers. */
export function everyValueFinite({ frames }: GestureRecording): string[] {
  return shorten(frames.flatMap((frame, index) => {
    const broken = [
      ...MAP_AXES.filter((axis) => !Number.isFinite(frame.pose[axis])),
      ...Object.entries(frame.pose.nodes).filter(([, at]) => !at.every(Number.isFinite)).map(([id]) => id),
    ];
    return broken.length > 0 ? [describe(frames, index, `not a finite number: ${broken.join(", ")}`)] : [];
  }));
}

/**
 * While held, every step is the hand's own travel times the gain, neither more nor less. A map that
 * spreads one report over `spreadFrames` frames may owe that much, and never more than it was given.
 */
export function followsHand({ frames }: GestureRecording, gains: HandGains, options: { spreadFrames?: number; tolerance?: Tolerance } = {}): string[] {
  const { spreadFrames = 0, tolerance } = options;
  const { spendable, started } = handPerFrame(frames, gains);
  const held = frames.slice(0, releaseIndex(frames));
  const problems: string[] = [];
  const hands = new Set(gainEntries(gains).map(([, { hand }]) => hand));
  const askedBefore = (end: number) => Math.hypot(...[...hands].map((hand) => held.slice(0, end).reduce((sum, frame) => sum + frame.input[hand], 0)));
  if (started === -1) {
    const asked = askedBefore(held.length);
    return asked > DRAG_STARTS_BY_PX ? [`the hand went ${figure(asked)} px and the map never moved`] : [];
  }
  if (askedBefore(started) > DRAG_STARTS_BY_PX) {
    problems.push(describe(frames, started, `the map moved only after the hand went ${figure(askedBefore(started))} px`));
  }
  for (const [axis, { hand, perPx }] of gainEntries(gains)) {
    const slack = toleranceOf(axis, tolerance);
    let owed = 0;
    for (let index = started; index < held.length; index += 1) {
      owed += spendable[index]![hand] * perPx;
      const step = stepAt(frames, index, axis);
      const beyond = step < Math.min(0, owed) - slack || step > Math.max(0, owed) + slack;
      const asked = owed;
      owed -= step;
      const recent = spreadFrames === 0 ? [] : spendable.slice(Math.max(0, index - spreadFrames + 1), index + 1);
      const mayOwe = recent.reduce((sum, input) => sum + Math.abs(input[hand] * perPx), 0);
      if (beyond || Math.abs(owed) > mayOwe + slack) {
        problems.push(describe(frames, index, `${axis} stepped ${figure(step)} where the hand asked for ${figure(asked)}`));
        owed = 0;
      }
    }
  }
  return shorten(problems);
}

/** No step is larger than the hand's travel of that frame times the gain, whatever a wall or an ease does to it. */
export function stepsWithinInput({ frames }: GestureRecording, gains: HandGains, options: { spreadFrames?: number } = {}): string[] {
  const { spreadFrames = 0 } = options;
  const { spendable } = handPerFrame(frames, gains);
  const last = releaseIndex(frames);
  return shorten(gainEntries(gains).flatMap(([axis, { hand, perPx }]) =>
    frames.flatMap((frame, index) => {
      if (index === 0 || index >= last) return [];
      const travel = spendable
        .slice(Math.max(0, index - spreadFrames), index + 1)
        .reduce((sum, input) => sum + (hand === "wheel" ? Math.abs(input.wheel) : hand === "x" ? input.travelX : input.travelY), 0);
      const allowed = travel * Math.abs(perPx) + REST_STEP[axis];
      const step = Math.abs(stepAt(frames, index, axis));
      return step > allowed ? [describe(frames, index, `${axis} stepped ${figure(step)}, more than the ${figure(allowed)} the hand gave`)] : [];
    }),
  ));
}

/** Before the hand arrives, and while it rests pressed, the map rests too. `easeFrames` is how long an answer to input may last. */
export function stillWithoutInput({ frames }: GestureRecording, options: { easeFrames?: number } = {}): string[] {
  const { easeFrames = 0 } = options;
  const last = releaseIndex(frames);
  const moved = (frame: GestureFrame) => handTravel(frame, "x") + handTravel(frame, "y") + handTravel(frame, "wheel") > 0;
  return shorten(frames.slice(0, last).flatMap((_, index) => {
    if (index === 0 || frames.slice(Math.max(0, index - easeFrames), index + 1).some(moved)) return [];
    return MAP_AXES
      .filter((axis) => Math.abs(stepAt(frames, index, axis)) > REST_STEP[axis])
      .map((axis) => describe(frames, index, `${axis} moved ${figure(stepAt(frames, index, axis))} with no input`));
  }));
}

/** The axes this gesture does not own stay where they were, from the first frame to the last. */
export function holdsStill({ frames }: GestureRecording, axes: readonly MapAxis[], tolerance?: Tolerance): string[] {
  return axes.flatMap((axis) => {
    const worst = frames.map((frame) => axisChange(frames[0]!.pose, frame.pose, axis)).map(Math.abs);
    const index = worst.findIndex((change) => change > toleranceOf(axis, tolerance));
    return index === -1 ? [] : [describe(frames, index, `${axis} left its place, by ${figure(Math.max(...worst))} at the worst`)];
  });
}

/** Letting go adds at most one step of the speed the hand had, so nothing lurches as the button lifts. */
export function noJumpAtRelease({ frames }: GestureRecording, gains: HandGains, tolerance?: Tolerance): string[] {
  const last = releaseIndex(frames);
  if (last >= frames.length) return ["the recording holds no release"];
  const { spendable } = handPerFrame(frames, gains);
  return gainEntries(gains).flatMap(([axis, { hand, perPx }]) => {
    const asked = (index: number) => spendable[index]![hand] * perPx;
    const window = frames.slice(0, last + 1).map((_, index) => index).slice(-RELEASE_WINDOW_FRAMES - 1);
    const fastest = Math.max(...window.map((index) => Math.abs(asked(index))));
    const owed = window.reduce((sum, index) => sum + asked(index) - (index < last ? stepAt(frames, index, axis) : 0), 0);
    return [last, last + 1].flatMap((index) => {
      if (index >= frames.length) return [];
      const own = stepAt(frames, index, axis) - (index === last ? owed : 0);
      const allowed = fastest + toleranceOf(axis, tolerance) * 2;
      return Math.abs(own) > allowed
        ? [describe(frames, index, `${axis} jumped ${figure(own)} as the hand let go; its fastest step was ${figure(fastest)}`)]
        : [];
    });
  });
}

/** Once free, each step is no larger than the one before and none turns back: friction, not a spring that swings. */
export function coastOnlySlows({ frames }: GestureRecording, gains: HandGains, tolerance?: Tolerance): string[] {
  const last = releaseIndex(frames);
  const { spendable } = handPerFrame(frames, gains);
  return shorten(gainEntries(gains).flatMap(([axis, { hand, perPx }]) => {
    const slack = toleranceOf(axis, tolerance);
    const thrown = Math.sign(
      spendable.slice(Math.max(0, last - RELEASE_WINDOW_FRAMES), last + 1).reduce((sum, input) => sum + input[hand] * perPx, 0),
    );
    return frames.flatMap((_, index) => {
      if (index <= last) return [];
      const step = stepAt(frames, index, axis);
      if (step * thrown < -slack) return [describe(frames, index, `${axis} turned back by ${figure(step)} while coasting`)];
      const before = stepAt(frames, index - 1, axis);
      return index > last + 1 && Math.abs(step) > Math.abs(before) + slack
        ? [describe(frames, index, `${axis} sped up from ${figure(before)} to ${figure(step)} while coasting`)]
        : [];
    });
  }));
}

/** A coast must end: a map that never rests keeps the processor awake and moves under the next press. */
export function settlesWithin(recording: GestureRecording, frames: number): string[] {
  const { settledAfterFrames } = recording;
  if (settledAfterFrames === null) return ["the map never came to rest"];
  return settledAfterFrames > frames ? [`the map came to rest after ${settledAfterFrames} frames, more than ${frames}`] : [];
}

/** What a press began it finishes: the frames where the pointer passes a boundary move like the frame before them. */
export function noJumpAtBoundary(
  { frames }: GestureRecording,
  gains: HandGains,
  isInside: (pointer: { x: number; y: number }) => boolean,
): string[] {
  const inside = frames.map((frame) => isInside({ x: frame.input.pointerX, y: frame.input.pointerY }));
  const crossing = frames.findIndex((frame, index) => index > 0 && frame.input.held && frames[index - 1]!.input.held && inside[index] !== inside[index - 1]);
  if (crossing === -1) return ["the pressed pointer never crossed the boundary, so nothing was checked"];
  return gainEntries(gains).flatMap(([axis, { hand }]) => {
    const perPixel = (index: number) => {
      const travel = frames[index]!.input[hand];
      return Math.abs(travel) < 1 ? null : stepAt(frames, index, axis) / travel;
    };
    const before = perPixel(crossing - 1);
    if (before === null) return [];
    return [crossing, crossing + 1].flatMap((index) => {
      const now = index < frames.length ? perPixel(index) : null;
      return now !== null && Math.abs(now - before) > REST_STEP[axis]
        ? [describe(frames, index, `${axis} went ${figure(now)} per pixel across the boundary and ${figure(before)} before it`)]
        : [];
    });
  });
}

/** Moving the camera moves the drawing and nothing in it: every drawn concept goes exactly as far as the ground. */
export function conceptsRideTheCamera({ frames }: GestureRecording): string[] {
  return shorten(frames.flatMap((frame, index) => {
    if (index === 0) return [];
    const before = frames[index - 1]!.pose;
    const dx = stepAt(frames, index, "x");
    const dy = stepAt(frames, index, "y");
    const strays = Object.entries(frame.pose.nodes).filter(([id, [x, y]]) => {
      const was = before.nodes[id];
      return was !== undefined && Math.hypot(x - was[0] + dx, y - was[1] + dy) > DRAWN_TOLERANCE_PX;
    });
    return strays.length > 0 ? [describe(frames, index, `${strays.length} concepts moved on the ground, ${strays[0]![0]} first`)] : [];
  }));
}
