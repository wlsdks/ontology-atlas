import type { CleanupPlan } from '@/shared/contract/work-status';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';

import type { CleanUpRow } from '../../model/clean-up-rows';
import { SecondLine } from './SecondLine';
import { SizeText } from './SizeText';

/** A worktree nothing is taken from, with why and all it holds. */
export function KeptTile({ row, width, height, plan }: { row: CleanUpRow; width: number; height: number; plan: CleanupPlan | null }) {
  return (
    <li data-testid="clean-up-kept" data-worktree={row.id} className="flex items-center gap-3 rounded-chip bg-[color:var(--color-elevated)] px-4" style={{ width, height }}>
      <div className="min-w-0 flex-1">
        <p className="flex text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" title={row.path}><MiddleCut name={row.name} keepEnd={11} /></p>
        <SecondLine line={row.line} plan={plan} />
      </div>
      <SizeText bytes={row.bytes} />
    </li>
  );
}
