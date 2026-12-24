import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

import { blankLook, type BlankLook, type JobWork, type OpenQuestion, type TaughtCase } from '../model/job-work';
import { blankKey, blankLabel, isBehindLabel, resultLines, type Piece } from '../model/result-text';

/** Words the result did not have before: a rewrite's, or an answer that waits to be worked in. */
const MARKED = 'motion-swap-in rounded-[var(--radius-micro)] bg-[color:var(--color-indigo-a40)] text-[color:var(--color-text-primary)]';
const SLOT = 'inline-flex max-w-full items-center rounded-[var(--radius-micro)] border px-1 align-baseline leading-label';

const textOf = (pieces: readonly Piece[]) => pieces.map(({ text }) => text).join('');

/** One that differs each time: its name, underlined. Brackets stand only in copied text, or it would read as a heading. */
const EACH_TIME = 'underline decoration-dotted underline-offset-4';

function Blank({ name, look, isMadeUp, isLabelled, onAsk, onFill }: { name: string; /** The words before it name it already. */ isLabelled: boolean; look: BlankLook; isMadeUp: boolean; onAsk: (question: OpenQuestion) => void; onFill: (words: string) => void }) {
  const t = useTranslations('teachAi');
  const label = blankLabel(name);
  // An answer is a sentence and the blank wants a value: its words stand under the line.
  if (look.kind === 'given') return <span title={`${label}. ${look.words}`} className={cn(SLOT, 'border-[color:var(--color-border-strong)] text-[color:var(--color-text-secondary)]')}>{isLabelled ? t('results.answered') : label}</span>;
  if (look.kind === 'asked') return <span className={cn(SLOT, 'border-[color:var(--color-indigo-accent)] text-[color:var(--color-indigo-accent)]')} title={label}>{isLabelled ? t('results.notDecided') : label}</span>;
  if (look.kind === 'waits') {
    return (
      <button type="button" title={isLabelled ? `${label}. ${look.question.question}` : look.question.question} aria-label={label} onClick={() => onAsk(look.question)} className={cn(SLOT, 'border-dashed border-[color:var(--color-border-strong)] text-[color:var(--color-text-secondary)]')}>
        {isLabelled ? t('results.notDecided') : label}
      </button>
    );
  }
  if (isMadeUp) return <span title={`${label}. ${t('results.fillInReal')}`} className={cn(EACH_TIME, 'text-[color:var(--color-text-tertiary)]')}>{isLabelled ? t('results.differs') : label}</span>;
  return <FilledBlank label={label} shown={isLabelled ? t('results.fillIn') : label} words={look.words} onFill={onFill} />;
}

/** A blank a person fills in for this case: Enter keeps the words, Escape takes the typing back, and both go back to the blank. */
function FilledBlank({ label, shown, words, onFill }: { label: string; shown: string; words: string | null; onFill: (words: string) => void }) {
  const [isTyping, setIsTyping] = useState(false);
  const press = useRef<HTMLButtonElement>(null);
  const goesBack = useRef(false);
  const isOver = useRef(false);
  useEffect(() => {
    if (isTyping || !goesBack.current) return;
    goesBack.current = false;
    press.current?.focus({ preventScroll: true });
  }, [isTyping]);
  const end = (typed: string | null) => {
    if (isOver.current) return;
    isOver.current = true;
    if (typed !== null) onFill(typed.trim());
    setIsTyping(false);
  };
  if (isTyping) {
    return (
      <input
        autoFocus
        aria-label={label}
        defaultValue={words ?? ''}
        onBlur={(event) => end(event.target.value)}
        onKeyDown={(event) => {
          if (isImeComposing(event) || (event.key !== 'Enter' && event.key !== 'Escape')) return;
          event.preventDefault();
          event.stopPropagation();
          goesBack.current = true;
          end(event.key === 'Enter' ? event.currentTarget.value : null);
        }}
        className="h-5 w-40 rounded-[var(--radius-micro)] border border-[color:var(--color-border-strong)] bg-transparent px-1.5 text-body outline-hidden focus-visible:border-[color:var(--color-indigo-focus-ring)]"
      />
    );
  }
  return (
    <button
      ref={press}
      type="button"
      title={label}
      aria-label={words ? `${label}: ${words}` : label}
      onClick={() => {
        isOver.current = false;
        setIsTyping(true);
      }}
      className={cn(EACH_TIME, words ? 'motion-swap-in text-[color:var(--color-text-primary)] decoration-[color:var(--color-border-strong)]' : 'text-[color:var(--color-text-tertiary)]')}
    >
      {words ?? shown}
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
  /** The answers told under each line: each once, where its blank stands first. */
  const answers = new Map<string, { words: string; line: number }>();
  lines.forEach((line, index) => line.forEach(({ blank }) => {
    const key = blank === null ? null : blankKey(blank);
    if (key === null || answers.has(key)) return;
    const look = blankLook(work, one, key);
    if (look.kind === 'given') answers.set(key, { words: look.words, line: index });
  }));
  const drawn = (line: Piece[], index: number) => (
    <Fragment key={index}>
      <p className="min-h-[var(--leading-body)] break-words">
        {line.map((piece, place) => piece.blank === null ? (
          <span key={`${place}:${piece.text}`} className={cn(piece.changed && MARKED)}>{piece.text}</span>
        ) : (
          <Blank
            key={`${place}:${piece.blank}`}
            name={piece.blank}
            look={blankLook(work, one, blankKey(piece.blank))}
            isMadeUp={work.madeUp}
            isLabelled={isBehindLabel(textOf(line.slice(0, place)), textOf(line.slice(place + 1)))}
            onAsk={onAsk}
            onFill={(words) => onFill(blankKey(piece.blank!), words)}
          />
        ))}
      </p>
      {[...answers].filter(([, answer]) => answer.line === index).map(([key, { words }]) => (
        <p key={key} className="whitespace-pre-line break-words py-0.5" data-testid="teach-given"><mark className={MARKED}>{words}</mark></p>
      ))}
    </Fragment>
  );
  return (
    <div className="flex min-w-0 flex-col text-body leading-body text-[color:var(--color-text-secondary)]">
      <div className="min-w-0">{lines.slice(0, cut).map(drawn)}</div>
      {panel}
      <div className="min-w-0">{lines.slice(cut).map((line, index) => drawn(line, cut + index))}</div>
    </div>
  );
}
