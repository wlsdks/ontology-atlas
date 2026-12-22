import { useId, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import type { MapEvidenceAvailability } from '@/features/vault-ontology';
import { Button } from '@/shared/ui';
import { MAP_CHECK_REASONS, type RecheckGroup, type RecheckRow } from '../../model/recheck';
import { rowKey, type TriageGroup } from '../../model/recheck-triage';
import type { PressPlace, RecheckBoard } from '../../model/use-recheck-board';
import type { RecheckReading } from '../../model/use-recheck';
import { CheckGroupList } from './CheckGroupList';
import { MapCheckFindings } from './MapCheckFindings';
import { RecheckDetailPane } from './RecheckDetailPane';
import { shortDate, useGroupTitle, useKindLabel } from './recheck-copy';
import { TriageTierSection } from './TriageTiers';

/** Evidence states that a connected code folder would turn into a comparison; `reading` waits and `app-only` has no Git. */
const UNMEASURED: ReadonlySet<MapEvidenceAvailability> = new Set(['no-paths', 'unreadable']);

type CheckGroup = RecheckGroup & { reason: 'names-gone' | 'area-behind' };
const isCheckGroup = (group: RecheckGroup): group is CheckGroup => MAP_CHECK_REASONS.has(group.reason);

/**
 * Recheck's first tab: how many parts of the map may be out of date and how many are settled, the
 * two tiers grouped by the change behind them, and the selected part in a side pane.
 */
export function RecheckSection({ reading, board, onSeeMerged }: { reading: RecheckReading; board: RecheckBoard; onSeeMerged: () => void }) {
  const t = useTranslations('changeBriefing.recheck');
  const headingId = useId();
  const { recheck, availability, mapCheck } = reading;
  const { triage, settled } = board;
  const busy = reading.reading || board.readingCauses;
  const unmeasured = UNMEASURED.has(availability);
  const remaining = triage.total;
  const allSettled = !busy && remaining === 0 && settled > 0;
  const nothingIsDue = !busy && remaining === 0 && settled === 0 && !unmeasured && availability !== 'reading' && mapCheck?.found.state !== 'failed';
  const [chosen, setChosen] = useState<string | null>(null);
  const selection = useSelection(board, chosen);
  const onlyGone = remaining > 0 && triage.tidy.count === 0 && triage.first.groups.every((group) => group.kind === 'gone');
  const checkGroups = recheck.groups.filter(isCheckGroup);
  return <section aria-labelledby={headingId} aria-busy={busy} data-testid="recheck-section" data-recheck-total={busy ? undefined : remaining} className="space-y-6 pt-6">
    {remaining > 0 || allSettled ? <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1">
        <h2 id={headingId} className="text-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [word-break:keep-all]">
          {allSettled ? t('allSettled') : t('lede', { count: remaining })}
        </h2>
        {allSettled ? null : <p className="mt-1.5 max-w-[46em] text-body-lg text-[color:var(--color-text-tertiary)]">{t(onlyGone ? 'ledeWhyGone' : 'ledeWhy')}</p>}
      </div>
      <Progress done={settled} total={remaining + settled} />
    </header> : <h2 id={headingId} className="sr-only">{t('title')}</h2>}
    {allSettled ? <Button variant="outline" size="md" data-testid="recheck-see-merged" onClick={onSeeMerged}>{t('seeMerged')}</Button> : null}
    {nothingIsDue ? <p data-testid="recheck-empty" className="text-body text-[color:var(--color-text-secondary)]">{t('empty')}</p> : null}
    {board.causesUnread && remaining > 0 ? <p role="status" data-testid="recheck-causes-unread" className="text-body text-[color:var(--color-danger-text)]">{t('causesUnread')}</p> : null}
    {unmeasured ? <p data-testid="recheck-unmeasured" className="text-body text-[color:var(--color-text-secondary)]">{t('unmeasured')}</p> : null}
    {remaining > 0 ? <div className="grid items-start gap-6 grid-cols-[minmax(0,1fr)_18.75rem] xl:grid-cols-[minmax(0,1fr)_22.5rem]">
      <div className="min-w-0 space-y-6">
        <TriageTierSection tier={triage.first} board={board} selectedKey={selection.key} onSelect={(row) => setChosen(rowKey(row))} />
        <TriageTierSection tier={triage.tidy} board={board} selectedKey={selection.key} onSelect={(row) => setChosen(rowKey(row))} />
      </div>
      <aside aria-label={selection.row?.name} className="rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] sticky top-[calc(var(--app-title-bar-height)+var(--page-toolbar-height)+1rem)]">
        <RecheckDetailPane row={selection.row} group={selection.group} place={selection.place} board={board} />
      </aside>
    </div> : <>
      <TriageTierSection tier={triage.first} board={board} selectedKey={null} onSelect={() => undefined} />
      <TriageTierSection tier={triage.tidy} board={board} selectedKey={null} onSelect={() => undefined} />
    </>}
    {mapCheck ? <MapCheckFindings mapCheck={mapCheck}>{checkGroups.map((group) => <CheckGroupList key={group.reason} group={group} />)}</MapCheckFindings> : null}
  </section>;
}

/** The chosen row while it is listed, else the first row of the first tier that has one. */
function useSelection(board: RecheckBoard, chosen: string | null): { key: string | null; row: RecheckRow | null; group: TriageGroup | null; place: PressPlace | null } {
  const titleOf = useGroupTitle();
  const kind = useKindLabel();
  const locale = useLocale();
  const t = useTranslations('changeBriefing.recheck');
  const found = findSelection(board.triage, chosen);
  if (!found) return { key: null, row: null, group: null, place: null };
  const { tier, group, row } = found;
  const meta = group.kind === 'change' && group.committedAt ? t('causeMeta', { kind: kind(group.type), date: shortDate(locale, new Date(group.committedAt)) }) : '';
  return { key: rowKey(row), row, group, place: { groupKey: group.key, tier: tier.tier, title: titleOf(group), meta } };
}

/** O(rows): the chosen row's place, else the first row listed. */
function findSelection(triage: RecheckBoard['triage'], chosen: string | null) {
  const tiers = [triage.first, triage.tidy];
  for (const tier of tiers) for (const group of tier.groups) for (const row of group.rows) if (rowKey(row) === chosen) return { tier, group, row };
  for (const tier of tiers) for (const group of tier.groups) if (group.rows[0]) return { tier, group, row: group.rows[0] };
  return null;
}

function Progress({ done, total }: { done: number; total: number }) {
  const t = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const share = total > 0 ? done / total : 0;
  return <div data-testid="recheck-progress" className="w-[16.25rem] max-w-full flex-none">
    <div className="flex items-baseline justify-between text-label">
      <span className="text-[color:var(--color-text-tertiary)]">{t('progress', { done, total })}</span>
      <span className="font-mono tabular-nums text-[color:var(--color-text-quaternary)]">{new Intl.NumberFormat(locale, { style: 'percent' }).format(share)}</span>
    </div>
    <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={t('progress', { done, total })}
      className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[color:var(--color-indigo-a16)]">
      <div className="h-full origin-left bg-[color:var(--color-text-secondary)] transition-transform duration-[var(--motion-base)]" style={{ transform: `scaleX(${share})` }} />
    </div>
  </div>;
}
