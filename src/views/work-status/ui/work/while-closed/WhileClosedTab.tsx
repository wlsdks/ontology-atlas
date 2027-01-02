import { Clock, X } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { FOCUS_CLASS } from '../work-classes';

/** Leads to what the agents did while Atlas was closed, until the person puts that away. */
export function WhileClosedTab({ isOpen, onPress, onClose }: { isOpen: boolean; onPress: () => void; onClose: () => void }) {
  const t = useTranslations('workStatus.whileClosed');
  return (
    <span className={cn('-ml-3 flex h-8 flex-none items-center rounded-chip text-body leading-body transition-colors', isOpen ? 'bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]')}>
      <button type="button" data-testid="work-while-closed-tab" aria-current={isOpen ? 'page' : undefined} onClick={onPress} className={cn('flex h-full items-center gap-2 rounded-chip pl-3 pr-1.5', FOCUS_CLASS)}>
        <Clock size={ICON_SIZE.md} aria-hidden />
        {t('tab')}
      </button>
      <button type="button" data-testid="work-while-closed-close" aria-label={t('close')} title={t('close')} onClick={onClose} className={cn('mr-1 grid size-6 place-items-center rounded-micro text-[color:var(--color-text-tertiary)] hover:bg-[color:var(--color-overlay-3)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>
        <X size={ICON_SIZE.sm} aria-hidden />
      </button>
    </span>
  );
}
