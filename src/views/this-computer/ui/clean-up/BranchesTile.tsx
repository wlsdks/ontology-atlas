import { GitBranch, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';

import type { BranchesTile as Tile, CleanUpLayout } from '../../model/clean-up-layout';
import type { CleanUpBranch } from '../../model/clean-up-rows';
import { FoldButton } from './FoldButton';
import type { RowNow } from './RowTile';
import { SecondLine } from './SecondLine';

/** The merged branches without a worktree, on one tile, which opens to every name. The first one that did not go says why under the count. */
export function BranchesTile({ tile: { shown, more, width }, branches, nowOf, plan, fold: { isUnfolded, onToggle }, layout: { nameWidth, rowHeight } }: { tile: Tile; branches: readonly CleanUpBranch[]; nowOf: (branch: CleanUpBranch) => RowNow; plan: CleanupPlan | null; fold: { isUnfolded: boolean; onToggle: () => void }; layout: CleanUpLayout }) {
  const t = useTranslations('thisComputer.cleanUp');
  const stood = branches.map(nowOf).find(({ standing }) => standing.says === 'failed' || standing.says === 'refused');
  const isOpen = isUnfolded && more > 0;
  return (
    <li data-testid="clean-up-branches" className="flex items-center rounded-chip bg-[color:var(--color-elevated)] pr-4" style={{ width, minHeight: rowHeight }}>
      <div className="flex-none pl-4 pr-3" style={{ width: nameWidth }}>
        <p className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('branches', { count: branches.length })}</p>
        {stood ? <SecondLine line={stood.line} says={stood.standing.says} detail={stood.detail} plan={plan} /> : <p>{t('noWorktree')}</p>}
      </div>
      <ul className={cn('flex min-w-0 flex-1 items-center gap-x-5', isOpen && 'flex-wrap gap-y-2 py-3')}>
        {(isOpen ? branches : shown).map((branch) => {
          const { standing, detail } = nowOf(branch);
          const Mark = standing.says === 'failed' || standing.says === 'refused' ? TriangleAlert : GitBranch;
          return (
            <li key={branch.planKey} title={detail ?? branch.name} data-says={standing.says ?? undefined} className={cn('flex min-w-0 items-center gap-2 font-mono text-label', standing.isGone && 'opacity-55')}>
              <Mark aria-hidden className={cn('size-3.5 flex-none', Mark === TriangleAlert && 'text-[color:var(--color-status-warning)]')} /><span className="truncate">{branch.name}</span>
            </li>
          );
        })}
      </ul>
      {more > 0 ? <FoldButton behind={more} isUnfolded={isOpen} onToggle={onToggle} testId="clean-up-more-branches" className="-mr-2 h-8 flex-none gap-2 px-2" /> : null}
    </li>
  );
}
