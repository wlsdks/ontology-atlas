import { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button } from '@/shared/ui';
import { confirmStop, leaveQuestion, portsText, useAnswerGuard, type StopQuestion } from '@/widgets/work-monitor';

/** Whether to stop the server that keeps a merged worktree, in the place of its bar. Cancel has the focus. */
export function ServerQuestion({ question, takesFocus }: { question: StopQuestion; takesFocus: () => boolean }) {
  const t = useTranslations('workStatus.act');
  const { line, server, refused } = question;
  const why = useFailureLookup()(refused ?? '');
  const { ref, press, restart } = useAnswerGuard(`${server.pid}:${server.startSecond}:${refused}`);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEscapeLayer({ open: true, onEscape: leaveQuestion });
  useEffect(() => {
    restart();
    if (takesFocus()) cancel.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a question takes focus when it is put, not on every read after
  }, [question]);
  const words = refused ? (why ?? t('devServer.notStopped', { port: portsText(line) })) : t('devServer.ask', { port: portsText(line) });
  return (
    <div role="group" data-testid="clean-up-question" aria-labelledby={id} className="settings-section-in flex min-w-0 flex-1 items-center justify-between gap-3">
      <p id={id} role={refused ? 'status' : undefined} title={words} className="min-w-0 truncate text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{words}</p>
      <div ref={ref} className="flex flex-none gap-2">
        <Button ref={cancel} size="xs" variant="fill" data-testid="clean-up-stop-cancel" {...press(leaveQuestion)}>{t('cancel')}</Button>
        <Button size="xs" variant="danger" data-confirm-step data-testid="clean-up-stop-confirm" {...press(() => void confirmStop(question))}>{t('devServer.button')}</Button>
      </div>
    </div>
  );
}
