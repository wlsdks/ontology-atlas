import { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button } from '@/shared/ui';

import { useAnswerGuard } from '../ask/use-answer-guard';
import { portsText } from './port-lines';
import { memoryText } from './units';
import { SMALL_BUTTON_CLASS } from './small-button';
import { confirmStop, leaveQuestion, type StopQuestion as Question } from './stop-run';

/**
 * What a server's bar asks under its first line before a stop. The yes goes through the answer guard:
 * a second click of the hand that pressed Stop server is no answer.
 */
export function StopQuestion({ question, takesFocus }: {
  question: Question;
  takesFocus: () => boolean;
}) {
  const t = useTranslations('workStatus.act');
  const { line, server, sessionNumber, step, refused } = question;
  const why = useFailureLookup()(refused ?? '');
  const { ref, press, restart } = useAnswerGuard(`${server.pid}:${server.startSecond}:${refused}`);
  const cancel = useRef<HTMLButtonElement>(null);
  const words = useId();
  useEscapeLayer({ open: true, onEscape: leaveQuestion });
  useEffect(() => {
    restart();
    if (takesFocus()) {
      cancel.current?.focus({ preventScroll: true });
      cancel.current?.closest('li')?.scrollIntoView({ block: 'nearest' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a question takes focus when it is put, not on every read after
  }, [question]);

  const port = portsText(line);
  const memory = memoryText(line.memoryBytes);
  const does = [sessionNumber === null ? t('devServer.alone.body', { port }) : t('devServer.body', { port, number: sessionNumber }), memory && t('devServer.memory', { memory })].filter(Boolean).join(' ');
  return (
    <div className="pb-2">
      <div className="rounded-card bg-[color:var(--color-overlay-2)] px-3 pb-3 pt-2.5">
        <div role="group" aria-labelledby={`${words}-ask`} aria-describedby={`${words}-does`} data-testid="monitor-stop-question">
          <p id={`${words}-ask`} role={refused ? 'status' : undefined} className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(refused ? 'devServer.notStopped' : 'devServer.ask', { port })}</p>
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
            <div id={`${words}-does`} className="contents text-label leading-label text-[color:var(--color-text-secondary)]">
              <p className="w-full break-keep">{why ?? does}</p>
              {step && sessionNumber !== null && !refused ? <p className="min-w-0 flex-1 truncate" title={step}>{t.rich('devServer.step', { number: sessionNumber, command: step, code: command => <span className="font-mono text-[color:var(--color-text-primary)]">{command}</span> })}</p> : null}
            </div>
            <div ref={ref} className="flex flex-none gap-1.5">
              <Button ref={cancel} size="sm" variant="ghost" data-testid="monitor-stop-cancel" className={cn(SMALL_BUTTON_CLASS, 'focus:ring-2 focus:ring-inset focus:ring-[color:var(--color-indigo-focus-ring)] focus:ring-offset-0')} {...press(leaveQuestion)}>{t('cancel')}</Button>
              <Button size="sm" variant="danger" data-confirm-step data-testid="monitor-stop-confirm" className="h-7 rounded-card px-3 font-normal" {...press(() => void confirmStop(question))}>{t('devServer.button')}</Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
