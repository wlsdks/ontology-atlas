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
}

/**
 * How far the file reaches down over the terminal. `reads` changes with the opened text alone, so a fold that
 * opens, or a file that changes on disk, moves no edge under the person's eyes. `onCover` hears the rows covered
 * once the terminal has the keyboard.
 */
export function useCover(terminal: OpenTerminal | null, keep: number, reads: unknown, boxRef: RefObject<HTMLElement | null>, bodyRef: RefObject<HTMLElement | null>, onCover: (rows: number) => void): Cover | null {
  const [cover, setCover] = useState<Cover | null>(null);
  const measure = useCallback(() => {
    const [box, body] = [boxRef.current, bodyRef.current];
    if (!terminal || !box || !body) return;
    const rem = rootFontPx();
    const place = box.parentElement!.clientHeight;
    const { rowHeight, rows } = terminal.grid() ?? { rowHeight: LINE * rem, rows: Math.floor((place - INSETS_PX) / (LINE * rem)) };
    const [head, foot] = [box.querySelector('header')!.offsetHeight, FOOT * rem];
    const sizes = { head, body: body.offsetHeight, foot, rowHeight, rows };
    const height = coveredRows({ ...sizes, keep }) * rowHeight;
    setCover((before) => (before?.height === height ? before : { height, text: textHeight(height, head, foot, LINE * rem) }));
    onCover(coveredRows({ ...sizes, keep: rowsKept(true) }));
  }, [terminal, keep, boxRef, bodyRef, onCover]);
  useLayoutEffect(measure, [measure, reads]);
  useLayoutEffect(() => terminal?.onGrid(measure), [terminal, measure]);
  return terminal ? cover : null;
}
