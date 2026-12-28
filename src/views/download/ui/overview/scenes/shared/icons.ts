import { lineIcon } from '../../../opening/scenes/line-icon';

const on16 = (width: number, ...paths: string[]) => () => lineIcon(paths, { grid: 16, width });

/** The line drawings more than one scene shows; each call draws a new one. */
export const icons = {
  check: on16(1.7, 'M3.5 8.5l3 3 6-7'),
  /** The two answers a question of the app takes. */
  yes: on16(1.8, 'M4.5 8.3l2.3 2.3 4.7-5.2'),
  no: on16(1.5, 'M4.5 4.5l7 7M11.5 4.5l-7 7'),
  down: on16(1.4, 'M4.5 6.5L8 10l3.5-3.5'),
  up: () => lineIcon(['M7 11.5v-9M3.2 6.2L7 2.5l3.8 3.7'], { grid: 14, width: 1.5 }),
};
