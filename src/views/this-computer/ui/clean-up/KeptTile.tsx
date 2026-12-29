import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';

import type { CleanUpRow } from '../../model/clean-up-rows';
import { SecondLine } from './SecondLine';
import { SizeText } from './SizeText';

const TILE = 'flex items-center rounded-chip bg-[color:var(--color-elevated)]';

/** A worktree nothing is taken from, with why and all it holds. */
export function KeptTile({ row, width, height, plan }: { row: CleanUpRow; width: number; height: number; plan: CleanupPlan | null }) {
  return (
    <li data-testid="clean-up-kept" data-worktree={row.id} className={cn(TILE, 'gap-3 px-4')} style={{ width, height }}>
      <div className="min-w-0 flex-1">
        <p className="flex text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" title={row.path}><MiddleCut name={row.name} keepEnd={11} /></p>
        <SecondLine line={row.line} plan={plan} />
      </div>
      <SizeText bytes={row.bytes} />
    </li>
  );
}

/** Opens the rest of the kept worktrees in place, and closes them. */
export function KeptToggle({ behind, isUnfolded, width, height, onToggle }: { behind: number; isUnfolded: boolean; width: number; height: number; onToggle: () => void }) {
  const t = useTranslations('thisComputer.cleanUp');
  return (
    <li style={{ width, height }}>
      <button type="button" data-testid="clean-up-more" aria-expanded={isUnfolded} onClick={onToggle}
        className={cn(TILE, 'h-full w-full justify-between px-4 text-left text-body-lg text-[color:var(--color-text-primary)] transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-2)] active:bg-[color:var(--color-overlay-3)] outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]')}>
        {isUnfolded ? t('fold') : t('more', { count: behind })}
        <ChevronDown aria-hidden className={cn('size-4 flex-none', isUnfolded && 'rotate-180')} />
      </button>
    </li>
  );
}
