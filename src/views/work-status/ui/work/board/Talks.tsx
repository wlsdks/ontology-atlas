import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { RowButton } from '@/shared/ui';
import { useCommitAge } from '@/widgets/work-monitor';

import type { Talk } from '../../../model/board/talks';
import { FOCUS_CLASS } from '../work-classes';

const MOST_TALKS = 6;

/** Which other sessions this one wrote with, how often and how lately, never what; a press leads to it. */
export function Talks({ talks, nowMs, onGoTo }: { talks: readonly Talk[]; nowMs: number; onGoTo: (key: string) => void }) {
  const t = useTranslations('workStatus.board.talks');
  const ago = useTranslations('workStatus.age');
  const age = useCommitAge();
  return (
    <ul>
      {talks.slice(0, MOST_TALKS).map(({ key, name, lastAtMs, sent, received }) => (
        <li key={key}>
          <RowButton data-testid="board-talk" hoverSurface="lift" title={name} onClick={() => onGoTo(key)} className={cn('-mx-2.5 flex h-12 w-[calc(100%+1.25rem)] items-center justify-between gap-4 rounded-chip px-2.5 py-0', FOCUS_CLASS)}>
            <span className="grid min-w-0 text-left">
              <span className="truncate text-body leading-body text-[color:var(--color-text-primary)]">{name}</span>
              <span className="truncate text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{t(sent === 0 ? 'received' : received === 0 ? 'sent' : 'both', { sent, received })}</span>
            </span>
            <span className="flex-none text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{ago('ago', { age: age(Math.max(0, nowMs - lastAtMs)) })}</span>
          </RowButton>
        </li>
      ))}
    </ul>
  );
}
