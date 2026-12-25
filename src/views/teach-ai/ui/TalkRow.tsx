import type { ReactNode } from 'react';
import { MessageSquare } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { Talk, TalkState } from '../model/job-talk';
import { FOCUS_RING } from './teach-parts';

const BUBBLE = <MessageSquare size={ICON_SIZE.md} className="text-[color:var(--color-text-tertiary)]" />;
const MARK: Partial<Record<TalkState, ReactNode>> = {
  writing: <span className="motion-writing-dot" />,
  asks: <span className="size-1.5 rounded-full bg-[color:var(--color-status-warning)]" />,
};

/** Hands the job over in a conversation, for what the field over it cannot take; then the row of that conversation. */
export function TalkRow({ talk, isOpen, onOpen }: { talk: Talk | null; isOpen: boolean; onOpen: () => void }) {
  const t = useTranslations('teachAi');
  const asks = talk?.state === 'asks';
  return (
    <button
      type="button"
      aria-current={isOpen ? 'true' : undefined}
      onClick={onOpen}
      data-testid="teach-talk"
      data-state={talk?.state}
      className={cn('flex h-12.5 w-full items-center gap-3 rounded-l-card pr-5 pl-3 text-left transition-colors', FOCUS_RING, isOpen ? 'bg-[color:var(--color-elevated)]' : 'hover:bg-[color:var(--color-overlay-1)]')}
    >
      <span aria-hidden className="grid w-3.5 flex-none place-items-center">{(talk && MARK[talk.state]) ?? BUBBLE}</span>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-body leading-[1.125rem]', isOpen || asks ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
          {t(talk ? 'talk.name' : 'talk.press')}
        </span>
        <span className={cn('block truncate text-label leading-label', asks ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]')}>
          {t(talk ? `talk.${talk.state}` : 'talk.when')}
        </span>
      </span>
    </button>
  );
}
