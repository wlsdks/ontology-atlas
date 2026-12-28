import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { BranchChoice } from '../../../model/work/branch-choices';

const AGENT_KEY = { runs: 'running', waits: 'waiting', rests: 'resting' } as const;

/**
 * What stands on a branch, or how it differs from the one it follows; `null` where there is nothing to say of it.
 * `uncommitted` is the count of its worktree, `null` while nobody has it.
 */
export function useStandWords(): (choice: BranchChoice, uncommitted: number | null) => ReactNode {
  const t = useTranslations('workStatus.startWork.branchIs');
  return ({ stand, apart }, uncommitted) => {
    switch (stand.is) {
      case 'task':
        return <Said dot={stand.agent === 'rests' ? null : stand.agent === 'waits' ? 'waits' : 'runs'}>{t(AGENT_KEY[stand.agent])}</Said>;
      case 'outside':
        return <Said dot="runs">{t('outside')}</Said>;
      case 'missing':
        return <span className="text-[color:var(--color-danger-text)]">{t('missing')}</span>;
      case 'current':
      case 'inMain':
        return <span className="text-[color:var(--color-text-tertiary)]">{t(stand.is)}</span>;
      case 'worktree':
        if (uncommitted === null) return <span className="text-[color:var(--color-text-tertiary)]">{t('hasWorktree')}</span>;
        return uncommitted === 0 ? <span className="text-[color:var(--color-text-tertiary)]">{t('clean')}</span> : t('uncommitted', { count: uncommitted });
      case 'free':
        if (apart === null || apart.behind === 0) return null;
        return apart.ahead === 0 ? t('behind', { remote: apart.from, count: apart.behind }) : t('diverged', { remote: apart.from, ahead: apart.ahead, behind: apart.behind });
    }
  };
}

/** Words with the dot of an agent that works or waits. */
export function Said({ dot, children }: { dot: 'runs' | 'waits' | null; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {dot === null ? null : <span aria-hidden className={cn('size-1.5 flex-none rounded-full', dot === 'waits' ? 'bg-[color:var(--color-status-warning)]' : 'bg-[color:var(--color-indigo-accent)]')} />}
      <span className="truncate">{children}</span>
    </span>
  );
}
