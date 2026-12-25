import { cn } from '@/shared/lib/cn';

import type { ListRow } from '../../sessions/list-layout';
import { useAge } from '../../sessions/use-age';
import { StateGlyph } from '../StateGlyph';
import { FOCUS_CLASS } from '../work-classes';
import { useTranslations } from 'use-intl';

/** Who waits longest, in the title bar while the list is folded; a press goes there. `more` others wait too. */
export function WaitingMark({ name, session, more, nowMs, onPress }: { name: string; session: ListRow; more: number; nowMs: number; onPress: () => void }) {
  const sinceMs = session.agent.ask?.sinceMs ?? null;
  return (
    <button
      type="button"
      data-testid="work-waiting"
      title={name}
      onClick={onPress}
      className={cn('motion-swap-in motion-reduce:[animation:none] flex h-7 min-w-26 max-w-75 flex-initial items-center gap-1.75 rounded-chip bg-[color:var(--color-amber-source-a06)] px-2.25 text-body leading-body text-[color:var(--color-text-primary)] transition-colors hover:bg-[color:var(--color-amber-source-a12)]', FOCUS_CLASS)}
    >
      <StateGlyph glyph="waits" />
      <span className="truncate">{name}</span>
      {more > 0 || sinceMs !== null ? <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]">{more > 0 ? `+${more}` : <WaitAge sinceMs={sinceMs!} nowMs={nowMs} />}</span> : null}
    </button>
  );
}

/** How long the person has been waited for. */
export function WaitAge({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.age');
  return t('for', { age: useAge(sinceMs, nowMs).words });
}
