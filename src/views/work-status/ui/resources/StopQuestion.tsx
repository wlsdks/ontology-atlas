import { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button } from '@/shared/ui';

import { useAnswerGuard } from '../ask/use-answer-guard';
import { gigabytes } from './resource-form';
import { SMALL_BUTTON_CLASS } from './small-button';
import { confirmStop, leaveQuestion, type StopQuestion as Question } from './stop-run';

/**
 * A port's row as the question it asks before a stop. The yes goes through the answer guard: the
 * button stands where Stop server was pressed, so a second click of the same hand is no answer.
 */
export function StopQuestion({ question, short, takesFocus }: {
  question: Question;
  /** Room for what the stop does and no more. */
  short: boolean;
  takesFocus: () => boolean;
}) {
  const t = useTranslations('workStatus.act');
  const { line: { port, memoryBytes }, offer, sessionNumber, step, notStopped } = question;
  const { ref, press, restart } = useAnswerGuard(`${offer.id}:${notStopped}`);
  const cancel = useRef<HTMLButtonElement>(null);
  const words = useId();
  useEscapeLayer({ open: true, onEscape: leaveQuestion });
  useEffect(() => {
    restart();
    if (takesFocus()) cancel.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a question takes focus when it is put, not on every read after
  }, [question]);

  const memory = memoryBytes === null || short ? null : t('devServer.memory', { memory: `${gigabytes(memoryBytes).toFixed(1)} GB` });
  return (
    <div role="group" aria-labelledby={`${words}-ask`} aria-describedby={`${words}-does`} data-testid="monitor-stop-question" data-offer={offer.id}
      className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
      <p id={`${words}-ask`} role={notStopped ? 'status' : undefined} className={cn('text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', short && 'col-span-2')}>{t(notStopped ? 'devServer.notStopped' : 'devServer.ask', { port: String(port) })}</p>
      <div id={`${words}-does`} className="col-start-1 text-label leading-label text-[color:var(--color-text-secondary)]">
        <p>{[t('devServer.body', { port: String(port), number: sessionNumber }), memory].filter(Boolean).join(' ')}</p>
        {step && !short ? <p className="truncate" title={step}>{t('devServer.step', { number: sessionNumber, command: step })}</p> : null}
      </div>
      <div ref={ref} className={cn('col-start-2 flex gap-1.5', !short && 'row-span-2 row-start-1')}>
        <Button ref={cancel} size="sm" variant="ghost" data-testid="monitor-stop-cancel" className={cn(SMALL_BUTTON_CLASS, 'px-2.5 focus:ring-2 focus:ring-inset focus:ring-[color:var(--color-indigo-focus-ring)] focus:ring-offset-0')} {...press(leaveQuestion)}>{t('cancel')}</Button>
        <Button size="sm" variant="danger" data-confirm-step data-testid="monitor-stop-confirm" className="h-7 rounded-card px-2.5 font-normal" {...press(() => void confirmStop(question))}>{t('devServer.button')}</Button>
      </div>
    </div>
  );
}
