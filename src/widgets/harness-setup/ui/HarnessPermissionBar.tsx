import { cn } from '@/shared/lib/cn';

import type { PermissionCounts } from '../model/harness-setup';
import type { TranslateFn } from './harness-setup-item';

/** Deny first: what a person reads first is what is refused outright. */
const LISTS = [
  { list: 'deny', label: 'permissionDeny', ink: 'bg-[color:var(--color-text-secondary)]' },
  { list: 'ask', label: 'permissionAsk', ink: 'bg-[color:var(--color-indigo-accent)]' },
  { list: 'allow', label: 'permissionAllow', ink: 'bg-[color:var(--color-text-quaternary)]' },
] as const;

/**
 * The three permission lists as one bar whose parts are their counts, with a legend that names them.
 * With only one list holding rules a bar would be one solid block that says nothing, so the counts
 * stand as text alone.
 */
export function HarnessPermissionBar({ counts, hideZero, t }: { counts: PermissionCounts; hideZero: boolean; t: TranslateFn }) {
  const filled = LISTS.filter(({ list }) => counts[list] > 0);
  if (filled.length <= 1) {
    return (
      <span data-harness-permission-text className="text-label tabular-nums text-[color:var(--color-text-tertiary)]">
        {LISTS.filter(({ list }) => !hideZero || counts[list] > 0)
          .map(({ list, label }) => t(label, { count: counts[list] }))
          .join(' · ')}
      </span>
    );
  }
  return (
    <>
      <span aria-hidden className="flex h-2 gap-px overflow-hidden rounded-micro">
        {filled.map(({ list, ink }) => (
          <span key={list} className={cn('block', ink)} style={{ flexGrow: counts[list] }} />
        ))}
      </span>
      <span className="flex gap-2.5 overflow-hidden whitespace-nowrap text-caption leading-caption text-[color:var(--color-text-tertiary)]">
        {LISTS.filter(({ list }) => !hideZero || counts[list] > 0).map(({ list, label, ink }) => (
          <span key={list} className="inline-flex items-center gap-1">
            <span aria-hidden className={cn('size-1.5', ink)} />
            {t(label, { count: counts[list] })}
          </span>
        ))}
      </span>
    </>
  );
}
