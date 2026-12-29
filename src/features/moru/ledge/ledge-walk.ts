import { MOTION_EASE } from '@/shared/motion/tokens';

import { createCellPlayer } from '../lib/cell-player';
import { HELD_CELL, type CellRun, type FigureCell } from '../model/figure-clips';
import { REST_RUN, type RestMove } from '../model/rest-life';
import { LEDGE_SLIDE_MS, SLIDE_CURVE, SLIDE_LANDING, SLIDE_RUN, walkMs } from './ledge-pace';

const RESTING = HELD_CELL.resting;
const READING: FigureCell = { clip: 'monitor-read', cell: 9 };
const READ_RUN: CellRun = { clip: 'monitor-read', from: 0, to: 23 };
/** A read of the year gives up within half a minute; after that he only looks at it. */
const READ_ROUNDS = 8;

const TURN_LEFT: CellRun = { clip: 'galumph-left', from: 3, to: 4 };
const STROKES: CellRun = { clip: 'galumph-left', from: 5, to: 18 };
const TURN_BACK: CellRun = { clip: 'galumph-left', from: 19, to: 22 };
/** Longer than any one walk, so that a new week the same way goes on with the strokes he is in. */
const STROKE_ROUNDS = 8;

const WALK_CURVE = `cubic-bezier(${MOTION_EASE.join(', ')})`;
const at = (x: number) => `translateX(${x}px)`;

type Heading = 'left' | 'right';

export interface LedgeWalk {
  /** Is there at once, at rest. */
  stand(x: number): void;
  /** Reads there; `isStill` holds one cell of it. */
  read(x: number, isStill: boolean): void;
  /** From where he is drawn now, whatever he was doing. */
  walkTo(x: number): void;
  slide(from: number, to: number, onEnd: () => void): void;
  /** Ends a way he is on; one who already stands goes on with what he does. */
  settle(x: number): void;
  rest(move: RestMove): void;
  stop(): void;
}

/**
 * Moves `mover` along a ledge by `transform` alone. `figure` is the one-cell window, mirrored for a
 * walk to the right, and `strip` its sheet; React must write the style of none of them.
 */
export function createLedgeWalk({ mover, figure, strip }: Record<'mover' | 'figure' | 'strip', HTMLElement>): LedgeWalk {
  const player = createCellPlayer(strip, 64);
  let x = 0;
  let way: { heading: Heading | null; moving: Animation } | null = null;

  const face = (heading: Heading | null) => {
    figure.style.transform = heading === 'right' ? 'scaleX(-1)' : '';
  };
  const drawnX = () => (way ? new DOMMatrixReadOnly(getComputedStyle(mover).transform).m41 : x);
  const leaveTheWay = () => {
    if (!way) return;
    way.moving.onfinish = null;
    way.moving.cancel();
    way = null;
  };
  const placeAt = (next: number) => {
    leaveTheWay();
    x = Math.round(next);
    mover.style.transform = at(x);
  };
  const travel = (from: number, to: number, { heading, duration, easing, onEnd }: { heading: Heading | null; duration: number; easing: string; onEnd: () => void }) => {
    placeAt(to);
    const moving = mover.animate([{ transform: at(from) }, { transform: at(x) }], { duration, easing });
    way = { heading, moving };
    moving.onfinish = () => {
      way = null;
      onEnd();
    };
  };
  const stand = (next: number) => {
    placeAt(next);
    face(null);
    player.hold(RESTING);
  };
  const cannotMove = () => document.visibilityState === 'hidden' || typeof mover.animate !== 'function';

  return {
    stand,
    read(next, isStill) {
      placeAt(next);
      face(null);
      if (isStill) player.hold(READING);
      else player.play(Array.from({ length: READ_ROUNDS }, () => READ_RUN), READING);
    },
    walkTo(next) {
      if (cannotMove()) return stand(next);
      const from = drawnX();
      const goal = Math.round(next);
      if (way && goal === x) return;
      if (Math.abs(goal - from) < 1) return stand(goal);
      const heading: Heading = goal < from ? 'left' : 'right';
      const goesOn = way?.heading === heading && player.isPlaying;
      travel(from, goal, {
        heading,
        duration: walkMs(goal - from),
        easing: WALK_CURVE,
        onEnd: () => {
          face(null);
          player.play(heading === 'left' ? [TURN_BACK] : [], RESTING);
        },
      });
      if (goesOn) return;
      face(heading);
      const strokes = Array.from({ length: STROKE_ROUNDS }, () => STROKES);
      player.play(heading === 'left' ? [TURN_LEFT, ...strokes] : strokes, { clip: 'galumph-left', cell: STROKES.from });
    },
    slide(from, to, onEnd) {
      if (cannotMove()) {
        stand(to);
        return onEnd();
      }
      face(null);
      player.play([SLIDE_RUN], { clip: 'glide', cell: SLIDE_RUN.to });
      travel(from, to, {
        heading: null,
        duration: LEDGE_SLIDE_MS,
        easing: SLIDE_CURVE,
        onEnd: () => {
          player.play([SLIDE_LANDING], RESTING);
          onEnd();
        },
      });
    },
    settle(next) {
      if (way || Math.round(next) !== x) stand(next);
    },
    rest(move) {
      const { run, held } = REST_RUN[move];
      if (!way) player.play([run], held);
    },
    stop() {
      leaveTheWay();
      player.stop();
    },
  };
}
