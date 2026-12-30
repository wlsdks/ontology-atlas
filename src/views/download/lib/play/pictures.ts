import type { Box, Places } from './moments';
import { pictureLocale } from './places';

/** A picture as the page draws it: a whole one, and over it the part in which this one differs. */
export interface Picture {
  file: string;
  over?: { file: string; box: Box };
}

export const pictureFile = (name: string, locale: string): string => `/gateway/overview/${name}.${pictureLocale(locale)}.webp`;

/** Many moments differ in one corner, so the capture keeps only that corner of them. */
export function pictureOf(name: string, { differs }: Pick<Places, 'differs'>, locale: string): Picture {
  const difference = differs[name];
  if (!difference) return { file: pictureFile(name, locale) };
  return { file: pictureFile(difference.from, locale), ...(difference.box && { over: { file: pictureFile(name, locale), box: difference.box } }) };
}

export const isSamePicture = (one: Picture, other: Picture): boolean => one.file === other.file && one.over?.file === other.over?.file;

/** Lengths inside a picture are in its own pixels; `--u` is one of them on the page. */
export const px = (value: number) => `calc(${value} * var(--u))`;
export const placeAt = (x: number, y: number) => `translate(${px(x)}, ${px(y)})`;

/** The background of a piece cut out of `picture`, `across` pixels wide, from the piece's own corner. */
export function cutFrom({ file, over }: Picture, across: number, [x, y]: Box) {
  const url = (name: string) => `url("${name}")`;
  return {
    backgroundImage: [...(over ? [url(over.file)] : []), url(file)].join(', '),
    backgroundSize: [...(over ? [`${px(over.box[2])} ${px(over.box[3])}`] : []), `${px(across)} auto`].join(', '),
    backgroundPosition: [...(over ? [`${px(over.box[0] - x)} ${px(over.box[1] - y)}`] : []), `${px(-x)} ${px(-y)}`].join(', '),
    backgroundRepeat: 'no-repeat',
  };
}
