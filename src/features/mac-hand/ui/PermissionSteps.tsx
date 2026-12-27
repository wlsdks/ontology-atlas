import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

/** What the person presses in System Settings, by the names macOS writes there. macOS lets nobody do it for them. */
export function PermissionSteps({ isListAddedTo, className }: { isListAddedTo: boolean; className?: string }) {
  const t = useTranslations('macHandTalk.permission');
  const steps = isListAddedTo ? (['open', 'add', 'allow'] as const) : (['open', 'switch'] as const);
  return (
    <div className={cn('break-keep text-body leading-body text-[color:var(--color-text-secondary)]', className)}>
      <ol data-testid="mac-hand-permission-steps" className="grid gap-1.5">
        {steps.map((step, index) => (
          <li key={step} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
            <span aria-hidden className="tabular-nums text-[color:var(--color-text-tertiary)]">{index + 1}</span>
            {t(`steps.${step}`)}
          </li>
        ))}
      </ol>
      {isListAddedTo ? <p className="mt-2 text-[color:var(--color-text-tertiary)]">{t('narrow')}</p> : null}
    </div>
  );
}
