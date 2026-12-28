import { between } from '../../../lib/scene/easing';
import type { Scene, SceneText } from '../../../lib/scene/scene';
import { element, show } from '../../opening/scenes/element';
import { icons } from '../scenes/shared/icons';
import { layOnStage } from '../scenes/shared/pieces';
import type { Tile } from '../scenes/shared/tile';
import styles from './tile-stage.module.css';

/** What the nine tiles are drawn with. */

/** Stops one tile's own drawing needs: what it puts on its board, and that board at `t` seconds. */
export interface TileDrawing {
  /** The length of the play in seconds. */
  readonly lasts: number;
  readonly content: readonly Node[];
  draw(t: number): void;
}

/**
 * A tile laid out once on a board 400 px wide, centred and drawn smaller on a narrower stage, so every
 * width shows the same picture. `ground` colours the whole stage behind it.
 */
export function tile(name: string, drawing: (text: SceneText) => TileDrawing, ground?: string): Tile {
  return {
    name,
    mount(stage, { text }): Scene {
      const { lasts, content, draw } = drawing(text);
      const frame = element('div', `${styles.frame} ${ground ?? ''}`);
      stage.append(frame);
      layOnStage(frame, styles.board, [], ...content);
      return { total: lasts * 1000, ignoresPointer: true, draw: (ms) => draw(ms / 1000) };
    },
  };
}

export const panel = (...content: (Node | string)[]) => element('div', styles.panel, ...content);

/** A panel's first line: its name, a figure beside it, and what stands at the right end. */
export const heading = (name: string, ...beside: (Node | string)[]) => element('p', styles.heading, element('b', undefined, name), ' ', ...beside);

export const quiet = (...content: (Node | string)[]) => element('span', styles.quiet, ...content);

export const smallButton = (label: string, className?: string) => element('span', `${styles.button} ${className ?? ''}`, label);

/** The app's own tick in a round or square of paper. */
export const tick = (className?: string) => element('i', `${styles.tick} ${className ?? ''}`, icons.yes());

/** Two states of one place, laid over each other, so neither moves what stands beside them. */
export const swap = (before: HTMLElement, after: HTMLElement, className?: string) => element('span', `${styles.swap} ${className ?? ''}`, before, after);

/** Shows `after` in the place of `before` between two instants, never both at once. */
export function swapAt(t: number, at: number, before: HTMLElement, after: HTMLElement) {
  show(before, 1 - between(t, at, at + 0.14));
  show(after, between(t, at + 0.14, at + 0.32));
}

/** A line through words, drawn from their start. */
export const strike = (className?: string) => element('i', `${styles.strike} ${className ?? ''}`);
