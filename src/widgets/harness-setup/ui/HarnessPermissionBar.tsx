import { cn } from '@/shared/lib/cn';

import type { PermissionCounts } from '../model/harness-setup';
import type { TranslateFn } from './harness-setup-item';

const LISTS = [
  { list: 'allow', label: 'permissionAllow', ink: 'bg-[color:var(--color-text-quaternary)]' },
  { list: 'ask', label: 'permissionAsk', ink: 'bg-[color:var(--color-indigo-accent)]' },
  { list: 'deny', label: 'permissionDeny', ink: 'bg-[color:var(--color-text-primary)]' },
] as const;

/** The three permission lists as one bar whose parts are their counts, with a legend that names them. */
export function HarnessPermissionBar({ counts, hideZero, t }: { counts: PermissionCounts; hideZero: boolean; t: TranslateFn }) {
  return (
    <>
      <span aria-hidden className="flex h-2 gap-px overflow-hidden rounded-micro">
        {LISTS.filter(({ list }) => counts[list] > 0).map(({ list, ink }) => (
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
