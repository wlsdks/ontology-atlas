import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { workPieces, type AnswerState } from '../../model/work-pieces';
import { Piece } from './Piece';
import { answerKey } from './use-shown-state';

const STATES = ['waits', 'allowed', 'denied'] as const satisfies readonly AnswerState[];
const ANSWERS = [
  { button: 'allow', leadsTo: 'allowed' },
  { button: 'deny', leadsTo: 'denied' },
] as const;

/**
 * The task that waits: the question is the app's picture, its two buttons are real ones over the
 * drawn ones, and the answer shows what the app shows next. All three states are on the page in one
 * box, so their pictures are ready and nothing below moves; only the current one can be seen or reached.
 */
export function WaitingTask({
  answer,
  onAnswer,
  onReach,
}: {
  answer: AnswerState;
  onAnswer: (answer: AnswerState) => void;
  /** The pointer or the focus is at the question, so an answer may follow. */
  onReach: () => void;
}) {
  const t = useTranslations('download.answer');
  const { answers } = workPieces(useLocale());
  const layers = useRef<Partial<Record<AnswerState, HTMLDivElement | null>>>({});
  const answered = useRef(answer);

  useEffect(() => {
    if (answered.current === answer) return;
    answered.current = answer;
    // The pressed button is gone with its state, so the next press takes the focus.
    layers.current[answer]?.querySelector('button')?.focus({ preventScroll: true });
  }, [answer]);

  const spotOf = (button: 'allow' | 'deny') =>
    Object.fromEntries(
      (['wide', 'narrow'] as const).flatMap((form) =>
        Object.entries(answers[form][button]).map(([side, share]) => [`--${form}-${side}`, `${share * 100}%`]),
      ),
    ) as CSSProperties;

  const pieces: Record<AnswerState, ReactNode> = {
    waits: (
      <>
        <Piece swaps name="work-ask" narrow="work-ask-narrow" alt={t('waitsAlt')} className="overflow-hidden rounded-[var(--radius-panel)]" />
        {ANSWERS.map(({ button, leadsTo }) => (
          <button
            key={button}
            type="button"
            data-testid={`gateway-${button}`}
            aria-label={t(button)}
            style={spotOf(button)}
            onClick={() => onAnswer(leadsTo)}
            className="overview-press overview-answer-press"
          />
        ))}
        <p data-testid="gateway-try" className="mt-3 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('tryIt')}</p>
      </>
    ),
    allowed: <Piece swaps name="work-runs-allowed" narrow="work-runs-allowed-narrow" alt={t('allowedAlt')} />,
    denied: (
      <>
        <Piece swaps name="work-refused" narrow="work-refused-narrow" alt={t('refusedAlt')} />
        <Piece swaps name="work-runs-denied" narrow="work-runs-denied-narrow" alt={t('deniedAlt')} />
      </>
    ),
  };

  return (
    <section id="refund" data-testid="gateway-waiting" data-answer={answer} aria-labelledby="gateway-waiting-title" onPointerEnter={onReach} onFocus={onReach} className="overview-task">
      <div className="grid *:[grid-area:1/1]">
        <h2 id="gateway-waiting-title" aria-live="polite" className="overview-heading">{t(answer)}</h2>
        {/* Holds the height of the longest of the three titles, so an answer moves nothing below. */}
        {STATES.map((state) => (
          <span key={state} aria-hidden data-holds={t(state)} className="overview-heading invisible before:content-[attr(data-holds)]" />
        ))}
      </div>
      <div className="overview-answer">
        {STATES.map((state) => (
          <div
            key={state}
            ref={(node) => {
              layers.current[state] = node;
            }}
            data-state={answerKey(state)}
            data-testid={`gateway-answer-${state}`}
            className={cn('absolute inset-x-0 top-0 transition-none', state !== answer && 'invisible')}
          >
            {pieces[state]}
            {state === 'waits' ? null : (
              <button
                type="button"
                data-testid={`gateway-again-${state}`}
                onClick={() => onAnswer('waits')}
                className="overview-press overview-again"
              >
                {t('again')}
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
