import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { lineForms, PIECE_GAP, pieceHeights, strokesPath } from '../model/code-strokes';

export interface CodePiece {
  key: string;
  lines: number;
  shapes: readonly number[];
  /** The code of the changes that are not told here. */
  isRest?: boolean;
}

interface Measured {
  code: number;
  join: number;
  /** The top and the foot of each row, by its key. */
  rows: ReadonlyMap<string, readonly [number, number]>;
  /** The height of the words while no row is open: the code stays as it is when one opens. */
  rest: number;
  /** The height of each row while it is closed, by its key. */
  closed: ReadonlyMap<string, number>;
}

const INSET = 8;
const CORNER = 5;
/** A piece beside its closed row, at most. */
const TALLEST_BY_ROW = 1.5;
const STROKES = { step: 2.2, thickest: 2.4 };

/** What a row of the words gives the drawing: its place, and by `data-beside-face` how tall it is while closed. */
export const besideRow = (key: string, isOpen: boolean) => ({ 'data-beside': key, 'data-beside-open': isOpen || undefined });

/** The code of a part in one column, each piece of it running into the row that says why it was written. */
export function CodeBesideWords({ pieces, pointed, onPoint, children }: { pieces: readonly CodePiece[]; pointed: string | null; onPoint: (key: string | null) => void; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  // The frame is at least as tall as the code, so its own height would answer with what was drawn before.
  const words = useRef<HTMLDivElement>(null);
  const closed = useRef(new Map<string, number>());
  const [measured, setMeasured] = useState<Measured | null>(null);

  useLayoutEffect(() => {
    const box = frame.current;
    const told = words.current;
    if (!box || !told) return undefined;
    const measure = () => {
      const style = getComputedStyle(box);
      const code = Number.parseFloat(style.getPropertyValue('--wiki-code-w')) || 0;
      const join = Number.parseFloat(style.getPropertyValue('--wiki-join-w')) || 0;
      const { top } = box.getBoundingClientRect();
      const rows = new Map<string, readonly [number, number]>();
      let grown = 0;
      for (const row of told.querySelectorAll<HTMLElement>('[data-beside]')) {
        const key = row.dataset.beside!;
        const at = row.getBoundingClientRect();
        rows.set(key, [at.top - top, at.bottom - top]);
        if (row.dataset.besideOpen === undefined && !row.querySelector('[data-state="closed"] > *')) closed.current.set(key, at.height);
        grown += at.height - (closed.current.get(key) ?? Math.min(at.height, UNSEEN_ROW));
      }
      setMeasured({ code, join, rows, rest: told.getBoundingClientRect().height - grown, closed: new Map(closed.current) });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    watch.observe(told);
    for (const row of told.querySelectorAll('[data-beside]')) watch.observe(row);
    return () => watch.disconnect();
  }, [pieces]);

  const drawn = useMemo(() => {
    if (!measured) return [];
    const most = pieces.map(({ key, isRest }) => (isRest ? Infinity : TALLEST_BY_ROW * (measured.closed.get(key) ?? UNSEEN_ROW)));
    const heights = pieceHeights(pieces.map(({ lines }) => lines), measured.rest, most);
    let top = 0;
    return pieces.map((piece, at) => {
      const height = heights[at] ?? 0;
      const from = top;
      top += height + PIECE_GAP;
      return { ...piece, top: from, height };
    });
  }, [pieces, measured]);
  const foot = drawn.at(-1);

  return (
    <div
      ref={frame}
      className="relative"
      style={{ minHeight: foot ? foot.top + foot.height : undefined }}
      onPointerLeave={() => onPoint(null)}
      onPointerOver={(event) => onPoint((event.target as Element).closest<HTMLElement>('[data-beside]')?.dataset.beside ?? null)}
    >
      {measured ? (
        <svg aria-hidden data-testid="wiki-code" className="absolute left-0 top-0 h-full overflow-visible" width={measured.code + measured.join}>
          {drawn.map((piece) => (
            <Piece key={piece.key} piece={piece} measured={measured} isPointed={piece.key === pointed} />
          ))}
        </svg>
      ) : null}
      <div ref={words} className="ml-[calc(var(--wiki-code-w)+var(--wiki-join-w))]">{children}</div>
    </div>
  );
}

/** A row that was open when it arrived: about three lines of words and a title. */
const UNSEEN_ROW = 116;

function Piece({ piece, measured, isPointed }: { piece: CodePiece & { top: number; height: number }; measured: Measured; isPointed: boolean }) {
  const { code, join, rows } = measured;
  const { top, height, shapes, isRest = false } = piece;
  const strokes = useMemo(() => strokesPath(lineForms(shapes), { ...STROKES, left: INSET, width: code - 2 * INSET, height: Math.max(1, height - 4) }), [shapes, code, height]);
  const row = rows.get(piece.key);
  const foot = top + height;
  const corner = Math.min(CORNER, height / 2);
  const middle = code + join / 2;
  const end = code + join;
  const right = row ? `H${code}C${middle} ${top} ${middle} ${row[0]} ${end} ${row[0]}V${row[1]}C${middle} ${row[1]} ${middle} ${foot} ${code} ${foot}` : `H${code}V${foot}`;
  return (
    <g data-beside={row ? piece.key : undefined}>
      <path
        d={`M${corner} ${top}${right}H${corner}Q0 ${foot} 0 ${foot - corner}V${top + corner}Q0 ${top} ${corner} ${top}Z`}
        className={cn(
          'transition-[fill] duration-[var(--motion-fast)]',
          isPointed ? 'fill-[color:var(--color-overlay-3)]' : isRest ? 'fill-[color:var(--color-overlay-1)]' : 'fill-[color:var(--color-overlay-2)]',
        )}
      />
      <path
        d={strokes}
        transform={`translate(0 ${top + 2})`}
        className={cn('transition-[fill,opacity] duration-[var(--motion-base)]', isRest ? 'fill-[color:var(--color-text-quaternary)] opacity-[var(--opacity-stepped-back)]' : 'fill-[color:var(--color-text-secondary)]')}
      />
    </g>
  );
}
