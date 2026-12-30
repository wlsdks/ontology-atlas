import { useState, type ReactNode } from 'react';
import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { useRowWords, type CleanupState, type ServerStops } from '@/widgets/work-monitor';

import type { CleanUpBranch, CleanUpRow, CleanUpRows } from '../../model/clean-up-rows';
import type { CleanUpRun } from '../../model/clean-up-run';
import { barScaleOf, listSizesOf, type PartName } from '../../model/clean-up-sizes';
import { cacheStanding, fetchedLine, mergedStanding, staysStanding, type RowStanding } from '../../model/clean-up-turns';
import { Box, Strip } from '../frame/Box';
import { FoldButton } from './FoldButton';
import { ListRow } from './ListRow';
import { OtherRow } from './OtherRow';
import { RowState, type RowNow } from './RowState';
import { PART_INK, type Goes } from './SizeBar';
import type { Others } from './use-others';
import { WorktreeRow } from './WorktreeRow';

const TOLD_AT_LENGTH: ReadonlySet<RowStanding['says']> = new Set(['failed', 'refused', 'branchLeft', 'putBack']);
const STAYS_AFTER: ReadonlySet<RowStanding['says']> = new Set(['failed', 'refused']);
const HEIGHTS = { full: { least: 36, most: 56 }, folded: { least: 48, most: 56 } };
const KEEP_OF_BRANCH = 14;
const KEYED = ['cache', 'nodeModules', 'rest'] as const satisfies readonly PartName[];

/** What each ink of a bar is. */
function Key() {
  const t = useTranslations('thisComputer.cleanUp');
  const names: Record<(typeof KEYED)[number], string> = { cache: t('cache'), nodeModules: 'node_modules', rest: t('rest') };
  return (
    <span className="flex min-w-0 gap-4 overflow-hidden whitespace-nowrap [grid-area:lane]">
      {KEYED.map((part) => <span key={part} className="flex items-center gap-1.5"><i aria-hidden className={cn('size-2.5 rounded-micro', PART_INK[part])} />{names[part]}</span>)}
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
export function CleanUpList({ disk, rows, others, width, isDiskTold, plan, run, cleanup, stops, isJustMeasured }: CleanUpListProps) {
  const t = useTranslations('thisComputer.cleanUp');
  const wordsOf = useRowWords();
  const [areBranchesOpen, setBranchesOpen] = useState(false);
  useScreenEscape(areBranchesOpen, () => setBranchesOpen(false));
  const { isFolded, laneWidth } = listSizesOf(width);
  const heights = isFolded ? HEIGHTS.folded : HEIGHTS.full;
  const scale = barScaleOf(rows, laneWidth);

  const mergedNow = (row: Pick<CleanUpRow, 'planKey' | 'bytes' | 'line'>): RowNow => {
    const standing = mergedStanding(row, cleanup);
    const found = cleanup?.rows.find(({ item }) => item.key === row.planKey);
    const isTold = standing.says !== null && TOLD_AT_LENGTH.has(standing.says);
    return { standing, line: standing.says === 'refused' ? fetchedLine(row, cleanup) : row.line, detail: found && isTold ? wordsOf(found).text : undefined };
  };
  const cacheNow = (row: CleanUpRow): RowNow => {
    const standing = cacheStanding(row, run?.turns.get(row.id));
    return { standing, line: standing.says === 'refused' ? { kind: 'word', word: 'inUse', reason: null } : row.line };
  };
  const branchNow = ({ planKey }: CleanUpBranch): RowNow => mergedNow({ planKey, bytes: 0, line: { kind: 'inBase' } });

  const hasEnded = run?.phase === 'ended';
  const placed = (of: readonly CleanUpRow[], nowOf: (row: CleanUpRow) => RowNow, goes: Goes) => of.map((row) => ({ row, now: nowOf(row), goes }));
  const all = [...placed(rows.merged, mergedNow, 'whole'), ...placed(rows.cache, cacheNow, 'cache')];
  const isLeft = ({ now }: { now: RowNow }) => hasEnded && STAYS_AFTER.has(now.standing.says);
  const merged = all.filter((each) => each.goes === 'whole' && !isLeft(each));
  const cache = all.filter((each) => each.goes === 'cache' && !isLeft(each));
  const kept = [...all.filter(isLeft), ...placed(rows.kept, (row) => ({ standing: staysStanding(row), line: row.line }), 'nothing')];
  const place = [merged, cache, kept].map((group) => group.map(({ row }) => row.id).join('\n')).join('\n\n');
  const rowsOf = (group: typeof all, isSunk = false) => group.map(({ row, now, goes }) => (
    <WorktreeRow key={row.id} row={row} now={now} goes={isSunk ? 'nothing' : goes} scale={scale} isDiskTold={isDiskTold} plan={plan} stops={stops} place={place} />
  ));

  const { branches } = rows;
  const branchCount = Number(branches.length > 0) + (areBranchesOpen ? branches.length : 0);
  const stood = branches.map(branchNow).find(({ standing }) => standing.says === 'failed' || standing.says === 'refused');
  const areBranchesGone = branches.length > 0 && branches.every((branch) => branchNow(branch).standing.isGone);
  const mergedCount = merged.length + branchCount;
  const key = isDiskTold && scale > 0 ? <Key /> : null;

  const { repositories } = others;
  const cleared = new Map(rows.others.map((row) => [row.id, { row, standing: cacheStanding(row, run?.turns.get(row.id)) }]));
  const isAnyMeasured = cleared.size > 0 || repositories.some(({ size }) => size.kind === 'measured');
  const areAllUnmeasured = cleared.size === 0 && repositories.every(({ size }) => size.kind === 'unmeasured');
  const otherNote = areAllUnmeasured ? t('notMeasured') : isJustMeasured ? t('justMeasured') : null;
  return (
    <>
      {disk}
      {mergedCount > 0 ? (
        <>
          <Strip label={t('toRemove')} count={merged.length || undefined}>{key}</Strip>
          <Box tone="raised" rows={mergedCount} heights={heights} label={t('toRemove')}>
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
                  name={<span className="flex min-w-0 font-terminal text-code leading-body-lg"><MiddleCut name={branch.name} keepEnd={KEEP_OF_BRANCH} /></span>} />
              );
            }) : null}
          </Box>
        </>
      ) : null}
      {cache.length > 0 ? (
        <>
          <Strip label={t('cacheOnly')} count={cache.length}>{mergedCount > 0 ? null : key}</Strip>
          <Box tone="raised" rows={cache.length} heights={heights} label={t('cacheOnly')}>{rowsOf(cache)}</Box>
        </>
      ) : null}
      {kept.length > 0 ? (
        <>
          <Strip label={t('staying')} count={kept.length} />
          <Box tone="sunk" rows={kept.length} heights={heights} label={t('staying')}>{rowsOf(kept, true)}</Box>
        </>
      ) : null}
      {isDiskTold && repositories.length > 0 ? (
        <>
          <Strip label={t('others')} count={others.hasMore ? undefined : repositories.length}>{otherNote ? <span className="truncate [grid-area:lane]">{otherNote}</span> : null}</Strip>
          <Box tone={isAnyMeasured ? 'raised' : 'sunk'} rows={repositories.length} heights={heights} label={t('others')} testId="clean-up-others">
            {repositories.map((other) => <OtherRow key={other.path} other={other} cleared={cleared.get(other.path) ?? null} scale={scale} />)}
          </Box>
        </>
      ) : null}
    </>
  );
}
