import { useMemo, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import type { ChangedLine } from '../changed-lines/changed-lines';
import { linesBetween } from '../changed-lines/lines-between';

/** Drawn at once inside a conversation; the file itself is a press away. */
/** More lines than this are not drawn here. */
export const MOST_LINES = 200;

/** A step's own text on the ground of its body. */
const STEP_LINES_CLASS = 'px-3 pb-2.5 font-mono text-code leading-code [font-variant-ligatures:none]';

const SIGN: Record<ChangedLine['kind'], string> = { same: '', gap: '⋯', added: '+', removed: '−' };

function LeftOut({ children }: { children: ReactNode }) {
  return <p className="pt-1 font-sans text-label leading-label text-[color:var(--color-text-tertiary)]">{children}</p>;
}

/** Less than this in common, and a line is another line. */
const LEAST_COMMON = 1 / 3;

/** The words of `now` that `before` has not: what is left after the beginning and the end they share, at word edges. */
export function newWordsOf(before: string, now: string): ChangedLine['pieces'] {
  const wordsOf = (text: string): string[] => text.match(/\s+|[\p{L}\p{N}_]+|./gu) ?? [];
  const [old, next] = [wordsOf(before), wordsOf(now)];
  const most = Math.min(old.length, next.length);
  let start = 0;
  while (start < most && old[start] === next[start]) start += 1;
  let end = 0;
  while (end < most - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end += 1;
  const [first, middle, last] = [next.slice(0, start).join(''), next.slice(start, next.length - end).join(''), next.slice(next.length - end).join('')];
  if (first.length + last.length < now.length * LEAST_COMMON) return [{ text: now, marked: false }];
  return [{ text: first, marked: false }, { text: middle, marked: true }, { text: last, marked: false }].filter(({ text }) => text !== '');
}

const textOf = ({ pieces }: ChangedLine) => pieces.map(({ text }) => text).join('');

/** Each added line beside the removed one in the same place of the run before it. */
function withMarks(lines: readonly ChangedLine[]): ChangedLine[] {
  let removed: string[] = [];
  let added = 0;
  return lines.map((line) => {
    if (line.kind === 'removed') {
      if (added > 0) removed = [];
      added = 0;
      removed.push(textOf(line));
      return line;
    }
    if (line.kind !== 'added') {
      removed = [];
      added = 0;
      return line;
    }
    const before = removed[added];
    added += 1;
    return before === undefined ? line : { ...line, pieces: newWordsOf(before, textOf(line)) };
  });
}

/** What a change took out and put in, the new lines in the brighter ink; only the words that differ carry colour. */
export function StepChange({ before, after, labels, more = () => null }: {
  before: string | null;
  after: string;
  labels: { added: string; removed: string };
  /** Says how many lines are left out. */
  more?: (count: number) => ReactNode;
}) {
  const lines = useMemo(() => withMarks(linesBetween({ before, after })), [before, after]);
  const left = lines.length - MOST_LINES;
  return (
    <div data-testid="step-change" className={STEP_LINES_CLASS}>
      {lines.slice(0, MOST_LINES).map(({ kind, pieces }, at) => (
        <p key={at} data-line={kind} className={cn('grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2 py-px', kind === 'added' ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>
          <span aria-hidden className={cn('select-none', kind === 'added' && 'text-[color:var(--color-status-success)]')}>{SIGN[kind]}</span>
          <span className="whitespace-pre-wrap wrap-anywhere">
            {kind === 'added' || kind === 'removed' ? <span className="sr-only">{labels[kind]} </span> : null}
            {pieces.map(({ text, marked }, piece) => (marked && kind === 'added' ? <mark key={piece} className="rounded-micro bg-[color:var(--color-success-a20)] text-inherit">{text}</mark> : text))}
          </span>
        </p>
      ))}
      {left > 0 ? <LeftOut>{more(left)}</LeftOut> : null}
    </div>
  );
}

/** What a command gave back, or the command itself. */
export function StepText({ children, ...props }: { children: string; 'data-testid'?: string }) {
  return <pre {...props} className={cn(STEP_LINES_CLASS, 'whitespace-pre-wrap wrap-anywhere text-[color:var(--color-text-secondary)]')}>{children}</pre>;
}
