import { COMES } from './light';
import type { Box } from './moments';
import { cutFrom, placeAt, px, type Picture } from './pictures';
import styles from './glass.module.css';

/** How a picture's terminal is written over the one before: line by line, and up when the text runs out of room. */
export interface Writing {
  /** The terminal's text in the picture, from the top of its first line. */
  box: Box;
  /** The height of a line. */
  line: number;
  /** The top of the first new line, where it stands in the picture before. */
  from: number;
  /** By how many lines the text has moved up in this picture. */
  scrolls: number;
}

const LINE_MS = 58;
const AROUND_MS = 200;

const piece = (box: Box, at: readonly [number, number], look: Partial<CSSStyleDeclaration>) => {
  const made = document.createElement('i');
  Object.assign(made.style, { width: px(box[2]), height: px(box[3]), transform: placeAt(...at) }, look);
  return made;
};

/**
 * Stands over `before` and turns into `after`: what is around the terminal fades, its text never does,
 * for two texts in one place cannot be read. The caller puts `layer` in the glass and takes it out.
 */
export function writeOver(before: Picture, after: Picture, { box, line, from, scrolls }: Writing, size: readonly [number, number]) {
  const [x, y, width, height] = box;
  const climb = scrolls * line;
  const layer = document.createElement('div');
  layer.className = styles.writing!;
  const whole: Box = [0, 0, ...size];
  const around = piece(whole, [0, 0], cutFrom(after, size[0], whole));
  const solid = 'linear-gradient(#000 0 0)';
  around.style.mask = `${solid} ${px(x)} ${px(y)} / ${px(width)} ${px(height)} no-repeat exclude, ${solid}`;
  const text = piece(box, [x, y], { overflow: 'hidden' });
  const strip = piece(box, [0, 0], {});
  const written = piece(box, [0, climb], cutFrom(after, size[0], box));
  strip.append(piece(box, [0, 0], cutFrom(before, size[0], box)), written);
  text.append(strip);
  layer.append(around, text);

  /** In the new picture's own lines. */
  const first = Math.round((from - climb - y) / line);
  const lines = Math.ceil(height / line) - first;
  const unwritten = (count: number) => `inset(0 0 ${px(Math.max(0, height - (first + count) * line))} 0)`;
  const play = () => [
    around.animate([{ opacity: 0 }, { opacity: 1 }], { duration: AROUND_MS, easing: COMES }),
    written.animate([{ clipPath: unwritten(0) }, { clipPath: unwritten(lines) }], { duration: lines * LINE_MS, easing: `steps(${lines})`, fill: 'both' }),
    ...(climb > 0 ? [strip.animate([{ transform: placeAt(0, 0) }, { transform: placeAt(0, -climb) }], { duration: scrolls * 2 * LINE_MS, easing: `steps(${scrolls})`, fill: 'both' })] : []),
  ];
  return { layer, play };
}
