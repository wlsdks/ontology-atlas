import { between, easeInOut, easeOut, mix } from '../scene/easing';
import { poseOf, type Beat, type Form } from './scenes';

/** The menu bar's panel in points of the Mac: where its parts stand is what `pnpm walk` tells of it. */
export const PANEL = {
  size: [420, 559],
  allow: [18, 149, 80, 28],
  answer: [8, 8, 404, 179],
  works: [8, 195, 404, 28],
} as const satisfies Record<string, readonly number[]>;

/** Under the bar, with the panel under its mark; a phone has no room beside it. */
export const panelStage = (form: Form): { size: readonly [number, number]; panel: readonly [number, number] } =>
  form === 'wide' ? { size: [900, 628], panel: [240, 46] } : { size: [420, 612], panel: [0, 46] };

const MARK_Y = 17;
/** The app's window closes; somebody waits; the mark is pressed; the command is allowed; one more works. */
const CLOSES_AT = 0.06;
const ASKS_AT = 0.1;
export const OPENS_AT = 0.24;
const PRESSED_AT = 0.62;
const BEATS: readonly Beat[] = [
  { piece: 'answer', from: PRESSED_AT + 0.05, to: PRESSED_AT + 0.16, way: 'right' },
  { piece: 'works', from: PRESSED_AT + 0.18, to: PRESSED_AT + 0.28, way: 'right' },
];
/** Where nothing is half way: the open window, the question, the press to come, the answer. */
export const MENU_BAR_RESTS: readonly number[] = [0, OPENS_AT + 0.16, PRESSED_AT - 0.04, PRESSED_AT + 0.16, PRESSED_AT + 0.28, 1];

export interface MenuBarPose {
  /** How much of the app's window is still there. */
  window: number;
  asks: number;
  /** The mark jumps a little as somebody begins to wait. */
  markScale: number;
  opened: number;
  pressed: number;
  pieces: readonly { piece: string; pose: ReturnType<typeof poseOf> }[];
  pointer: { x: number; y: number; opacity: number; scale: number };
}

const press = (at: number, when: number) => 1 - Math.abs(between(at, when - 0.03, when + 0.03) * 2 - 1);

export function menuBarAt(at: number, form: Form): MenuBarPose {
  const { size: [width, height], panel: [left, top] } = panelStage(form);
  const [allowX, allowY, allowWidth, allowHeight] = PANEL.allow;
  const mark = [width / 2, MARK_Y + 4] as const;
  const allow = [left + allowX + allowWidth * 0.62, top + allowY + allowHeight * 0.6] as const;
  const comes = easeInOut(between(at, ASKS_AT + 0.02, OPENS_AT - 0.03));
  const goes = easeInOut(between(at, OPENS_AT + 0.16, PRESSED_AT - 0.06));
  const from = [width / 2 + 90, 150] as const;
  const [x, y] = [0, 1].map((axis) => mix(mix(from[axis]!, mark[axis]!, comes), allow[axis]!, goes)) as [number, number];
  return {
    window: 1 - easeInOut(between(at, CLOSES_AT, OPENS_AT)),
    asks: between(at, ASKS_AT, ASKS_AT + 0.01) * (1 - between(at, PRESSED_AT + 0.15, PRESSED_AT + 0.16)),
    markScale: 1 + 0.45 * Math.sin(Math.PI * between(at, ASKS_AT, ASKS_AT + 0.08)),
    opened: easeOut(between(at, OPENS_AT, OPENS_AT + 0.14)),
    pressed: press(at, PRESSED_AT),
    pieces: BEATS.map((beat) => ({ piece: beat.piece, pose: poseOf(beat, at) })),
    pointer: { x: x / width, y: y / height, opacity: between(at, ASKS_AT, ASKS_AT + 0.06) * (1 - between(at, 0.86, 0.94)), scale: 1 - 0.14 * Math.max(press(at, OPENS_AT), press(at, PRESSED_AT)) },
  };
}
