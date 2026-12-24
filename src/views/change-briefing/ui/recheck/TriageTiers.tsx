import { useEffect, useId, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { Chip, RowButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { RecheckRow } from '../../model/recheck';
import { canMarkStillTrue, rowKey, rowScope, type TierName, type TriageGroup, type TriageTier } from '../../model/recheck-triage';
import type { BoardNotice, PressPlace, ScopedPress } from '../../model/recheck-desk';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { shortDate, useChangeLine, useGroupTitle, useKindLabel, useRowLine } from './recheck-copy';
import { EvidenceChanges } from './EvidenceChanges';
import { NoticeLine } from './NoticeLine';

/** Rows a group shows before Show more. */
const ROWS_SHOWN = 6;
/** Names a closed group's header previews. */
const PEEK_NAMES = 3;

const CARD = 'overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]';
/** The concept's name over the reason it is listed, and the press. */
const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3';

const NOTICE = 'px-3 pb-2 pl-9';
/** Why a press left a row, which its closed or shortened group says for it. */
const LEFT_KINDS = ['uncommitted', 'unmarkable', 'code-moved', 'read-now'] as const;

export interface TierProps {
  tier: TriageTier;
  board: RecheckBoard;
  selectedKey: string | null;
  onSelect: (row: RecheckRow) => void;
}

/** One tier: its heading and note, then a card per group of several; a group of one is its row alone. A group settled whole keeps its place; what was settled under one no longer listed follows. */
export function TriageTierSection({ tier, board, selectedKey, onSelect }: TierProps) {
  const t = useTranslations('changeBriefing.recheck');
  const headingId = useId();
  const groupMeta = useGroupMeta();
  const titleOf = useGroupTitle();
  const presses = Object.entries(board.presses);
  const isCard = (group: TriageGroup) => group.rows.length !== 1 || presses.some(([, press]) => press.place.groupKey === group.key);
  const shownKeys = new Set(tier.groups.map((group) => group.key));
  const settledOnly = presses.filter(([, press]) => press.place.tier === tier.tier && !shownKeys.has(press.place.groupKey));
  if (tier.groups.length === 0 && settledOnly.length === 0) return null;
  const [firstLeft] = tier.groups.filter((group) => group.rows.length > 0);
  const hasBulk = tier.groups.some((group) => isCard(group) && bulkOf(tier.tier, group, board).length > 0);
  const firstChange = tier.groups.find((group) => group.kind === 'change' && group.rows.length > 0)?.key;
  return <section aria-labelledby={headingId} data-testid={`recheck-tier-${tier.tier}`} className="space-y-2">
    <div className="space-y-1">
      <h3 id={headingId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {t(tier.tier === 'first' ? 'firstHeader' : 'tidyHeader')}
      </h3>
      <p className="text-label text-[color:var(--color-text-tertiary)]">{t(tier.tier === 'first' ? 'firstNote' : 'tidyNote')}{hasBulk ? ` ${t('bulkNote')}` : ''}</p>
    </div>
    <div className="space-y-2">
      {tier.groups.map((group) => !isCard(group) ? <LoneRow key={group.key} tier={tier.tier} group={group} board={board}
        selectedKey={selectedKey} onSelect={onSelect} title={titleOf(group)} meta={groupMeta(group)} /> : <GroupCard key={group.key} tier={tier.tier} group={group} board={board} selectedKey={selectedKey} onSelect={onSelect}
        title={titleOf(group)} meta={groupMeta(group)} defaultOpen={tier.tier === 'first' && (group.kind === 'reason' || group.key === firstChange || group === firstLeft)} />)}
      {[...new Set(settledOnly.map(([, press]) => press.scope))].map((scope) => <SettledCard key={scope} presses={settledOnly.filter(([, press]) => press.scope === scope)} board={board} />)}
    </div>
  </section>;
}

/** The rows a group's one press marks and commits together: only code that was tidied is answered in one press. */
function bulkOf(tier: TierName, group: TriageGroup, board: RecheckBoard): RecheckRow[] {
  return tier === 'tidy' && board.canWrite && board.hold === null ? group.rows.filter((row) => canMarkStillTrue(row) && !board.uncommitted.has(row.docSlug!)) : [];
}

type Presses = readonly (readonly [string, ScopedPress])[];

/** A card with no row left: what was settled in it, each with its Undo. */
function SettledCard({ presses, board }: { presses: Presses; board: RecheckBoard }) {
  return <div className={CARD}>
    <DoneLines presses={presses} board={board} />
    <PressNotices presses={presses} board={board} />
  </div>;
}

/** One line for each press, so the count beside an Undo is what that Undo takes back. */
function DoneLines({ presses, board, under }: { presses: Presses; board: RecheckBoard; under?: string }) {
  return presses.map(([id, press]) => {
    const whole = press.scope === press.place.groupKey;
    return <DoneLine key={id} id={id} press={press} board={board} title={whole ? (under ?? press.place.title) : press.names.join(', ')} meta={whole && under === undefined ? press.place.meta : ''} />;
  });
}

function PressNotices({ presses, board, also }: { presses: Presses; board: RecheckBoard; also?: string }) {
  const scopes = new Set([...presses.flatMap(([id, press]) => [id, press.scope]), ...(also === undefined ? [] : [also])]);
  const allOf = (field: 'rewritten' | 'diskDiffers') => [...new Set(presses.flatMap(([, press]) => press[field]))];
  const savedMeanwhile = [{ kind: 'rewritten', names: allOf('rewritten') }, { kind: 'disk-differs', names: allOf('diskDiffers') }] as const;
  return <>
    {savedMeanwhile.map((notice) => (notice.names.length > 0 ? <NoticeLine key={notice.kind} notice={notice} className={NOTICE} /> : null))}
    {[...scopes].map((scope) => <NoticeFor key={scope} notice={board.notices[scope]} />)}
  </>;
}

function useGroupMeta(): (group: TriageGroup) => string {
  const t = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const kind = useKindLabel();
  return (group) => group.kind === 'change' && group.committedAt
    ? t('causeMeta', { kind: kind(group.type), date: shortDate(locale, new Date(group.committedAt)) })
    : '';
}

function ToDecideDot() {
  return <span aria-hidden className="size-2 flex-none rounded-full bg-[color:var(--color-status-warning)]" />;
}

/** How a person left a group, for their return to the screen. */
interface KeptFold { open: boolean; showAll: boolean }

const namesOf = (rows: readonly RecheckRow[]) => rows.map((row) => row.name).join(', ');

/** A group of one row, without a box: the concept, then the change or the reason that lists it. */
function LoneRow({ tier, group, board, selectedKey, onSelect, title, meta }: {
  tier: TierName; group: TriageGroup; board: RecheckBoard; selectedKey: string | null; onSelect: (row: RecheckRow) => void; title: string; meta: string;
}) {
  const rowLine = useRowLine(board.areaOf);
  const changeLine = useChangeLine();
  const row = group.rows[0]!;
  const told = (row.behind ?? row).commit;
  const isChange = group.kind === 'change' || group.kind === 'other';
  const line = (isChange && changeLine(told ? board.triage.changes.get(told) : undefined)) || rowLine(row);
  const edited = Object.values(board.notices).some((notice) => notice.kind === 'edited' && notice.keys.includes(rowKey(row)));
  return <div data-testid="recheck-group" data-group-kind={group.kind} data-reason={group.reason} className="overflow-hidden rounded-card">
    <TriageRow row={row} line={line} label={group.reason === 'raised' ? title : undefined} isLone selected={selectedKey === rowKey(row)} edited={edited} board={board}
      place={{ groupKey: group.key, tier, title, meta }} onSelect={onSelect} />
    <NoticeFor notice={board.notices[group.key]} isLone />
  </div>;
}

function GroupCard({ tier, group, board, selectedKey, onSelect, title, meta, defaultOpen }: {
  tier: TierName; group: TriageGroup; board: RecheckBoard; selectedKey: string | null; onSelect: (row: RecheckRow) => void;
  title: string; meta: string; defaultOpen: boolean;
}) {
  const t = useTranslations('changeBriefing.recheck');
  const tDigest = useTranslations('changeDigest');
  const rowLine = useRowLine(board.areaOf);
  const listId = useId();
  // A row chosen before a visit elsewhere is in sight on the way back, wherever its group ends.
  const chosenAt = useState(() => group.rows.findIndex((row) => rowKey(row) === selectedKey))[0];
  const memory = `${useVaultSessionIdentityScope()}:recheck-group:${group.key}`;
  const [kept] = useState(() => readArrivalMemory<KeptFold>(memory));
  const [openByDefault] = useState(defaultOpen);
  const [open, setOpen] = useState(kept?.open ?? (defaultOpen || chosenAt >= 0));
  const [showAll, setShowAll] = useState(kept?.showAll === true || chosenAt >= ROWS_SHOWN);
  // The selection moved on into this group, so its row is drawn, however the group stood.
  const [shownKey, setShownKey] = useState(selectedKey);
  if (shownKey !== selectedKey) {
    setShownKey(selectedKey);
    const at = group.rows.findIndex((row) => rowKey(row) === selectedKey);
    if (at >= 0) setOpen(true);
    if (at >= ROWS_SHOWN) setShowAll(true);
  }
  // A group left as the list opens it is not kept, so the list still says which one opens first.
  useEffect(() => {
    if (open === openByDefault && !showAll && readArrivalMemory(memory) === undefined) return;
    writeArrivalMemory<KeptFold>(memory, { open, showAll });
  }, [memory, open, openByDefault, showAll]);
  const place: PressPlace = { groupKey: group.key, tier, title, meta };
  const bulk = bulkOf(tier, group, board);
  const presses = Object.entries(board.presses).filter(([, press]) => press.place.groupKey === group.key);
  if (group.rows.length === 0) return <SettledCard presses={presses} board={board} />;
  const edited = new Set(Object.values(board.notices).flatMap((notice) => (notice.kind === 'edited' ? notice.keys : [])));
  const rows = showAll ? group.rows : group.rows.slice(0, ROWS_SHOWN);
  // A row that is not drawn cannot say itself why it was left.
  const undrawn = open ? group.rows.slice(rows.length) : group.rows;
  const editedNames = namesOf(undrawn.filter((row) => edited.has(rowKey(row))));
  const leftBy = (kind: (typeof LEFT_KINDS)[number]) => namesOf(undrawn.filter((row) => board.notices[rowScope(row)]?.kind === kind));
  return <div data-testid="recheck-group" data-group-kind={group.kind} data-reason={group.reason} className={CARD}>
    <div className="flex min-h-10 items-center gap-2 pr-3">
      <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}
        className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 pl-3 text-left outline-offset-[-2px]">
        {open ? <ChevronDown size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]" />
          : <ChevronRight size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]" />}
        {group.reason === 'raised' ? <ToDecideDot /> : null}
        <span className="min-w-0 flex-1 py-1.5">
          {open ? null : <span className="block truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{namesOf(group.rows.slice(0, PEEK_NAMES))}</span>}
          <span className="flex min-w-0 gap-1.5 text-label text-[color:var(--color-text-tertiary)]">
            <span data-testid="recheck-group-title" className="truncate" title={title}>{title}</span>
            {meta ? <span className="flex-none whitespace-nowrap">· {meta}</span> : null}
          </span>
        </span>
        <span className="flex-none font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]">{group.rows.length}</span>
      </button>
      {bulk.length > 0 ? <Chip size="sm" data-testid="recheck-all-still-true" disabled={board.busy.has(group.key)} hoverSurface="lift" hoverInk="strong"
        onClick={() => board.settle(group.key, bulk, place)}>{t('allStillTrue', { count: bulk.length })}</Chip> : null}
    </div>
    <DoneLines presses={presses} board={board} under={title} />
    <PressNotices presses={presses} board={board} also={group.key} />
    {editedNames ? <p className={cn(NOTICE, 'text-label text-[color:var(--color-text-secondary)]')}>{`${editedNames}: ${t('skippedEdited')}`}</p> : null}
    {LEFT_KINDS.map((kind) => (leftBy(kind) ? <NoticeLine key={kind} notice={{ kind, name: leftBy(kind) }} className={NOTICE} /> : null))}
    {open ? <ul id={listId} className="border-t border-[color:var(--color-border-soft)]">
      {rows.map((row) => <li key={rowKey(row)} className="border-t border-[color:var(--color-border-soft)] first:border-t-0">
        <TriageRow row={row} line={rowLine(row)} selected={selectedKey === rowKey(row)} edited={edited.has(rowKey(row))} board={board} place={place} onSelect={onSelect} />
      </li>)}
      {!showAll && group.rows.length > ROWS_SHOWN ? <li className="border-t border-[color:var(--color-border-soft)]">
        <RowButton size="sm" tone="default" hoverInk="strong" className="min-h-8 pl-9 text-label" onClick={() => setShowAll(true)}>
          {tDigest('more', { count: group.rows.length - ROWS_SHOWN })}
        </RowButton>
      </li> : null}
    </ul> : null}
  </div>;
}

/** `label` names an open question where no card's header does; `isLone` has no header to stand in from. */
function TriageRow({ row, line, label, isLone = false, selected, edited, board, place, onSelect }: {
  row: RecheckRow; line: string; label?: string; isLone?: boolean; selected: boolean; edited: boolean; board: RecheckBoard; place: PressPlace; onSelect: (row: RecheckRow) => void;
}) {
  const t = useTranslations('changeBriefing.recheck');
  const scope = rowScope(row);
  const markable = canMarkStillTrue(row) && board.canWrite && board.hold === null && !board.uncommitted.has(row.docSlug!);
  // While Git is still asked, the block waits, so it is drawn once with every commit.
  const moved = selected && board.canWrite && !board.awaiting.has(rowKey(row)) ? [row, row.alsoMoved].find((told) => told && canMarkStillTrue(told)) : undefined;
  const commits = moved ? board.commitsBehind(moved) : [];
  return <div data-testid="recheck-row" data-reason={row.reason} data-selected={selected || undefined}
    className={cn('group/row relative scroll-mt-32 scroll-mb-4 pr-3', selected && 'bg-[color:var(--color-indigo-a16)]')}>
    <div className={cn(ROW_GRID, 'min-h-[2.125rem]')}>
      <RowButton aria-pressed={selected} hoverSurface="lift" onClick={() => onSelect(row)}
        className={cn('block min-h-[2.125rem] py-2 text-left', isLone ? 'pl-3' : 'pl-9')}>
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" title={row.name}>{row.name}</span>
          {label === undefined ? null : <span className="flex flex-none items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)]"><ToDecideDot />{label}</span>}
        </span>
        <span className="mt-0.5 line-clamp-3 max-w-[72ch] text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere] [word-break:keep-all]" title={(row.behind ?? row).path ?? line}>{line}</span>
      </RowButton>
      <span className="justify-self-end">
        {markable ? <Chip size="sm" data-testid="recheck-still-true" aria-label={t('stillTrueLabel', { concept: row.name })} disabled={board.busy.has(scope) || board.awaiting.has(rowKey(row))}
          hoverSurface="lift" hoverInk="strong"
          className={cn(!selected && 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100')}
          onClick={() => board.settle(scope, [row], place)}>{t('stillTrue')}</Chip> : null}
      </span>
    </div>
    {edited ? <p className={cn('pb-2 text-label text-[color:var(--color-text-secondary)]', isLone ? 'pl-3' : 'pl-9')}>{t('skippedEdited')}</p> : null}
    <NoticeFor notice={board.notices[scope]} isLone={isLone} />
    {moved && commits.length > 0 ? <div className={cn('pb-3', isLone ? 'pl-3' : 'pl-9')}><EvidenceChanges key={commits[0]} row={moved} commits={commits} /></div> : null}
  </div>;
}

/** A press that settled rows here: what it marked, with the Undo that takes it back. */
export function DoneLine({ id, press, board, title, meta }: { id: string; press: ScopedPress; board: RecheckBoard; title: string; meta: string }) {
  const t = useTranslations('changeBriefing.recheck');
  return <div data-testid="recheck-settled" className="flex min-h-10 items-center gap-2.5 border-t border-[color:var(--color-border-soft)] px-3 first:border-t-0">
    <DoneMark />
    {title ? <span className="min-w-0 truncate text-body text-[color:var(--color-text-secondary)]">{title}</span> : null}
    {meta ? <span className="flex-none text-label text-[color:var(--color-text-tertiary)]">{meta}</span> : null}
    <span className={cn('min-w-0 flex-1 truncate text-label text-[color:var(--color-text-tertiary)]', title && 'text-right')} role="status">{t('settled', { count: press.rows.length })}</span>
    <Chip size="sm" data-testid="recheck-undo" disabled={board.busy.has(id)} hoverSurface="lift" hoverInk="strong" onClick={() => board.undo(id)}>{t('undo')}</Chip>
  </div>;
}

function DoneMark() {
  return <span aria-hidden className="flex size-3.5 flex-none items-center justify-center rounded-full bg-[color:var(--color-status-success)] text-[color:var(--color-text-on-accent)]">
    <Check size={ICON_SIZE.sm - 2} strokeWidth={3} />
  </span>;
}

/** The newest press that still stands, beside the next row to judge: its own line may be out of sight in the list. */
export function LastPress({ board }: { board: RecheckBoard }) {
  const t = useTranslations('changeBriefing.recheck');
  const last = Object.entries(board.presses).at(-1);
  if (!last) return null;
  const [id, press] = last;
  return <div data-testid="recheck-last-press" className={CARD}><div className="flex items-center gap-2.5 px-3 py-2.5">
    <DoneMark />
    <span className="min-w-0 flex-1">
      <span className="block truncate text-body text-[color:var(--color-text-primary)]">{press.names.join(', ')}</span>
      <span className="block text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{t('settled', { count: press.rows.length })}</span>
    </span>
    <Chip size="sm" data-testid="recheck-last-undo" disabled={board.busy.has(id)} hoverSurface="lift" hoverInk="strong" onClick={() => board.undo(id)}>{t('undo')}</Chip>
  </div><NoticeFor notice={board.notices[id]} isLone /></div>;
}

function NoticeFor({ notice, isLone = false }: { notice: BoardNotice | undefined; isLone?: boolean }) {
  if (!notice) return null;
  return <NoticeLine notice={notice} className={cn(NOTICE, isLone && 'pl-3')} />;
}
