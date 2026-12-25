import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { caretAfterText } from '@/shared/lib/focus-intent/caret-after-text';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

import { blankLook, type BlankLook, type JobWork, type OpenQuestion, type TaughtCase } from '../model/job-work';
import { blankKey, blankLabel, isBehindLabel, resultLines, type Piece } from '../model/result-text';
import { FOCUS_RING } from './teach-parts';

/** Words the result did not have before a rewrite. */
const MARKED = 'motion-swap-in rounded-[var(--radius-micro)] bg-[color:var(--color-indigo-a40)] text-[color:var(--color-text-primary)]';
/** In one piece: a blank broken over two lines read as two. */
const SLOT = 'inline-block max-w-full rounded-micro border px-[9px] pt-px pb-0.5 text-body leading-body';
const AMBER = 'text-[color:var(--color-status-warning)]';

const textOf = (pieces: readonly Piece[]) => pieces.map(({ text }) => text).join('');

/** One that differs each time: its name, underlined. Brackets stand only in copied text, or it would read as a heading. */
const EACH_TIME = 'underline decoration-dotted underline-offset-4';

function Blank({ name, look, isMadeUp, isLabelled, onAsk, onFill }: { name: string; /** The words before it name it already. */ isLabelled: boolean; look: BlankLook; isMadeUp: boolean; onAsk: (question: OpenQuestion) => void; onFill: (words: string) => void }) {
  const t = useTranslations('teachAi');
  const label = blankLabel(name);
  // An answer is a sentence and the blank wants a value: its words stand among the rules.
  if (look.kind === 'given') return <span title={`${label}. ${look.words}`} className={cn(SLOT, 'border-[color:var(--color-border-strong)] text-[color:var(--color-text-secondary)]')}>{isLabelled ? t('results.answered') : label}</span>;
  if (look.kind === 'asked') return <span className={cn(SLOT, 'border-[color:var(--color-amber-source-a50)] bg-[color:var(--color-amber-source-a14)]', AMBER)} title={label}>{isLabelled ? t('results.notDecided') : label}</span>;
  if (look.kind === 'waits') {
    return (
      <button type="button" title={isLabelled ? `${label}. ${look.question.question}` : look.question.question} aria-label={label} onClick={() => onAsk(look.question)} className={cn(SLOT, 'border-dashed border-[color:var(--color-amber-source-a35)] transition-colors hover:border-[color:var(--color-amber-source-a50)]', AMBER, FOCUS_RING)}>
        {isLabelled ? t('results.notDecided') : label}
      </button>
    );
  }
  if (isMadeUp) return <span title={`${label}. ${t('results.fillInReal')}`} className={cn(SLOT, 'border-dashed border-[color:var(--color-border-strong)] text-[color:var(--color-text-tertiary)]')}>{isLabelled ? t('results.differs') : label}</span>;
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
        ref={caretAfterText}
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
        className="h-6.5 w-33 rounded-micro border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-recessed)] px-2 text-body-lg outline-hidden focus-visible:border-[color:var(--color-indigo-focus-ring)]"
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
      className={cn(EACH_TIME, words ? 'motion-swap-in text-[color:var(--color-text-primary)] decoration-[color:var(--color-border-strong)]' : AMBER, 'rounded-micro', FOCUS_RING)}
    >
      {words ?? shown}
    </button>
  );
}

/** A result's words, its blanks in their places, an empty line as the space between two paragraphs. */
export function ResultWords({ work, one, onAsk, onFill }: {
  work: JobWork;
  one: TaughtCase;
  onAsk: (question: OpenQuestion) => void;
  onFill: (key: string, words: string) => void;
}) {
  return (
    <div data-testid="teach-result" className="px-6 pt-0.5 pb-6 text-body-lg leading-prose text-pretty text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
      {resultLines(one.result?.text ?? '', one.was).map((line, index) => line.length === 0 ? <div key={index} className="h-3.5" /> : (
        <p key={index}>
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
      ))}
    </div>
  );
}
