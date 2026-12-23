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
import { shortDate, useGroupTitle, useKindLabel, useRowLine } from './recheck-copy';
import { NoticeLine } from './NoticeLine';

/** Rows a group shows before Show more. */
const ROWS_SHOWN = 6;
/** Names a closed group's header previews. */
const PEEK_NAMES = 3;

const CARD = 'overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]';
/** Name, plain line capped near 40 characters so the row's action stays near its text, and the action. */
/** Name, reason, press; below `xl` the reason stands under the name, where one line holds it. */
const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 xl:grid-cols-[minmax(7.5rem,12.5rem)_minmax(0,40ch)_auto]';

const NOTICE = 'px-3 pb-2 pl-9';

export interface TierProps {
  tier: TriageTier;
  board: RecheckBoard;
  selectedKey: string | null;
  onSelect: (row: RecheckRow) => void;
}

/** One tier: its heading and note, then a card per group. A group settled whole keeps its place; what was settled under one no longer listed follows. */
export function TriageTierSection({ tier, board, selectedKey, onSelect }: TierProps) {
  const t = useTranslations('changeBriefing.recheck');
  const headingId = useId();
  const groupMeta = useGroupMeta();
  const titleOf = useGroupTitle();
  const shownKeys = new Set(tier.groups.map((group) => group.key));
  const settledOnly = Object.entries(board.presses).filter(([, press]) => press.place.tier === tier.tier && !shownKeys.has(press.place.groupKey));
  if (tier.groups.length === 0 && settledOnly.length === 0) return null;
  const [firstLeft] = tier.groups.filter((group) => group.rows.length > 0);
  const firstChange = tier.groups.find((group) => group.kind === 'change' && group.rows.length > 0)?.key;
  return <section aria-labelledby={headingId} data-testid={`recheck-tier-${tier.tier}`} className="space-y-2">
    <div className="space-y-1">
      <h3 id={headingId} className="text-title font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">
        {t(tier.tier === 'first' ? 'firstHeader' : 'tidyHeader', { count: tier.count })}
      </h3>
      <p className="text-label text-[color:var(--color-text-tertiary)]">{t(tier.tier === 'first' ? 'firstNote' : 'tidyNote')}</p>
    </div>
    <div className="space-y-2">
      {tier.groups.map((group) => <GroupCard key={group.key} tier={tier.tier} group={group} board={board} selectedKey={selectedKey} onSelect={onSelect}
        title={titleOf(group)} meta={groupMeta(group)} defaultOpen={tier.tier === 'first' && (group.kind === 'reason' || group.key === firstChange || group === firstLeft)} />)}
      {[...new Set(settledOnly.map(([, press]) => press.scope))].map((scope) => <SettledCard key={scope} presses={settledOnly.filter(([, press]) => press.scope === scope)} board={board} />)}
    </div>
  </section>;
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
  const allOf = (field: 'rewritten' | 'diskDiffers' | 'alsoCommitted') => [...new Set(presses.flatMap(([, press]) => press[field]))];
  const byHook = [{ kind: 'rewritten', names: allOf('rewritten') }, { kind: 'disk-differs', names: allOf('diskDiffers') }, { kind: 'also-committed', names: allOf('alsoCommitted') }] as const;
  return <>
    {byHook.map((notice) => (notice.names.length > 0 ? <NoticeLine key={notice.kind} notice={notice} className={NOTICE} /> : null))}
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

/** How a person left a group, for their return to the screen. */
interface KeptFold { open: boolean; showAll: boolean }

const namesOf = (rows: readonly RecheckRow[]) => rows.map((row) => row.name).join(', ');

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
  const markable = group.rows.filter(canMarkStillTrue);
  const bulk = tier === 'tidy' && markable.length > 0 && board.canWrite && board.hold === null;
  const presses = Object.entries(board.presses).filter(([, press]) => press.place.groupKey === group.key);
  if (group.rows.length === 0) return <SettledCard presses={presses} board={board} />;
  const edited = new Set(Object.values(board.notices).flatMap((notice) => (notice.kind === 'edited' ? notice.keys : [])));
  const rows = showAll ? group.rows : group.rows.slice(0, ROWS_SHOWN);
  // A row that is not drawn cannot say itself why it was left.
  const undrawn = open ? group.rows.slice(rows.length) : group.rows;
  const editedNames = namesOf(undrawn.filter((row) => edited.has(rowKey(row))));
  const leftBy = (kind: 'code-moved' | 'read-now') => namesOf(undrawn.filter((row) => board.notices[rowScope(row)]?.kind === kind));
  const showsCount = group.kind === 'change' || group.kind === 'gone';
  return <div data-testid="recheck-group" data-group-kind={group.kind} data-reason={group.reason} className={CARD}>
    <div className="flex min-h-10 items-center gap-2 pr-3">
      <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}
        className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 pl-3 text-left outline-offset-[-2px]">
        {open ? <ChevronDown size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]" />
          : <ChevronRight size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]" />}
        {group.reason === 'raised' ? <span aria-hidden className="size-2 flex-none rounded-full bg-[color:var(--color-status-warning)]" /> : null}
        <span data-testid="recheck-group-title" className="truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</span>
        {meta ? <span className="flex-none whitespace-nowrap text-label text-[color:var(--color-text-tertiary)]">{meta}</span> : null}
        <span className="min-w-0 flex-1 truncate text-right text-label text-[color:var(--color-text-quaternary)]">
          {open ? null : group.rows.slice(0, PEEK_NAMES).map((row) => row.name).join(', ')}
        </span>
        {showsCount ? <span className="flex-none font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]">{group.rows.length}</span> : null}
      </button>
      {bulk ? <Chip size="sm" data-testid="recheck-all-still-true" disabled={board.busy.has(group.key)} hoverSurface="lift" hoverInk="strong"
        onClick={() => board.settle(group.key, markable, place)}>{t('allStillTrue', { count: markable.length })}</Chip> : null}
    </div>
    <DoneLines presses={presses} board={board} under={title} />
    <PressNotices presses={presses} board={board} also={group.key} />
    {editedNames ? <p className={cn(NOTICE, 'text-label text-[color:var(--color-text-secondary)]')}>{`${editedNames}: ${t('skippedEdited')}`}</p> : null}
    {(['code-moved', 'read-now'] as const).map((kind) => (leftBy(kind) ? <NoticeLine key={kind} notice={{ kind, name: leftBy(kind) }} className={NOTICE} /> : null))}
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

function TriageRow({ row, line, selected, edited, board, place, onSelect }: {
  row: RecheckRow; line: string; selected: boolean; edited: boolean; board: RecheckBoard; place: PressPlace; onSelect: (row: RecheckRow) => void;
}) {
  const t = useTranslations('changeBriefing.recheck');
  const scope = rowScope(row);
  const markable = canMarkStillTrue(row) && board.canWrite && board.hold === null;
  return <div data-testid="recheck-row" data-reason={row.reason} data-selected={selected || undefined}
    className={cn('group/row relative scroll-mt-32 scroll-mb-4 pr-3', selected && 'bg-[color:var(--color-indigo-a16)]')}>
    <div className={cn(ROW_GRID, 'min-h-[2.125rem]')}>
      <RowButton aria-pressed={selected} hoverSurface="lift" onClick={() => onSelect(row)}
        className="grid min-h-[2.125rem] items-center gap-x-3 py-1 pl-9 text-left xl:col-span-2 xl:grid-cols-subgrid xl:py-0">
        <span className="truncate text-body text-[color:var(--color-text-primary)]" title={row.name}>{row.name}</span>
        <span className="line-clamp-2 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere] [word-break:keep-all] xl:line-clamp-1" title={(row.behind ?? row).path ?? line}>{line}</span>
      </RowButton>
      <span className="justify-self-end">
        {markable ? <Chip size="sm" data-testid="recheck-still-true" aria-label={t('stillTrueLabel', { concept: row.name })} disabled={board.busy.has(scope) || board.awaiting.has(rowKey(row))}
          hoverSurface="lift" hoverInk="strong"
          className={cn(!selected && 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100')}
          onClick={() => board.settle(scope, [row], place)}>{t('stillTrue')}</Chip> : null}
      </span>
    </div>
    {edited ? <p className="pb-2 pl-9 text-label text-[color:var(--color-text-secondary)]">{t('skippedEdited')}</p> : null}
    <NoticeFor notice={board.notices[scope]} />
  </div>;
}

/** A press that settled rows here: what it marked, with the Undo that takes it back. */
function DoneLine({ id, press, board, title, meta }: { id: string; press: ScopedPress; board: RecheckBoard; title: string; meta: string }) {
  const t = useTranslations('changeBriefing.recheck');
  return <div data-testid="recheck-settled" className="flex min-h-10 items-center gap-2.5 border-t border-[color:var(--color-border-soft)] px-3 first:border-t-0">
    <span aria-hidden className="flex size-3.5 flex-none items-center justify-center rounded-full bg-[color:var(--color-status-success)] text-[color:var(--color-text-on-accent)]">
      <Check size={ICON_SIZE.sm - 2} strokeWidth={3} />
    </span>
    <span className="min-w-0 truncate text-body text-[color:var(--color-text-secondary)]">{title}</span>
    {meta ? <span className="flex-none text-label text-[color:var(--color-text-tertiary)]">{meta}</span> : null}
    <span className="min-w-0 flex-1 truncate text-right text-label text-[color:var(--color-text-tertiary)]" role="status">{t('settled', { count: press.rows.length })}</span>
    <Chip size="sm" data-testid="recheck-undo" disabled={board.busy.has(id)} hoverSurface="lift" hoverInk="strong" onClick={() => board.undo(id)}>{t('undo')}</Chip>
  </div>;
}

function NoticeFor({ notice }: { notice: BoardNotice | undefined }) {
  if (!notice) return null;
  return <NoticeLine notice={notice} className={NOTICE} />;
}
