import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';

import { rootFontPx } from '@/shared/ui/tokens/root-font-size';
import type { OpenTerminal } from '@/widgets/terminal';

import { coveredRows, rowsKept, textHeight } from '../file/cover';

/** In parts of the root's letters. */
const CODE_LINE = 18 / 16;
const CHANGED_LINE = 22 / 16;

export interface AnswerCover {
  height: number;
  /** Of the asked text. */
  text: number;
  isCut: boolean;
  /** How far the terminal moves down, so that a young session's last rows stand under the card. */
  shift: number;
}

export interface AnswerParts {
  head: RefObject<HTMLElement | null>;
  body: RefObject<HTMLElement | null>;
  foot: RefObject<HTMLElement | null>;
}

/**
 * How far the card reaches down over the terminal, in whole rows of it: the program keeps its size, so nothing it
 * drew moves. `line` is the kind of row the text is cut on; `null` for a text that is no code.
 */
export function useAnswerCover(terminal: OpenTerminal, { head, body, foot }: AnswerParts, line: 'code' | 'change' | null): AnswerCover | null {
  const [cover, setCover] = useState<AnswerCover | null>(null);
  const measure = useCallback(() => {
    const grid = terminal.grid();
    if (!grid || !head.current || !body.current || !foot.current) return;
    const sizes = { head: head.current.offsetHeight, body: body.current.offsetHeight, foot: foot.current.offsetHeight };
    const rows = coveredRows({ ...sizes, rowHeight: grid.rowHeight, rows: grid.rows, keep: rowsKept(false) });
    const height = rows * grid.rowHeight;
    const room = height - sizes.head - sizes.foot;
    const isCut = sizes.body > room;
    const lineHeight = rootFontPx() * (line === 'change' ? CHANGED_LINE : CODE_LINE);
    const text = !isCut ? sizes.body : line === null ? room : textHeight(height, sizes.head, sizes.foot, lineHeight);
    const shift = Math.max(0, Math.min(rows, grid.rows - grid.cursorRow - 1)) * grid.rowHeight;
    setCover((before) => (before?.height === height && before.text === text && before.isCut === isCut && before.shift === shift ? before : { height, text, isCut, shift }));
  }, [terminal, head, body, foot, line]);
  // What is written in the card changes its size, so each drawing is measured; an equal size draws nothing again.
  useLayoutEffect(measure);
  useLayoutEffect(() => terminal.onGrid(measure), [terminal, measure]);
  return cover;
}

/** How many pixels of `box` stand below what is in sight. */
export function useBelow(box: RefObject<HTMLElement | null>, drawn: unknown): number {
  const [below, setBelow] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const look = () => setBelow(Math.max(0, element.scrollHeight - element.clientHeight - element.scrollTop));
    element.addEventListener('scroll', look, { passive: true });
    look();
    return () => element.removeEventListener('scroll', look);
  }, [box, drawn]);
  return below;
}

/** The rows of code below, of which one counts from its first pixel on. */
export const linesBelow = (below: number, line: 'code' | 'change'): number => Math.max(1, Math.ceil((below - 2) / (rootFontPx() * (line === 'change' ? CHANGED_LINE : CODE_LINE))));
