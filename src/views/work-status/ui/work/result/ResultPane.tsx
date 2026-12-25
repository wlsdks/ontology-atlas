import type { RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { PlainTerminals, type PlainTerminalsProps } from './PlainTerminals';

/** What came of a task, beside its agent: the terminals the person opened in its folder. */
export function ResultPane({ ref, ...terminals }: PlainTerminalsProps & { ref: RefObject<HTMLElement | null> }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <aside ref={ref} aria-label={t('terminal')} data-testid="work-result" className="flex min-h-0 w-[clamp(23.75rem,28vw,40rem)] flex-none flex-col border-l border-[color:var(--color-divider)] bg-[color:var(--color-elevated)]">
      <PlainTerminals {...terminals} />
    </aside>
  );
}
