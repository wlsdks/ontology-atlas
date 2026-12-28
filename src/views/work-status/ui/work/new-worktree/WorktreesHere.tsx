import { useId } from 'react';
import { FolderGit2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { WorktreeHere } from '../../../model/work/worktrees-here';
import { FolderPath } from '../../ask/FolderPath';
import { FOCUS_CLASS } from '../work-classes';
import { BranchName } from './BranchName';
import { Said } from './StandWords';
import { useWhen } from './use-when';

const MOST = 5;
const ROW = cn('flex w-full items-center gap-3 rounded-chip px-3 text-left transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS);

/** Under the form on Work's empty page: a press takes the worktree into the form, where a start in it is one press more. */
export function WorktreesHere({ worktrees, onChoose, onAll, nowMs }: { worktrees: readonly WorktreeHere[]; onChoose: (branch: string) => void; onAll: () => void; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const titleId = useId();
  if (worktrees.length === 0) return null;
  return (
    <section aria-labelledby={titleId} data-testid="new-worktree-here" className="-mx-3 mt-13">
      <h3 id={titleId} className="flex items-baseline gap-2 px-3 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        {t('there')}
        <span className="text-body leading-body font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{worktrees.length}</span>
      </h3>
      <ul className="mt-3">
        {worktrees.slice(0, MOST).map((worktree) => <li key={worktree.folder}><Here worktree={worktree} onPress={() => onChoose(worktree.branch)} nowMs={nowMs} /></li>)}
      </ul>
      {worktrees.length > MOST ? <button type="button" data-testid="new-worktree-here-all" onClick={onAll} className={cn(ROW, 'h-10 text-body leading-body text-[color:var(--color-text-secondary)]')}>{t('thereAll')}</button> : null}
    </section>
  );
}

function Here({ worktree: { folder, branch, hasAgent, uncommitted, committedAtMs }, onPress, nowMs }: { worktree: WorktreeHere; onPress: () => void; nowMs: number }) {
  const t = useTranslations('workStatus.startWork.branchIs');
  const when = useWhen(nowMs);
  return (
    <button type="button" data-testid="new-worktree-here-row" onClick={onPress} className={cn(ROW, 'h-12')}>
      <FolderGit2 size={ICON_SIZE.lg} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
      <span className="min-w-0 flex-1">
        <BranchName name={branch} className="text-body leading-body text-[color:var(--color-text-primary)]" />
        <FolderPath path={folder} className="text-label leading-label text-[color:var(--color-text-tertiary)]" />
      </span>
      <span className={cn('flex-none text-label leading-label', hasAgent || uncommitted ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>{hasAgent ? <Said dot="runs">{t('running')}</Said> : uncommitted === null ? null : uncommitted === 0 ? t('clean') : t('uncommitted', { count: uncommitted })}</span>
      <span className="w-14 flex-none text-right text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{committedAtMs === null ? null : when(committedAtMs)}</span>
    </button>
  );
}
