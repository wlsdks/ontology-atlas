import { useState, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

import { blankLook, type BlankLook, type JobWork, type OpenQuestion, type TaughtCase } from '../model/job-work';
import { blankKey, blankLabel, resultLines, type Piece } from '../model/result-text';

const SLOT = 'inline-flex max-w-full items-center rounded-[var(--radius-micro)] border px-1 align-baseline leading-label';

function Blank({ name, look, isMadeUp, onAsk, onFill }: { name: string; look: BlankLook; isMadeUp: boolean; onAsk: (question: OpenQuestion) => void; onFill: (words: string) => void }) {
  const [isTyping, setIsTyping] = useState(false);
  const label = blankLabel(name);
  if (look.kind === 'given') {
    return (
      <span title={look.words} className={cn(SLOT, 'motion-swap-in border-[color:var(--color-border-soft)] text-[color:var(--color-text-primary)]')}>
        <span className="max-w-64 truncate">{look.words}</span>
      </span>
    );
  }
  if (look.kind === 'asked') return <span className={cn(SLOT, 'border-[color:var(--color-indigo-accent)] text-[color:var(--color-indigo-accent)]')}>{label}</span>;
  if (look.kind === 'waits') {
    return (
      <button type="button" title={look.question.question} onClick={() => onAsk(look.question)} className={cn(SLOT, 'border-dashed border-[color:var(--color-border-strong)] text-[color:var(--color-text-secondary)]')}>
        {label}
      </button>
    );
  }
  if (isMadeUp) return <span className="text-[color:var(--color-text-tertiary)]">[{label}]</span>;
  if (isTyping) {
    return (
      <input
        autoFocus
        aria-label={label}
        defaultValue={look.words ?? ''}
        onBlur={(event) => {
          onFill(event.target.value.trim());
          setIsTyping(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !isImeComposing(event)) event.currentTarget.blur();
        }}
        className="h-5 w-40 rounded-[var(--radius-micro)] border border-[color:var(--color-border-strong)] bg-transparent px-1.5 text-body outline-hidden focus-visible:border-[color:var(--color-indigo-focus-ring)]"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setIsTyping(true)}
      className={cn('underline decoration-dotted underline-offset-4', look.words ? 'motion-swap-in text-[color:var(--color-text-primary)] decoration-[color:var(--color-border-strong)]' : 'text-[color:var(--color-text-tertiary)]')}
    >
      {look.words ?? `[${label}]`}
    </button>
  );
}

/**
 * A result's words, its blanks in their places. `panel` stands under the first line that has the blank
 * `at`, or under the whole text; its place among the children never moves, so typing in it goes on
 * while the text around it is replaced.
 */
export function ResultWords({ work, one, at, panel, onAsk, onFill }: {
  work: JobWork;
  one: TaughtCase;
  at: string | null;
  panel: ReactNode;
  onAsk: (question: OpenQuestion) => void;
  onFill: (key: string, words: string) => void;
}) {
  const lines = resultLines(one.result?.text ?? '', one.was);
  const found = at === null ? -1 : lines.findIndex((line) => line.some((piece) => piece.blank !== null && blankKey(piece.blank) === at));
  const cut = found < 0 ? lines.length : found + 1;
  const drawn = (line: Piece[], index: number) => (
    <p key={index} className="min-h-[var(--leading-body)] break-words">
      {line.map((piece, place) => piece.blank === null ? (
        <span key={`${place}:${piece.text}`} className={cn(piece.changed && 'motion-swap-in rounded-[var(--radius-micro)] bg-[color:var(--color-indigo-a40)] text-[color:var(--color-text-primary)]')}>{piece.text}</span>
      ) : (
        <Blank
          key={`${place}:${piece.blank}`}
          name={piece.blank}
          look={blankLook(work, one, blankKey(piece.blank))}
          isMadeUp={work.madeUp}
          onAsk={onAsk}
          onFill={(words) => onFill(blankKey(piece.blank!), words)}
        />
      ))}
    </p>
  );
  return (
    <div className="flex min-w-0 flex-col text-body leading-body text-[color:var(--color-text-secondary)]">
      <div className="min-w-0">{lines.slice(0, cut).map(drawn)}</div>
      {panel}
      <div className="min-w-0">{lines.slice(cut).map((line, index) => drawn(line, cut + index))}</div>
    </div>
  );
}
