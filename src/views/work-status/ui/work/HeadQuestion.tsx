import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button } from '@/shared/ui';

/** A question over a task's head, so the terminal it is about stays in sight and keeps its size. */
export function HeadQuestion({ testId, children, yes, onYes, onStay }: { testId: string; children: ReactNode; yes: string; onYes: () => void; onStay: () => void }) {
  const t = useTranslations('leaveQuestion');
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => stay.current?.focus(), []);
  useEscapeLayer({ open: true, onEscape: onStay });
  return (
    <div role="alertdialog" aria-labelledby={`${testId}-text`} data-testid={testId} className="absolute inset-x-0 top-0 z-2 flex min-h-full items-center gap-2 bg-[color:var(--color-panel)] py-1 pl-5 pr-3">
      <p id={`${testId}-text`} className="min-w-0 flex-1 text-body leading-body text-[color:var(--color-text-primary)]">{children}</p>
      <Button ref={stay} size="sm" variant="ghost" className="flex-none" onClick={onStay}>{t('keepWorking')}</Button>
      <Button size="sm" variant="danger" data-confirm-step className="flex-none" onClick={onYes}>{yes}</Button>
    </div>
  );
}
