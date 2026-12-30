import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { Button } from '@/shared/ui';

import { HANGING_CLASS } from '../work-classes';

/** A question that hangs from what it is about, so the terminal stays in sight and keeps its size. */
export function HeadQuestion({ testId, className, children, yes, onYes, onStay, onAway }: { testId: string; className: string; children: ReactNode; yes: string; onYes: () => void; onStay: () => void; /** A press elsewhere, which keeps the keyboard. */ onAway: () => void }) {
  const t = useTranslations('leaveQuestion');
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => stay.current?.focus(), []);
  useEscapeLayer({ open: true, onEscape: onStay });
  const box = useRef<HTMLDivElement>(null);
  const leave = useLatestRef(onAway);
  useEffect(() => {
    const onPress = ({ target }: PointerEvent) => {
      if (target instanceof Node && !box.current?.contains(target)) leave.current();
    };
    window.addEventListener('pointerdown', onPress);
    return () => window.removeEventListener('pointerdown', onPress);
  }, [leave]);
  return (
    <div ref={box} role="alertdialog" aria-labelledby={`${testId}-text`} data-testid={testId} className={cn(HANGING_CLASS, 'grid gap-3 p-4', className)}>
      <p id={`${testId}-text`} className="text-body leading-body text-[color:var(--color-text-primary)]">{children}</p>
      <div className="flex justify-end gap-2">
        <Button ref={stay} size="xs" variant="ghost" onClick={onStay}>{t('keepWorking')}</Button>
        <Button size="xs" variant="outline" data-confirm-step onClick={onYes}>{yes}</Button>
      </div>
    </div>
  );
}
