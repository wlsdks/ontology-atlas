import { useState, type ReactNode } from 'react';
import { LayoutGroup } from 'framer-motion';
import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { type CleanupState, type ServerStops } from '@/widgets/work-monitor';

import type { CleanUpRow, CleanUpRows } from '../../model/clean-up-rows';
import type { CleanUpRun } from '../../model/clean-up-run';
import { barScaleOf, countingScaleOf, listSizesOf, type PartName } from '../../model/clean-up-sizes';
import { staysStanding, type RowStanding } from '../../model/clean-up-turns';
import { Box, Strip } from '../frame/Box';
import { FoldButton } from './FoldButton';
import { ListRow } from './ListRow';
import { OtherRow } from './OtherRow';
import { RowState, type RowNow } from './RowState';
import { PART_INK, type Goes } from './SizeBar';
import type { Others } from './use-others';
import { useRowNow } from './use-row-now';
import { WholeName } from './WholeName';
import { WorktreeRow } from './WorktreeRow';

const TOLD_OF_BRANCHES: ReadonlySet<RowStanding['says']> = new Set(['failed', 'refused', 'notYet']);
const HEIGHTS = { full: { least: 36, most: 56 }, folded: { least: 48, most: 56 } };
/** What each ink of a bar is. */
function Key({ hasStayingCache }: { hasStayingCache: boolean }) {
  const t = useTranslations('thisComputer.cleanUp');
  const names: Record<PartName, string> = { cache: t('goes'), nodeModules: 'node_modules', rest: t('rest'), stayingCache: t('stayingCache') };
  const keyed: PartName[] = ['cache', 'nodeModules', 'rest', ...(hasStayingCache ? ['stayingCache' as const] : [])];
  return (
    <span className="flex h-5 min-w-0 flex-wrap gap-4 overflow-hidden whitespace-nowrap [grid-area:lane] @max-[660px]/list:[grid-column:cores/lane]">
      {keyed.map((part) => <span key={part} className="flex items-center gap-1.5"><i aria-hidden className={cn('size-2.5 rounded-micro', PART_INK[part])} />{names[part]}</span>)}
    </span>
  );
}

export interface CleanUpListProps {
  /** The drawing of the disk. */
  disk: ReactNode;
  rows: CleanUpRows;
  others: Others;
  width: number;
  isDiskTold: boolean;
  /** What goes and what stays is not known yet, so no title says either. */
  isMeasuring: boolean;
  /** The plan took the place of a counted list just now. */
  hasArrived: boolean;
  /** The sizes still grow. */
  isCounting: boolean;
  plan: CleanupPlan | null;
  run: CleanUpRun | null;
  /** The removal of `run`. */
  cleanup: CleanupState | null;
  /** `null` while no server may be stopped here. */
  stops: ServerStops | null;
  /** The sizes of the others were read just now. */
  isJustMeasured: boolean;
}

/** Everything the press takes and everything it leaves, each worktree once. */
export function CleanUpList({ disk, rows, others, width, isDiskTold, isMeasuring, hasArrived, isCounting, plan, run, cleanup, stops, isJustMeasured }: CleanUpListProps) {
  const t = useTranslations('thisComputer.cleanUp');
  const [areBranchesOpen, setBranchesOpen] = useState(false);
  useScreenEscape(areBranchesOpen, () => setBranchesOpen(false));
  const { isFolded, laneWidth } = listSizesOf(width);
  const heights = isFolded ? HEIGHTS.folded : HEIGHTS.full;
  const scale = barScaleOf(rows, laneWidth);

  const { mergedNow, cacheNow, branchNow } = useRowNow(run, cleanup);
  const hasEnded = run?.phase === 'ended';
  const placed = (of: readonly CleanUpRow[], nowOf: (row: CleanUpRow) => RowNow, goes: Goes) => of.map((row) => ({ row, now: nowOf(row), goes }));
  const all = [...placed(rows.merged, mergedNow, 'whole'), ...placed(rows.cache, cacheNow, 'cache')];
  const isLeft = ({ now }: { now: RowNow }) => hasEnded && now.standing.says === 'refused';
  const merged = all.filter((each) => each.goes === 'whole' && !isLeft(each));
  const cache = all.filter((each) => each.goes === 'cache' && !isLeft(each));
  const kept = [...all.filter(isLeft), ...placed(rows.kept, (row) => ({ standing: staysStanding(row), line: row.line }), 'nothing')];
  const place = [merged, cache, kept].map((group) => group.map(({ row }) => row.id).join('\n')).join('\n\n');
  // Where the plan moves a row, its list takes the place of the counted one, so that no row slides through another.
  // Settled once, as the plan comes: a press later moves the rows of the list that stands.
  const [counted, setCounted] = useState<{ order: string; isReplaced: boolean | null } | null>(null);
  if (isMeasuring && (counted?.order !== place || counted.isReplaced !== null)) setCounted({ order: place, isReplaced: null });
  if (!isMeasuring && counted?.isReplaced === null) setCounted({ ...counted, isReplaced: place !== counted.order });
  const listed = counted?.isReplaced ? 'planned' : 'counted';
  const isArrival = listed === 'planned' && hasArrived;
  const rowsOf = (group: typeof all, isSunk = false) => group.map(({ row, now, goes }) => (
    <WorktreeRow key={row.id} row={row} now={now} goes={isSunk ? 'nothing' : goes} scale={isCounting ? countingScaleOf(row, laneWidth) : scale} isDiskTold={isDiskTold} isWaiting={isMeasuring} isCounting={isCounting} plan={plan} stops={stops} place={place} comesWithList={isArrival} />
  ));

  const { branches } = rows;
  const branchCount = Number(branches.length > 0) + (areBranchesOpen ? branches.length : 0);
  const stood = branches.map(branchNow).find(({ standing }) => standing.says !== null && TOLD_OF_BRANCHES.has(standing.says));
  const areBranchesGone = branches.length > 0 && branches.every((branch) => branchNow(branch).standing.isGone);
  const mergedCount = merged.length + branchCount;
  const areGone = (group: typeof all) => group.every(({ now }) => now.standing.isGone);
  const removeLabel = t(run && areGone(merged) && (areBranchesGone || branches.length === 0) ? 'removedGroup' : 'toRemove');
  const cacheLabel = t(run && areGone(cache) ? 'clearedGroup' : 'cacheOnly');
  const stayLabel = t(isMeasuring ? 'worktrees' : 'staying');
  const hasStayingCache = all.some((each) => each.goes === 'cache' && (each.row.parts?.stayingCacheBytes ?? 0) > 0) || kept.some(({ row: { parts } }) => parts !== null && parts.stayingCacheBytes + parts.cacheBytes > 0);
  const key = isDiskTold && !isMeasuring && scale > 0 ? <Key hasStayingCache={hasStayingCache} /> : null;

  const { repositories } = others;
  const cleared = new Map(rows.others.map((row) => [row.id, { row, now: cacheNow(row) }]));
  const isAnyMeasured = cleared.size > 0 || repositories.some(({ size }) => size.kind === 'measured');
  const areAllUnmeasured = cleared.size === 0 && repositories.every(({ size }) => size.kind === 'unmeasured' || size.kind === 'otherDisk');
  const otherNote = areAllUnmeasured ? t('notMeasured') : isJustMeasured ? t('justMeasured') : null;
  return (
    <>
      {disk}
      <div key={listed} className={cn('flex flex-auto flex-col', isArrival && 'clean-up-list-in')}>
        <LayoutGroup id={listed}>
          {mergedCount > 0 ? (
            <>
              <Strip label={removeLabel} count={merged.length || undefined}>{key}</Strip>
              <Box tone="raised" rows={mergedCount} heights={heights} label={removeLabel}>
                {rowsOf(merged)}
                {branches.length > 0 ? (
                  <ListRow id="branches" place={place} isStrong sign={<GitBranch className="size-4" />} name={<span className="truncate">{t('branches', { count: branches.length })}</span>} marks={{ 'data-testid': 'clean-up-branches', 'data-gone': areBranchesGone || undefined }}
                    fact={stood ? <RowState now={stood} isRemoved plan={plan} /> : <span className="truncate text-body leading-body text-[color:var(--color-text-tertiary)]">{t(areBranchesGone ? 'removed' : 'noWorktree')}</span>}>
                    <FoldButton behind={branches.length} isUnfolded={areBranchesOpen} onToggle={() => setBranchesOpen(!areBranchesOpen)} testId="clean-up-more-branches" />
                  </ListRow>
                ) : null}
                {areBranchesOpen ? branches.map((branch) => {
                  const now = branchNow(branch);
                  return (
                    <ListRow key={branch.planKey} id={branch.planKey} place={place} title={branch.name} isStrong={false} sign={null} fact={<RowState now={now} isRemoved plan={plan} />} marks={{ 'data-testid': 'clean-up-branch', 'data-says': now.standing.says ?? undefined }}
                      name={<span className="flex min-w-0 font-terminal text-code leading-body-lg"><WholeName name={branch.name} /></span>} />
                  );
                }) : null}
              </Box>
            </>
          ) : null}
          {cache.length > 0 ? (
            <>
              <Strip label={cacheLabel} count={cache.length}>{mergedCount > 0 ? null : key}</Strip>
              <Box tone="raised" rows={cache.length} heights={heights} label={cacheLabel}>{rowsOf(cache)}</Box>
            </>
          ) : null}
          {kept.length > 0 ? (
            <>
              <Strip label={stayLabel} count={kept.length}>
                {isMeasuring ? null : <span className="truncate [grid-area:fact/fact/fact/memory] @max-[860px]/list:hidden">{t('whyStays')}</span>}
                {mergedCount + cache.length > 0 ? null : key}
              </Strip>
              <Box tone="sunk" rows={kept.length} heights={heights} label={stayLabel}>{rowsOf(kept, true)}</Box>
            </>
          ) : null}
          {isDiskTold && repositories.length > 0 ? (
            <>
              <Strip label={t('others')} count={others.hasMore ? undefined : repositories.length}>{otherNote ? <span className="truncate [grid-area:lane] @max-[660px]/list:[grid-column:cores/lane]">{otherNote}</span> : null}</Strip>
              <Box tone={isAnyMeasured ? 'raised' : 'sunk'} rows={repositories.length} heights={heights} label={t('others')} testId="clean-up-others">
                {repositories.map((other) => <OtherRow key={other.path} other={other} cleared={cleared.get(other.path) ?? null} scale={scale} />)}
              </Box>
            </>
          ) : null}
        </LayoutGroup>
      </div>
    </>
  );
}
