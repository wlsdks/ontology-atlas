import { END_FROM_CORNER_PX, ENDS_APART_PX, SLIM_LEAST_HEIGHT_PX, STUB_ACROSS_PX, TITLE_LINE_PX } from './measures';
import type { PictureTicket } from './picture-ticket';

export type Form = 'wide' | 'narrow' | 'slim';

/** How wide words are in the type of the page. */
export type Measure = (text: string) => number;

const LEAST_HEIGHT_PX = { wide: { over: 48, open: 76 }, narrow: { over: 78, open: 96 } } as const;
/** Above the title and under the last line. */
const ABOVE_TITLE_PX = { wide: 4, narrow: STUB_ACROSS_PX + 8 } as const;
const UNDER_WORDS_PX = 8;
const STATE_LINE_PX = 22;
/** A ticket goes on as its stub alone only where this much of it is left. */
const GOES_ON_FROM_PX = { over: 12, open: 40 } as const;
/** What stands beside the title on its line. */
const BESIDE_TITLE_PX = { wide: 22, narrow: 18 } as const;

/** A side with `ends` line ends is as high as they need to stand apart. */
const heightForEnds = (ends: number) => (ends === 0 ? 0 : 2 * END_FROM_CORNER_PX + (ends - 1) * ENDS_APART_PX);

export const leastHeight = (form: Form, { isOpen }: Pick<PictureTicket, 'isOpen'>, ends = 0): number =>
  form === 'slim' ? Math.max(SLIM_LEAST_HEIGHT_PX, heightForEnds(ends)) : Math.max(LEAST_HEIGHT_PX[form][isOpen ? 'open' : 'over'], ends > 4 ? heightForEnds(ends) : 0);

/** The lines `title` takes at `widthPx`, broken at its spaces, and within a word that is longer than a line. */
export function titleLines(title: string, widthPx: number, measure: Measure): number {
  const spacePx = measure(' ');
  let lines = 1;
  let filledPx = 0;
  for (const word of title.split(' ')) {
    const wordPx = measure(word);
    if (filledPx > 0 && filledPx + spacePx + wordPx > widthPx) {
      lines += 1;
      filledPx = 0;
    } else if (filledPx > 0) filledPx += spacePx;
    filledPx += wordPx;
    while (filledPx > widthPx) {
      lines += 1;
      filledPx -= widthPx;
    }
  }
  return lines;
}

export interface Paper {
  /** As many lines of the title as fit. */
  titleLines: number;
  /** Under what is written full paper ends, and where the ticket ran on, its stub alone goes on to its whole height. */
  paperPx: number;
}

export function paperOf({ title, isOpen }: Pick<PictureTicket, 'title' | 'isOpen'>, form: Exclude<Form, 'slim'>, size: { widthPx: number; heightPx: number; stubPx: number }, endsAtRight: number, measure: Measure): Paper {
  const stateLinePx = isOpen ? STATE_LINE_PX : 0;
  const titlePx = size.widthPx - BESIDE_TITLE_PX[form] - (form === 'wide' ? size.stubPx : 0);
  const roomPx = size.heightPx - ABOVE_TITLE_PX[form] - (form === 'wide' ? 4 : 0) - stateLinePx;
  const lines = Math.max(1, Math.min(titleLines(title, titlePx, measure), Math.floor(roomPx / TITLE_LINE_PX)));
  const writtenPx = ABOVE_TITLE_PX[form] + lines * TITLE_LINE_PX + (isOpen ? TITLE_LINE_PX : 0) + UNDER_WORDS_PX;
  const paperPx = Math.max(writtenPx, heightForEnds(endsAtRight));
  return { titleLines: lines, paperPx: size.heightPx - paperPx > GOES_ON_FROM_PX[isOpen ? 'open' : 'over'] ? paperPx : size.heightPx };
}
