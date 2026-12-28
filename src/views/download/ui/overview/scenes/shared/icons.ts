import { element } from '../../../opening/scenes/element';
import { lineIcon, SVG } from '../../../opening/scenes/line-icon';
import styles from './shared.module.css';

const on16 = (width: number, ...paths: string[]) => () => lineIcon(paths, { grid: 16, width });

/** The line drawings more than one scene shows; each call draws a new one. */
export const icons = {
  plus: on16(1.5, 'M8 3.5v9M3.5 8h9'),
  check: on16(1.7, 'M3.5 8.5l3 3 6-7'),
  /** The two answers a question of the app takes. */
  yes: on16(1.8, 'M4.5 8.3l2.3 2.3 4.7-5.2'),
  no: on16(1.5, 'M4.5 4.5l7 7M11.5 4.5l-7 7'),
  down: on16(1.4, 'M4.5 6.5L8 10l3.5-3.5'),
  branch: on16(1.3, 'M2.8 12a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0-3.4 0', 'M10.3 4a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0-3.4 0', 'M4.5 10.3V3.5M10.3 4H8a3.5 3.5 0 0 0-3.5 3.5'),
  up: () => lineIcon(['M7 11.5v-9M3.2 6.2L7 2.5l3.8 3.7'], { grid: 14, width: 1.5 }),
};

const DISC = (left: number) => `M${left} 8a6 6 0 1 0 12 0a6 6 0 1 0-12 0`;

/** The app's mark for two tasks that changed one part: two discs, and where they meet filled. */
export function overlapMark(): SVGSVGElement {
  const mark = lineIcon([DISC(1.4), DISC(8.6)], { grid: 22, width: 1.5 }, styles.overlap);
  mark.setAttribute('viewBox', '0 0 22 16');
  const met = document.createElementNS(SVG, 'path');
  met.setAttribute('d', 'M11 3.4a6 6 0 0 1 0 9.2a6 6 0 0 1 0-9.2z');
  met.setAttribute('fill', 'currentColor');
  met.setAttribute('stroke', 'none');
  mark.prepend(met);
  return mark;
}

/** The pointer that shows where a scene presses. */
export function hand(): HTMLElement {
  const arrow = lineIcon(['M2 1.6v17.2l4.5-4.1 2.9 6.7 3-1.3-2.9-6.6h6.1z'], { grid: 24, width: 1.3 });
  arrow.setAttribute('viewBox', '0 0 20 24');
  const pointer = element('div', styles.hand, arrow);
  pointer.setAttribute('aria-hidden', 'true');
  return pointer;
}
