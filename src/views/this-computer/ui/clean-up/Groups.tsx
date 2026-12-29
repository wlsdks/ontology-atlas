import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { useRowWords, type CleanupState, type ServerStops } from '@/widgets/work-monitor';

import { cleanUpLayoutOf, type CleanUpLayout, type Tile } from '../../model/clean-up-layout';
import { gbOf, type CleanUpRow, type CleanUpRows } from '../../model/clean-up-rows';
import type { CleanUpRun } from '../../model/clean-up-run';
import { cacheStanding, fetchedLine, mergedStanding } from '../../model/clean-up-turns';
import type { Box } from '../chart/Drawing';
import { BranchesTile } from './BranchesTile';
import { KeptTile, KeptToggle } from './KeptTile';
import { RowTile, type RowNow } from './RowTile';

function Group({ title, note, gap, isFirst, children }: { title: string; note?: string; gap: number; isFirst: boolean; children: ReactNode }) {
  return (
    <section aria-label={title} style={{ marginTop: isFirst ? 0 : gap }}>
      <div className="mb-2 flex h-7 items-baseline gap-3 whitespace-nowrap">
        <h2 tabIndex={-1} data-ports-heading={isFirst || undefined} className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-hidden">{title}</h2>
        {note ? <p className="min-w-0 truncate" title={note}>{note}</p> : null}
      </div>
      <ul className="flex flex-wrap gap-1">{children}</ul>
    </section>
  );
}

export interface GroupsProps {
  rows: CleanUpRows;
  box: Box;
  isMeasuring: boolean;
  plan: CleanupPlan | null;
  run: CleanUpRun | null;
  /** The removal of `run`. */
  cleanup: CleanupState | null;
  /** `null` while no server may be stopped here. */
  stops: ServerStops | null;
}

/** Everything the press takes and everything it leaves, each worktree once. */
export function Groups({ rows, box, isMeasuring, plan, run, cleanup, stops }: GroupsProps) {
  const t = useTranslations('thisComputer.cleanUp');
  const wordsOf = useRowWords();
  const [isUnfolded, setUnfolded] = useState(false);
  useScreenEscape(isUnfolded, () => setUnfolded(false));
  const layout = cleanUpLayoutOf(rows, { ...box, isMeasuring, isUnfolded });
  const place = rows.merged.map(({ id }) => id).join('\n');

  const mergedNow = (row: CleanUpRow): RowNow => {
    const standing = mergedStanding(row, cleanup);
    const found = cleanup?.rows.find(({ item }) => item.key === row.planKey);
    const isTold = standing.says === 'failed' || standing.says === 'refused';
    return { standing, line: standing.says === 'refused' ? fetchedLine(row, cleanup) : row.line, detail: found && isTold ? wordsOf(found).text : undefined };
  };
  const cacheNow = (row: CleanUpRow): RowNow => {
    const standing = cacheStanding(row, run?.turns.get(row.id));
    return { standing, line: standing.says === 'refused' ? { kind: 'word', word: 'inUse', reason: null } : row.line };
  };
  const keptNow = (row: CleanUpRow): RowNow => ({ standing: { tone: 'stays', wentGb: 0, leftGb: gbOf(row), isGone: false, says: null }, line: row.line });

  const gone = new Set(rows.branches.filter(({ planKey, name }) => mergedStanding({ id: planKey, planKey, name, path: '', bytes: 0, line: null, server: null }, cleanup).isGone).map(({ name }) => name));
  const tiles = (of: readonly Tile[], now: (row: CleanUpRow) => RowNow, at: CleanUpLayout) => of.map((tile) => tile.kind === 'branches'
    ? <BranchesTile key="branches" tile={tile} count={rows.branches.length} gone={gone} hidden={rows.branches.slice(tile.shown.length).map(({ name }) => name).join(', ')} layout={at} />
    : <RowTile key={tile.row.id} tile={tile} now={now(tile.row)} layout={at} plan={plan} stops={stops} place={place} />);

  const gap = layout.groupGap;
  const hasMerged = layout.merged.length > 0;
  const hasCache = layout.cache.length > 0;
  return (
    <>
      {hasMerged ? <Group title={t('merged')} note={t('mergedNote')} gap={gap} isFirst>{tiles(layout.merged, mergedNow, layout)}</Group> : null}
      {hasCache ? <Group title={t('cache')} note={t('cacheNote')} gap={gap} isFirst={!hasMerged}>{tiles(layout.cache, cacheNow, layout)}</Group> : null}
      {rows.kept.length > 0 ? (
        <Group title={t(hasMerged || hasCache ? 'kept' : 'worktrees')} gap={gap} isFirst={!hasMerged && !hasCache}>
          {tiles(layout.keptRows, keptNow, layout)}
          {layout.kept.map(({ of, width }) => of === 'toggle'
            ? <KeptToggle key="toggle" behind={layout.keptBehind} isUnfolded={isUnfolded} width={width} height={layout.keptHeight} onToggle={() => setUnfolded(!isUnfolded)} />
            : <KeptTile key={of.id} row={of} width={width} height={layout.keptHeight} plan={plan} />)}
        </Group>
      ) : null}
    </>
  );
}
