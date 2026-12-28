import { between, easeInOut, mix } from '../../../../lib/scene/easing';
import { travelling } from '../shared/pieces';
import styles from './teach.module.css';

/** How long the answer flies, in seconds. */
export const TRAVELS = 0.62;
/** The letter in front is written this large; the ones behind and the person's field smaller. */
export const FRONT_SIZE = 31;
export const BEHIND_SIZE = 16.5;
export const TYPED_SIZE = 18;

interface Stop {
  x: number;
  y: number;
  /** The size of its letters there. */
  size: number;
}

/** The answer on its way to a letter. It grows a little on the way, as a thing coming nearer does. */
export function answerFlight(answer: string) {
  const root = travelling(answer, styles.flying);
  return {
    root,
    /**
     * Draws the flight `since` seconds after it left; true once it has landed. One that leaves from
     * the middle of a letter appears only at the share `clearAt` of its way, clear of the words there.
     */
    draw(since: number, from: Stop, to: Stop, clearAt = 0): boolean {
      const share = easeInOut(between(since, 0, TRAVELS));
      const landed = share >= 1;
      root.style.opacity = since < 0 || landed ? '0' : clearAt ? between(share, clearAt, clearAt + 0.2).toFixed(3) : '1';
      const size = (mix(from.size, to.size, share) / FRONT_SIZE) * (1 + 0.12 * Math.sin(Math.PI * share));
      root.style.transform = `translate(${mix(from.x, to.x, share).toFixed(2)}px, ${mix(from.y, to.y, share).toFixed(2)}px) scale(${size.toFixed(4)})`;
      return landed;
    },
  };
}
