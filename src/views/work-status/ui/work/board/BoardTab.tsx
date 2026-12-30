import { SquareKanban } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { FOCUS_CLASS } from '../work-classes';

const TAB_CLASS = cn('flex h-8 flex-none items-center gap-2 rounded-chip px-3 text-body leading-body transition-colors', FOCUS_CLASS);
const REST_CLASS = 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]';

/** Leads from Work to all worktrees at once; pressed again it gives way to the work. */
export function BoardTab({ isOpen, onPress }: { isOpen: boolean; onPress: () => void }) {
  const t = useTranslations('workStatus.board');
  return (
    <button type="button" data-testid="work-board-tab" aria-current={isOpen ? 'page' : undefined} onClick={onPress} className={cn(TAB_CLASS, isOpen ? 'bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]' : REST_CLASS)}>
      <SquareKanban size={ICON_SIZE.md} aria-hidden />
      {t('tab')}
    </button>
  );
}

/** What stood there before the board, beside it as the next tab. */
export function BackTab({ name, onPress }: { name: string; onPress: () => void }) {
  const t = useTranslations('workStatus.board');
  return (
    <button type="button" data-testid="work-place-close" aria-label={t('back', { name })} title={name} onClick={onPress} className={cn(TAB_CLASS, REST_CLASS, '-ml-3 min-w-0 shrink')}>
      <span className="max-w-60 truncate">{name}</span>
    </button>
  );
}
