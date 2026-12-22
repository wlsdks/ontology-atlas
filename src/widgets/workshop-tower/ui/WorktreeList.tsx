import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { WorktreeTable, WorktreeTableRow } from '@/shared/lib/work-status/signals/computer-table';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

import { BranchName } from './BranchName';
import { COMPUTER_TABLE_CLASS } from './table-columns';

const CELL_CLASS = 'truncate text-[color:var(--color-text-tertiary)]';
const STANDING_CLASS = 'col-span-2 truncate text-right tabular-nums text-[color:var(--color-text-tertiary)]';
function standingOf(row: WorktreeTableRow, t: ReturnType<typeof useTranslations<'workStatus'>>): string {
  if (row.missing) return t('worktree.missing');
  if (row.merged) return t('worktree.merged');
  if (row.mainCheckout) return '';
  if (row.standing === 'noCommits') return t('worktree.noCommits');
  return row.ahead !== null && row.ahead > 0 ? t('worktree.ahead', { count: row.ahead }) : '';
}

/**
 * Every worktree Git lists, the main checkout included, once each and in Git's order: when it last
 * changed, its branch, the agent at work in it, how it stands against the base, and files not
 * committed.
 */
export function WorktreeList({ table, nowMs, agentNames }: { table: WorktreeTable; nowMs: number; agentNames: ReadonlyMap<string, string> }) {
  const t = useTranslations('workStatus');
  return (
    <ul className="mt-2 grid pr-5" style={{ paddingLeft: 'calc(16px + var(--work-run-figure-w) + var(--work-run-figure-gutter))' }}>
      {table.rows.map(row => {
        const agents = row.agentKeys.map(key => agentNames.get(key) ?? key);
        const holder = agents.length > 0 ? agents.join(', ') : t('computer.holder.none');
        const standing = standingOf(row, t);
        const uncommitted = row.uncommitted ? t('row.notCommitted', { count: row.uncommitted }) : '';
        const age = row.lastChangeAtMs === null ? null : stepAgeOf(row.lastChangeAtMs, nowMs, nowMs - row.lastChangeAtMs < 60_000 ? 'active' : 'noSign').text;
        return (
          <li key={row.id} data-testid="running-worktree-row" data-worktree-id={row.id} className="grid h-6 grid-cols-[var(--work-run-time-col)_16px_minmax(0,1fr)] items-center text-body leading-body">
            <span className="truncate text-right tabular-nums text-[color:var(--color-text-tertiary)]">{age ? t('age.ago', { age: t(age.key, age.values) }) : ''}</span>
            <span />
            <div className={cn(COMPUTER_TABLE_CLASS, 'items-center')}>
              <span className={cn('min-w-0', agents.length > 0 ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
                <BranchName branch={row.branch ?? row.path} />
              </span>
              <span title={holder} className={cn(CELL_CLASS, agents.length > 0 && 'text-[color:var(--color-text-secondary)]')}>{holder}</span>
              <span title={standing} className={STANDING_CLASS}>{standing}</span>
              <span title={uncommitted} className="truncate text-right tabular-nums text-[color:var(--color-text-tertiary)]">{uncommitted}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
