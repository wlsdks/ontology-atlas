import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';

import { rootFontPx } from '@/shared/ui/tokens/root-font-size';
import type { OpenTerminal } from '@/features/terminal';

import { countBelow } from '../../model/ask/file-lines';
import { coveredRows, rowsKept, takesWholePlace, textHeight } from './cover';

/** In parts of the root's letters: `leading-terminal`, on which the asked text stands. */
const CODE_LINE = 20 / 16;
/** Over the first line of code and under the last one. */
export const CODE_SPACE = 8 / 16;
/** The card reaches this much into the row after its last, which its ground hides with 8 px more. */
const OVER_THE_ROW = 2;

export interface AnswerCover {
  /** `null`: as tall as its content, or as its place lets it be. */
  height: number | null;
  /** Of the asked text. */
  text: number | null;
  isCut: boolean;
  /** How far the terminal moves down: the empty rows at its end make room for the ones the card covers. */
  shift: number;
}

/** The box of the terminal the card stands over. */
const placeOf = (part: HTMLElement | null): HTMLElement | null => part?.closest('[data-work-ask]')?.parentElement ?? null;

export interface AnswerParts {
  text: RefObject<HTMLElement | null>;
  head: RefObject<HTMLElement | null>;
  body: RefObject<HTMLElement | null>;
  foot: RefObject<HTMLElement | null>;
}

/**
 * How far the card reaches down over the terminal, in whole rows of it: the program keeps its size, so nothing it
 * drew moves. `isCode`: the text is cut on a whole row of it, `space` over its first. Without a terminal under it the card takes what its place gives.
 */
export function useAnswerCover(terminal: OpenTerminal | null, { text: textRef, head: headRef, body: bodyRef, foot: footRef }: AnswerParts, isCode: boolean, space: number): AnswerCover | null {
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
    const over = { ...sizes, rowHeight: grid.rowHeight, rows: grid.rows, keep: rowsKept(false) };
    const place = takesWholePlace(over) ? placeOf(headRef.current) : null;
    const rows = place ? grid.rows : coveredRows(over);
    const height = place ? place.clientHeight : rows * grid.rowHeight + OVER_THE_ROW;
    const room = height - sizes.head - sizes.foot;
    const isCut = sizes.body > room;
    const text = !isCut ? sizes.body : isCode ? textHeight(height, sizes.head + space * rootFontPx(), sizes.foot, rootFontPx() * CODE_LINE) + space * rootFontPx() : room;
    const shift = Math.max(0, Math.min(rows, grid.rows - grid.lastRow - 1)) * grid.rowHeight;
    setCover((before) => (before?.height === height && before.text === text && before.isCut === isCut && before.shift === shift ? before : { height, text, isCut, shift }));
  }, [terminal, textRef, headRef, bodyRef, footRef, isCode, space]);
  // What is written in the card changes its size, so each drawing is measured; an equal size draws nothing again.
  useLayoutEffect(measure);
  useLayoutEffect(() => terminal?.onGrid(measure), [terminal, measure]);
  // A plan can turn to its source by itself.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(measure);
    for (const part of [bodyRef.current, terminal ? placeOf(headRef.current) : textRef.current]) if (part) observer.observe(part);
    return () => observer.disconnect();
  }, [measure, bodyRef, headRef, textRef, terminal]);
  return cover;
}

export interface Below {
  px: number;
  gone: number;
  come: number;
}

/** How much of what is asked stands below what is in sight. `drawn` is another where another text came in. */
export function useBelow(box: RefObject<HTMLElement | null>, drawn: string, space: number): Below {
  const [below, setBelow] = useState<Below>({ px: 0, gone: 0, come: 0 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const look = () => {
      const px = Math.max(0, element.scrollHeight - element.clientHeight - element.scrollTop - space * rootFontPx());
      const edge = element.getBoundingClientRect().bottom + 1;
      const under = (change: 'removed' | 'added') => {
        const lines = element.querySelectorAll(`[data-change=${change}]`);
        return countBelow(lines.length, (at) => lines[at]!.getBoundingClientRect().bottom, edge);
      };
      const [gone, come] = [under('removed'), under('added')];
      setBelow((before) => (before.px === px && before.gone === gone && before.come === come ? before : { px, gone, come }));
    };
    // A run can be folded, or a notice come in under it, in a card that keeps its size.
    const observer = new ResizeObserver(look);
    for (const part of [element, ...element.children]) observer.observe(part);
    element.addEventListener('scroll', look, { passive: true });
    look();
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', look);
    };
  }, [box, drawn, space]);
  return below;
}

/** The rows of code below, of which one counts from its first pixel on. */
export const linesBelow = (below: number): number => Math.max(1, Math.ceil((below - 2) / (rootFontPx() * CODE_LINE)));
