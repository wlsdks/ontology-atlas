import { FAR_ARROW_FROM_WORDS_PX, FAR_ROW_PX, TAB_PITCH_PX, TEAR_PX, TEXT_FROM_EDGE_PX } from './measures';
import type { Measure } from './paper';
import { byNewest, type Beyond, type Join, type PictureTicket } from './picture-ticket';

/** The other end of a join without a line. */
export interface FarEnd {
  number: string;
  lines: number;
}

/** What is written under a later ticket, and over an earlier one; the most lines first. */
export interface FarEnds {
  out: ReadonlyMap<PictureTicket, readonly FarEnd[]>;
  into: ReadonlyMap<PictureTicket, readonly FarEnd[]>;
}

export const NO_FAR_ENDS: FarEnds = { out: new Map(), into: new Map() };

/** The numbers of `joins` at those of their ends that have a title, and of what is joined to a ticket outside of the picture. O(n log n). */
export function farEndsOf(joins: readonly Join[], beyond: readonly Beyond[], hasTitle: (ticket: PictureTicket) => boolean): FarEnds {
  const ends = { out: new Map<PictureTicket, FarEnd[]>(), into: new Map<PictureTicket, FarEnd[]>() };
  const add = (side: 'out' | 'into', ticket: PictureTicket, end: FarEnd) => {
    if (hasTitle(ticket)) ends[side].set(ticket, [...(ends[side].get(ticket) ?? []), end]);
  };
  for (const { later, earlier, lines } of joins) {
    add('out', later, { number: earlier.number, lines });
    add('into', earlier, { number: later.number, lines });
  }
  for (const { ticket, side, number, lines } of beyond) add(side, ticket, { number, lines });
  for (const side of [ends.out, ends.into]) for (const row of side.values()) row.sort((one, other) => other.lines - one.lines || byNewest(one.number, other.number));
  return ends;
}

/** So many tabs at most hang beside a row of numbers. */
const MOST_TABS_BESIDE = 4;
const AFTER_TABS_PX = 5;
/** What a label can be wider than it was measured. */
const SPARE_PX = 2;
const ARROW_FROM_RIGHT_PX = { wide: 16, narrow: 11 } as const;
const BESIDE_A_LINE_PX = 16;
const STRIP_BESIDE_PX = 12;

/** Where an arrow stands that points straight down, from the ticket's left. */
export const downArrowX = (width: number, form: 'wide' | 'narrow'): number => width - ARROW_FROM_RIGHT_PX[form];

export interface FarRowAsked {
  side: 'out' | 'into';
  ends: readonly FarEnd[];
  /** One that must not hide behind the count of the others. */
  first: string | null;
  form: 'wide' | 'narrow';
  width: number;
  stubPx: number;
  isWhole: boolean;
  /** Its stub goes on beside the row. */
  runsOn: boolean;
  tabs: number;
  /** A line drops straight down at this edge. */
  hasLine: boolean;
  /** Of a label. */
  measure: Measure;
}

export interface FarRow {
  shown: readonly FarEnd[];
  more: number;
  /** From the ticket's left: where the arrow stands, and where the words end and begin. */
  arrowX: number;
  wordsEndX: number;
  wordsX: number;
  /** As many tabs as leave room for the words. */
  mostTabs: number;
}

/** As many numbers as fit on one line beside the arrow, at least one, and how many more there are. O(ends²) for the few there are. */
export function farRow({ side, ends, first, form, width, stubPx, isWhole, runsOn, tabs, hasLine, measure }: FarRowAsked): FarRow {
  const arrowX = downArrowX(width, form) - (hasLine ? BESIDE_A_LINE_PX : 0);
  const wordsEndX = arrowX - FAR_ARROW_FROM_WORDS_PX;
  const ordered = first === null ? ends : ends.toSorted((one, other) => Number(other.number === first) - Number(one.number === first));
  const wordsPx = (count: number) => measure(farRowWords(ordered.slice(0, count), ends.length - count)) + SPARE_PX;
  const textX = tabsX(form, stubPx, isWhole);
  const hasTabs = side === 'out' && tabs > 0;
  const tabsEndX = (count: number) => textX + count * TAB_PITCH_PX + (count < tabs ? 2 + measure(`+${tabs - count}`) : 0) + AFTER_TABS_PX;
  let mostTabs = Math.min(tabs, MOST_TABS_BESIDE);
  while (hasTabs && mostTabs > 0 && tabsEndX(mostTabs) + wordsPx(1) > wordsEndX) mostTabs -= 1;
  const fromX = Math.max(TEXT_FROM_EDGE_PX, hasTabs ? tabsEndX(mostTabs) : 0, side === 'out' && runsOn ? (form === 'wide' ? stubPx : STRIP_BESIDE_PX) + AFTER_TABS_PX : 0);
  let count = ordered.length;
  while (count > 1 && fromX + wordsPx(count) > wordsEndX) count -= 1;
  return { shown: ordered.slice(0, count), more: ordered.length - count, arrowX, wordsEndX, wordsX: wordsEndX - wordsPx(count), mostTabs };
}

export const farRowWords = (shown: readonly FarEnd[], more: number): string => shown.map(({ number }) => number).join(', ') + (more > 0 ? ` +${more}` : '');

/** Under the title, where the first tab hangs. */
export const tabsX = (form: 'wide' | 'narrow', stubPx: number, isWhole: boolean): number => (form === 'wide' ? stubPx + (isWhole ? 0 : TEAR_PX) : 0) + TEXT_FROM_EDGE_PX;

/** The top of the words of a row, from the top of its ticket. */
export const farRowTop = (side: 'out' | 'into', paperPx: number): number => (side === 'out' ? paperPx + 1 : 1 - FAR_ROW_PX);
