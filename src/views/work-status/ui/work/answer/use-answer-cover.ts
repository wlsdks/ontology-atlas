import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';

import { rootFontPx } from '@/shared/ui/tokens/root-font-size';
import type { OpenTerminal } from '@/features/terminal';

import { coveredRows, rowsKept, textHeight } from '../file/cover';

/** In parts of the root's letters: `leading-terminal`, on which the asked text stands. */
const CODE_LINE = 20 / 16;
/** Under the last line of what is asked. */
const END_SPACE = 12 / 16;

export interface AnswerCover {
  /** `null`: as tall as its content, or as its place lets it be. */
  height: number | null;
  /** Of the asked text. */
  text: number | null;
  isCut: boolean;
  /** How far the terminal moves down: the empty rows at its end make room for the ones the card covers. */
  shift: number;
}

export interface AnswerParts {
  text: RefObject<HTMLElement | null>;
  head: RefObject<HTMLElement | null>;
  body: RefObject<HTMLElement | null>;
  foot: RefObject<HTMLElement | null>;
}

/**
 * How far the card reaches down over the terminal, in whole rows of it: the program keeps its size, so nothing it
 * drew moves. `isCode`: the text is cut on a whole row of it. Without a terminal under it the card takes what its place gives.
 */
export function useAnswerCover(terminal: OpenTerminal | null, { text: textRef, head: headRef, body: bodyRef, foot: footRef }: AnswerParts, isCode: boolean): AnswerCover | null {
  const [cover, setCover] = useState<AnswerCover | null>(null);
  const measure = useCallback(() => {
    if (!terminal) {
      const text = textRef.current;
      const isCut = text !== null && text.scrollHeight > text.clientHeight + 1;
      return setCover((before) => (before?.isCut === isCut ? before : { height: null, text: null, isCut, shift: 0 }));
    }
    const grid = terminal.grid();
    if (!grid || !headRef.current || !bodyRef.current || !footRef.current) return;
    const sizes = { head: headRef.current.offsetHeight, body: bodyRef.current.offsetHeight, foot: footRef.current.offsetHeight };
    const rows = coveredRows({ ...sizes, rowHeight: grid.rowHeight, rows: grid.rows, keep: rowsKept(false) });
    const height = rows * grid.rowHeight;
    const room = height - sizes.head - sizes.foot;
    const isCut = sizes.body > room;
    const text = !isCut ? sizes.body : isCode ? textHeight(height, sizes.head, sizes.foot, rootFontPx() * CODE_LINE) : room;
    const shift = Math.max(0, Math.min(rows, grid.rows - grid.lastRow - 1)) * grid.rowHeight;
    setCover((before) => (before?.height === height && before.text === text && before.isCut === isCut && before.shift === shift ? before : { height, text, isCut, shift }));
  }, [terminal, textRef, headRef, bodyRef, footRef, isCode]);
  // What is written in the card changes its size, so each drawing is measured; an equal size draws nothing again.
  useLayoutEffect(measure);
  useLayoutEffect(() => terminal?.onGrid(measure), [terminal, measure]);
  // A plan can turn to its source by itself.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(measure);
    for (const part of [bodyRef.current, terminal ? null : textRef.current]) if (part) observer.observe(part);
    return () => observer.disconnect();
  }, [measure, bodyRef, textRef, terminal]);
  return cover;
}

/** How many pixels of what is asked stand below what is in sight. */
export function useBelow(box: RefObject<HTMLElement | null>, drawn: unknown): number {
  const [below, setBelow] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const look = () => setBelow(Math.max(0, element.scrollHeight - element.clientHeight - element.scrollTop - END_SPACE * rootFontPx()));
    element.addEventListener('scroll', look, { passive: true });
    look();
    return () => element.removeEventListener('scroll', look);
  }, [box, drawn]);
  return below;
}

/** The rows of code below, of which one counts from its first pixel on. */
export const linesBelow = (below: number): number => Math.max(1, Math.ceil((below - 2) / (rootFontPx() * CODE_LINE)));
