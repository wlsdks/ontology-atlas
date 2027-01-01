import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';

import { rootFontPx } from '@/shared/ui/tokens/root-font-size';
import type { OpenTerminal } from '@/features/terminal';
import { coveredRows, rowsKept, textHeight } from '@/widgets/work-monitor';


/** In parts of the root's letters: 14 under the text, and a line of 20. */
const FOOT = 14 / 16;
const LINE = 20 / 16;
/** The terminal's own insets, above and below its rows. */
const INSETS_PX = 40;

export interface Cover {
  height: number;
  text: number;
  /** Nothing of the terminal shows below it. */
  isWhole: boolean;
}

export interface CoverNeeds {
  /** Rows of the terminal that stay. */
  keep: number;
  /** The agent rests and nobody types to it, so a terminal with nothing below the file may go under it whole. */
  mayTakeAll: boolean;
  /** Changes with the opened text alone. */
  reads: unknown;
  /** Changes with what a person writes in it: the edge then goes down for it, and never back up. */
  grows: unknown;
}

/**
 * How far the file reaches down over the terminal. A fold that opens, or a file that changes on disk, moves no edge
 * under the person's eyes. `onCover` hears the rows covered
 * once the terminal has the keyboard.
 */
export function useCover(terminal: OpenTerminal | null, { keep, mayTakeAll, reads, grows }: CoverNeeds, boxRef: RefObject<HTMLElement | null>, bodyRef: RefObject<HTMLElement | null>, onCover: (rows: number) => void): Cover | null {
  const [cover, setCover] = useState<Cover | null>(null);
  const measure = useCallback((isGrowing = false) => {
    const [box, body] = [boxRef.current, bodyRef.current];
    if (!terminal || !box || !body) return;
    const rem = rootFontPx();
    const place = box.parentElement!.clientHeight;
    const grid = terminal.grid();
    const { rowHeight, rows } = grid ?? { rowHeight: LINE * rem, rows: Math.floor((place - INSETS_PX) / (LINE * rem)) };
    const [head, foot] = [box.querySelector('header')!.offsetHeight, FOOT * rem];
    const sizes = { head, body: body.offsetHeight, foot, rowHeight, rows };
    const covered = coveredRows({ ...sizes, keep });
    const whole = box.parentElement!.parentElement!.clientHeight;
    const isWhole = mayTakeAll && grid !== null && grid.lastRow < covered && whole > covered * rowHeight;
    const needed = isWhole ? whole : covered * rowHeight;
    setCover((before) => {
      if (isGrowing && before && before.height >= needed) return before;
      if (before?.height === needed && before.isWhole === isWhole) return before;
      return { height: needed, text: textHeight(needed, head, foot, LINE * rem), isWhole };
    });
    onCover(coveredRows({ ...sizes, keep: rowsKept(true) }));
  }, [terminal, keep, mayTakeAll, boxRef, bodyRef, onCover]);
  useLayoutEffect(() => measure(true), [measure, grows]);
  useLayoutEffect(() => measure(), [measure, reads]);
  useLayoutEffect(() => terminal?.onGrid(() => measure()), [terminal, measure]);
  return terminal ? cover : null;
}
