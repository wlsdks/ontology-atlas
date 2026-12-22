import { Fragment } from 'react';
import { cn } from '@/shared/lib/cn';
import { changedStretches, type ChangedPiece, type ChangedStretch, type ChangedWordsSegment } from './changed-pieces';

export type { ChangedWordsKind, ChangedWordsSegment } from './changed-pieces';

export interface ChangedWordsLabels {
  /** Heard before words that left, e.g. "removed". */
  removed: string;
  /** Heard before words that came, e.g. "added". */
  added: string;
  /** Heard where unchanged words go on right after a change, e.g. "unchanged". */
  kept: string;
}

export interface ChangedWordsProps {
  segments: readonly ChangedWordsSegment[];
  labels: ChangedWordsLabels;
  /** `reading` for the text the reader came for, `body` for the passages around it. */
  size?: 'reading' | 'body';
  className?: string;
}

const SIZE_CLASS = {
  reading: 'text-reading leading-prose',
  body: 'text-body-lg leading-prose',
} as const;

/** The strike and the ground tell the two apart without colour; forced colours drop the ground, so a line returns. */
const REMOVED_CLASS = 'text-[color:var(--color-danger-text)] line-through decoration-1';
const ADDED_CLASS =
  '-mx-px rounded-micro bg-[color:var(--color-success-a20)] box-decoration-clone px-0.75 py-0.5 text-[color:var(--color-text-primary)] no-underline forced-colors:underline';

/** A word for ears only. `aria-label` is not allowed on `del` and `ins`, and a copy must not carry it. */
function Heard({ children }: { children: string }) {
  return <span className="sr-only select-none">{` ${children} `}</span>;
}

/** A lone full stop after a change is not worth announcing. */
const saysSomething = (pieces: readonly ChangedPiece[]) => pieces.some((piece) => /[\p{L}\p{N}]/u.test(piece.text));

function Pieces({ pieces }: { pieces: readonly ChangedPiece[] }) {
  return pieces.map((piece, index) =>
    piece.code
      ? <code key={index} className="font-mono text-body">{piece.text}</code>
      : <Fragment key={index}>{piece.text}</Fragment>,
  );
}

/**
 * Indents and aligned spaces are kept only where the text has them: a preserved space at a line end
 * carries the ground and the strike past the last word.
 */
const spacingClass = (segments: readonly ChangedWordsSegment[]) =>
  segments.some((segment) => /\t| {2}|\n /.test(segment.text)) ? 'whitespace-pre-wrap' : 'whitespace-pre-line';

function Stretch({ stretch, labels, first }: { stretch: ChangedStretch; labels: ChangedWordsLabels; first: boolean }) {
  const { kind, pieces } = stretch;
  if (pieces.length === 0) return null;
  if (kind === 'removed') return <del className={REMOVED_CLASS}><Heard>{labels.removed}</Heard><Pieces pieces={pieces} /></del>;
  if (kind === 'added') return <ins className={ADDED_CLASS}><Heard>{labels.added}</Heard><Pieces pieces={pieces} /></ins>;
  return <>{!first && saysSomething(pieces) ? <Heard>{labels.kept}</Heard> : null}<Pieces pieces={pieces} /></>;
}

/**
 * One passage with its changed words in place: what left is struck through, what came stands on a
 * ground, and text in backquotes is drawn as code. Line breaks in the text are kept. `relative`
 * holds the spoken words here, or they would lengthen a scroller further up.
 */
export function ChangedWords({ segments, labels, size = 'body', className }: ChangedWordsProps) {
  const stretches = changedStretches(segments);
  return (
    <p className={cn('relative break-words text-[color:var(--color-text-secondary)]', spacingClass(segments), SIZE_CLASS[size], className)}>
      {stretches.map((stretch, index) => (
        <Fragment key={index}>
          {stretch.before === 'line' ? <br /> : stretch.before === 'gap' ? ' ' : null}
          {stretch.lead}
          <Stretch stretch={stretch} labels={labels} first={index === 0} />
          {stretch.trail}
        </Fragment>
      ))}
    </p>
  );
}
