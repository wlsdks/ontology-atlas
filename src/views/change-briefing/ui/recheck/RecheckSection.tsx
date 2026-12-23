import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import type { MapEvidenceAvailability } from '@/features/vault-ontology';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { MAP_CHECK_REASONS, type RecheckGroup, type RecheckRow } from '../../model/recheck';
import { canMarkStillTrue, rowKey, staleParts, type RecheckTriage, type TierName, type TriageGroup } from '../../model/recheck-triage';
import type { PressPlace } from '../../model/recheck-desk';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { RecheckReading } from '../../model/use-recheck';
import { CheckGroupList } from './CheckGroupList';
import { HoldNote } from './HoldNote';
import { MapCheckFindings } from './MapCheckFindings';
import { RecheckDetailPane } from './RecheckDetailPane';
import { shortDate, useGroupTitle, useKindLabel } from './recheck-copy';
import { TriageTierSection } from './TriageTiers';

/** Why no comparison was made, for the states that have a next step; `app-only` has no Git. */
const UNMEASURED: Partial<Record<MapEvidenceAvailability, 'unmeasured' | 'unmeasuredNoGit'>> = { 'no-paths': 'unmeasured', unreadable: 'unmeasuredNoGit' };
const OPEN_MAP = controlClass({ shape: 'chip', size: 'md', hoverSurface: 'lift', hoverInk: 'strong', className: 'flex-none border-[color:var(--color-border-soft)]' });
const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

type CheckGroup = RecheckGroup & { reason: 'names-gone' | 'area-behind' };
const isCheckGroup = (group: RecheckGroup): group is CheckGroup => MAP_CHECK_REASONS.has(group.reason);

/**
 * Recheck's first tab: how many parts of the map may be out of date and how many are settled, the
 * two tiers grouped by the change behind them, and the selected part in a side pane.
 */
export function RecheckSection({ reading, board, onOpenFolder, onSeeMerged }: {
  reading: RecheckReading;
  board: RecheckBoard;
  /** Null for the example, which has no folder to change. */
  onOpenFolder: (() => void) | null;
  onSeeMerged: () => void;
}) {
  const t = useTranslations('changeBriefing.recheck');
  const codeFolder = useTranslations('codeFolder');
  const locale = useLocale();
  const headingId = useId();
  const { recheck, availability, mapCheck, searched, unreached } = reading;
  const { triage, settled } = board;
  const busy = reading.reading || board.readingCauses;
  const unmeasured = unreached.length > 0 ? undefined : UNMEASURED[availability];
  const remaining = triage.total;
  const allSettled = !busy && remaining === 0 && settled > 0;
  const nothingIsDue = !busy && remaining === 0 && settled === 0 && !unmeasured && unreached.length === 0 && mapCheck?.found.state !== 'failed';
  const [chosen, setChosen] = useArrivalMemory<string | null>(`${useVaultSessionIdentityScope()}:recheck-chosen`, null);
  const list = useRef<HTMLDivElement>(null);
  const moveOnTo = useCallback((key: string) => {
    list.current?.querySelector('[data-testid="recheck-row"][data-selected]')?.scrollIntoView({ block: 'nearest' });
    setChosen(key);
  }, [setChosen]);
  const selection = useSelection(board, chosen, moveOnTo);
  const select = (row: RecheckRow) => setChosen(rowKey(row));
  const { gone, moved } = staleParts(triage);
  const onlyGone = remaining > 0 && gone === remaining;
  const isConnected = searched.some((source) => source.connected);
  /* More files missing than found says the map stands beside the wrong code before it says each file is gone. */
  const doubtsFolder = !busy && !isConnected && onOpenFolder !== null && gone > moved + reading.intact;
  const why = onlyGone ? t(searched.length > 1 ? 'lookedInSeveral' : isConnected ? 'lookedInConnected' : 'lookedIn', { folder: new Intl.ListFormat(locale).format(searched.map((source) => folderName(source.root))) })
    : gone > 0 ? t('ledeWhyMixed', { gone })
      : moved === remaining ? t('ledeWhy') : null;
  const checkGroups = recheck.groups.filter(isCheckGroup);
  if (reading.unread || board.ungrouped) return <section aria-labelledby={headingId} aria-busy data-testid="recheck-section" className="pt-6">
    <h2 id={headingId} className="sr-only">{t('title')}</h2>
    <p role="status" data-testid="recheck-unread" className="text-body text-[color:var(--color-text-tertiary)]">{t('listReading')}</p>
  </section>;
  return <section aria-labelledby={headingId} aria-busy={busy} data-testid="recheck-section" data-recheck-total={busy ? undefined : remaining} className="space-y-6 pt-6">
    {remaining > 0 || allSettled ? <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1">
        <h2 id={headingId} className="text-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [word-break:keep-all]">
          {allSettled ? t('allSettled') : t(onlyGone ? 'ledeGone' : 'lede', { count: remaining })}
        </h2>
        {allSettled || why === null ? null : <p className="mt-1.5 max-w-[46em] text-body-lg text-[color:var(--color-text-tertiary)]">{why}</p>}
      </div>
      <Progress done={settled + board.checked} total={remaining + settled} />
    </header> : <h2 id={headingId} className="sr-only">{t('title')}</h2>}
    {doubtsFolder ? <div data-testid="recheck-right-folder" className="flex items-center justify-between gap-6 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-[var(--card-pad)]">
      <p className="min-w-0 text-body text-[color:var(--color-text-primary)] [word-break:keep-all]">{t('rightFolder')}</p>
      <Button variant="outline" size="md" className="flex-none" onClick={onOpenFolder}>{t('openOther')}</Button>
    </div> : null}
    {allSettled ? <Button variant="outline" size="md" data-testid="recheck-see-merged" onClick={onSeeMerged}>{t('seeMerged')}</Button> : null}
    {nothingIsDue ? <p data-testid="recheck-empty" className="text-body text-[color:var(--color-text-secondary)]">{t('empty')}</p> : null}
    {board.causesUnread && remaining > 0 ? <p role="status" data-testid="recheck-causes-unread" className="text-body text-[color:var(--color-danger-text)]">{t('causesUnread')}</p> : null}
    {unreached.length > 0 ? <div data-testid="recheck-code-unreached" className="flex items-center gap-6">
      <p className="min-w-0 max-w-[72ch] text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">
        {unreached[0]!.root === '' ? t('codeUnreadRecord') : t('codeUnreached', { folder: new Intl.ListFormat(locale).format(unreached.map((source) => folderName(source.root))) })}
      </p>
      <Button variant="outline" size="md" className="flex-none" onClick={onSeeMerged}>{codeFolder('connect')}</Button>
    </div> : null}
    {unmeasured ? <div data-testid="recheck-unmeasured" className="flex items-center gap-6">
      <p className="min-w-0 max-w-[72ch] text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t(unmeasured)}</p>
      {unmeasured === 'unmeasured' ? <Link to="/$locale/topology/" className={OPEN_MAP}>{t('openMap')}</Link>
        : onOpenFolder ? <Button variant="outline" size="md" className="flex-none" onClick={onOpenFolder}>{t('openOther')}</Button> : null}
    </div> : null}
    {board.canWrite && board.hold !== null && listedRows(triage).some(({ row }) => canMarkStillTrue(row)) ? <HoldNote hold={board.hold} /> : null}
    {remaining > 0 ? <div className="grid items-start gap-6 grid-cols-[minmax(0,1fr)_18.75rem] xl:grid-cols-[minmax(0,1fr)_22.5rem]">
      <div ref={list} className="min-w-0 space-y-6">
        <TriageTierSection tier={triage.first} board={board} selectedKey={selection.key} onSelect={select} />
        <TriageTierSection tier={triage.tidy} board={board} selectedKey={selection.key} onSelect={select} />
      </div>
      <aside aria-label={selection.row?.name} className="rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] sticky top-[calc(var(--app-title-bar-height)+var(--page-toolbar-height)+1rem)]">
        <RecheckDetailPane row={selection.row} place={selection.place} board={board} />
      </aside>
    </div> : <>
      <TriageTierSection tier={triage.first} board={board} selectedKey={null} onSelect={() => undefined} />
      <TriageTierSection tier={triage.tidy} board={board} selectedKey={null} onSelect={() => undefined} />
    </>}
    {mapCheck ? <MapCheckFindings mapCheck={mapCheck}>{checkGroups.map((group) => <CheckGroupList key={group.reason} group={group} />)}</MapCheckFindings> : null}
  </section>;
}

interface Listed { key: string; tier: TierName; group: TriageGroup; row: RecheckRow }

/** Every row in the order the list draws them. O(rows). */
function listedRows(triage: RecheckTriage): Listed[] {
  return [triage.first, triage.tidy].flatMap(({ tier, groups }) => groups.flatMap((group) => group.rows.map((row) => ({ key: rowKey(row), tier, group, row }))));
}

/** What stands in the place of `gone`: the next row of the list as it stood, else the one before. O(rows). */
function neighbourOf(gone: string, stood: readonly string[], listed: readonly Listed[]): Listed | undefined {
  const at = stood.indexOf(gone);
  if (at < 0) return undefined;
  const byKey = new Map(listed.map((entry) => [entry.key, entry]));
  const near = [...stood.slice(at + 1), ...stood.slice(0, at).reverse()].find((key) => byKey.has(key));
  return near === undefined ? undefined : byKey.get(near);
}

/**
 * The chosen row while it is listed; once it is settled, the row that followed it in the list as it
 * stood, which `moveOnTo` brings in sight and makes the chosen one; else the first row.
 */
function useSelection(board: RecheckBoard, chosen: string | null, moveOnTo: (key: string) => void): { key: string | null; row: RecheckRow | null; place: PressPlace | null } {
  const titleOf = useGroupTitle();
  const kind = useKindLabel();
  const locale = useLocale();
  const t = useTranslations('changeBriefing.recheck');
  const { triage } = board;
  const listed = listedRows(triage);
  const [stood, setStood] = useState<{ triage: RecheckTriage; key: string | null; order: readonly string[] } | null>(null);
  const kept = listed.find((entry) => entry.key === chosen);
  const left = stood !== null && stood.key !== null && !listed.some((entry) => entry.key === stood.key) ? stood.key : null;
  const next = kept === undefined && left !== null ? neighbourOf(left, stood!.order, listed) : undefined;
  const found = kept ?? next ?? listed[0];
  const nextKey = next?.key;
  useLayoutEffect(() => {
    if (nextKey !== undefined) moveOnTo(nextKey);
  }, [moveOnTo, nextKey]);
  // Until the next row is the chosen one, the list as it stood is what says which it is.
  if (nextKey === undefined && (stood?.triage !== triage || stood.key !== (found?.key ?? null))) {
    setStood({ triage, key: found?.key ?? null, order: listed.map((entry) => entry.key) });
  }
  if (!found) return { key: null, row: null, place: null };
  const { key, tier, group, row } = found;
  const meta = group.kind === 'change' && group.committedAt ? t('causeMeta', { kind: kind(group.type), date: shortDate(locale, new Date(group.committedAt)) }) : '';
  return { key, row, place: { groupKey: group.key, tier, title: titleOf(group), meta } };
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
