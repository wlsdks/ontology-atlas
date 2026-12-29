import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

/** Opens the rest of a list in place, and closes it. */
export function FoldButton({ behind, isUnfolded, onToggle, testId, className }: { behind: number; isUnfolded: boolean; onToggle: () => void; testId: string; className: string }) {
  const t = useTranslations('thisComputer.cleanUp');
  return (
    <button type="button" data-testid={testId} aria-expanded={isUnfolded} onClick={onToggle}
      className={cn('flex items-center justify-between rounded-chip px-4 text-left text-body-lg text-[color:var(--color-text-primary)] transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-2)] active:bg-[color:var(--color-overlay-3)] outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]', className)}>
      {isUnfolded ? t('fold') : t('more', { count: behind })}
      <ChevronDown aria-hidden className={cn('size-4 flex-none', isUnfolded && 'rotate-180')} />
    </button>
  );
}
