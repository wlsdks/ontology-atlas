import { useTranslations } from 'use-intl';
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { computeEditAge } from '@/shared/lib/edit-provenance/edit-age';
import { cn } from '@/shared/lib/cn';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { blockingSurfaceOpen } from '@/shared/lib/keyboard/use-destination-shortcuts';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { controlClass } from '@/shared/ui/control-class';
import {
  buildRecentVaultRows,
  partitionRecentVaultRows,
  recentVaultPlace,
  type RecentVaultPlace,
  type RecentVaultReachability,
  type RecentVaultRow,
} from '../lib/recent-vault-row';
import { useRecentVaultReachability } from '../model/use-recent-vault-reachability';
import { useIdleFolderPictures } from '../model/use-idle-folder-pictures';
import { useFoldedFolders } from '../model/use-folded-folders';
import { rowContentsLabel } from './folder-counts-label';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { FolderPathLine } from './FolderPathLine';
import { ForgetFolderButton, ForgetFolderQuestion } from './ForgetFolderButton';
import { MissingFolderGroup } from './MissingFolderGroup';
import { ShowAllFolders } from './ShowAllFolders';
import { useForgetMissing } from './use-forget-missing';
import { useRemovalNote, type TellRemovals } from '../model/use-removal-notes';
import { useArmedPress } from '@/shared/ui/controls/armed-chip';

const KIND_GLYPH = { code: 'code', fde: 'organization' } as const;

/**
 * The row grid. In a narrow pane or at a larger text size the count and the age stack in one column,
 * so the name keeps room to be read.
 */
const ROW_GRID = 'grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-3 pl-3 pr-10 @min-[27rem]/door:grid-cols-[20px_minmax(0,1fr)_4.25rem_5.5rem]';

function holdersOf(paths: readonly (string | null)[]): string[] {
  return paths.flatMap((path) => recentVaultPlace(path, [])?.holder ?? []);
}

/** The row the door shows first: the folder last open when it can open, else the first listed. */
function defaultActiveRow(listed: readonly RecentVaultRow[]): RecentVaultRow | undefined {
  return listed.find((row) => row.isCurrent) ?? listed[0];
}

/**
 * The door's recent folders: one whole-row press per folder, its kind's glyph, name, kind word and
 * place, its count in its own unit, and its age (with the Enter key beside it on the active row, whose map the stage
 * draws). A folder Atlas could not reach carries a warning dot; its stage says why. Arrow keys move
 * between rows. Under them one row holds the person's Browse and, when some are gone, the line
 * that reviews them. Past five, the rest wait behind Show all. Its parts stand in the column of the page
 * around it, where only the rows give way to a short window and scroll.
 */
export function DoorRecentVaultList({
  records,
  currentKey,
  activeKey,
  busy,
  heading,
  browse,
  onActiveChange,
  onActiveDefault,
  onActiveReachability,
  onOpen,
  onForget,
  onForgetAll,
  onLocate,
  tellRemovals,
}: {
  records: ReadonlyArray<LocalFsHandleRecord>;
  currentKey: string | null;
  /** The row whose map the stage draws. */
  activeKey: string | null;
  busy: boolean;
  /** The section's heading, over the rows. */
  heading: ReactNode;
  /** The control that opens a folder not in the list, at the start of the row under it. */
  browse: ReactNode;
  /** A person points at or focuses a row. */
  onActiveChange: (record: LocalFsHandleRecord, reachability: RecentVaultReachability) => void;
  /** Must be stable: names the default row once the rows are known, in place of `replacing`, the active key it saw unlisted. */
  onActiveDefault: (replacing: string | null, record: LocalFsHandleRecord, reachability: RecentVaultReachability) => void;
  /** Must be stable: told the active row's reachability, under its key, whenever it is learned or changes. */
  onActiveReachability: (key: string, reachability: RecentVaultReachability) => void;
  onOpen: (record: LocalFsHandleRecord) => void;
  onForget: (record: LocalFsHandleRecord) => void;
  onForgetAll?: (records: readonly LocalFsHandleRecord[]) => void;
  onLocate?: () => void;
  tellRemovals: TellRemovals;
}) {
  const t = useTranslations('vaultSwitch');
  const reachability = useRecentVaultReachability(records);
  /* One clock for the whole list, taken at mount, so rows agree at the age ladder's steps. */
  const [nowMs] = useState(() => Date.now());
  const listRef = useRef<HTMLDivElement>(null);
  const rows = reachability ? buildRecentVaultRows({ records, reachability, currentKey }) : [];
  const { listed, missing } = partitionRecentVaultRows(rows);
  const removalNote = useRemovalNote(tellRemovals);
  const { forgetMissing, forgetAllMissing } = useForgetMissing({ listRef, missingKeys: missing.map((row) => row.key), onForget, onForgetAll });
  const { scrollerRef, scrollerStyle, shown, fold } = useFoldedFolders(listed);
  const fallback = defaultActiveRow(shown);
  const activeListed = shown.some((row) => row.key === activeKey);

  /* Folders listed without a map picture are read while the door waits, so no two stages look alike. */
  useIdleFolderPictures({
    listRef,
    ready: reachability !== null,
    busy,
    readablePaths: new Set(shown.flatMap((row) => (row.reachability === 'ready' && row.path ? [row.path] : []))),
    activePath: shown.find((row) => row.key === activeKey)?.path ?? null,
  });

  /*
   * A removed row hands focus to the row that took its place, or the one above, once that row has
   * left the list. The removal lands after awaited writes, and the list can change first for another
   * reason (a late answer, or the effect of an earlier draw still pending): focusing then would land
   * on the row being removed, and its removal would drop focus to the page.
   */
  const refocusAfter = useRef<{ key: string; at: number } | null>(null);
  const listedKeys = listed.map((row) => row.key).join('\n');
  useEffect(() => {
    const pending = refocusAfter.current;
    if (pending === null || listedKeys.split('\n').includes(pending.key)) return;
    refocusAfter.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>('[data-testid="recent-vault-open"]:not([disabled])');
    const next = buttons && buttons.length > 0 ? buttons[Math.min(pending.at, buttons.length - 1)] : listRef.current?.querySelector<HTMLElement>('button:not([disabled])');
    next?.focus({ preventScroll: true });
  }, [listedKeys]);
  const forgetListed = (record: LocalFsHandleRecord) => {
    const at = listed.findIndex((row) => row.record === record);
    refocusAfter.current = at === -1 ? null : { key: listed[at].key, at };
    onForget(record);
  };

  /*
   * These two effects run after their draw, and React can run them only after a pointer or focus has
   * chosen another row (a draw that lands just before the press): each names the row it saw active, so
   * the page keeps the newer choice instead of drawing the default or an old answer over it.
   */
  /* A folder that answers late stops being unreached on the stage as soon as its row knows. */
  const activeReachability = shown.find((row) => row.key === activeKey)?.reachability;
  useEffect(() => {
    if (activeKey !== null && activeReachability) onActiveReachability(activeKey, activeReachability);
  }, [activeKey, activeReachability, onActiveReachability]);

  /* Once the list knows which folders open, the stage starts on the default row. */
  useEffect(() => {
    if (!activeListed && fallback) onActiveDefault(activeKey, fallback.record, fallback.reachability);
  }, [activeListed, activeKey, fallback, onActiveDefault]);

  /* Down from the last row goes on to Show all. */
  const rowButtons = () => [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-testid="recent-vault-open"]:not([disabled]), [data-testid="recent-vault-show-all"]') ?? [])];
  const moveFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = rowButtons();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at === -1) return;
    event.preventDefault();
    const next = buttons[Math.min(buttons.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))];
    next?.focus();
  };

  /*
   * The page opens with nothing focused while the active row already shows Enter: until the person
   * focuses something, Enter opens that row and an arrow steps into the list from it.
   */
  const onUnfocusedKey = useEffectEvent((event: KeyboardEvent) => {
    const active = document.activeElement;
    if (active !== null && active !== document.body && active.id !== 'main') return;
    if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const row = shown.find((candidate) => candidate.key === activeKey);
    if (busy || !row || blockingSurfaceOpen()) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      onOpen(row.record);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const buttons = rowButtons();
    const at = shown.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1);
    buttons[Math.min(buttons.length - 1, Math.max(0, at))]?.focus();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onUnfocusedKey(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  const namesakes = new Map<string, (string | null)[]>();
  for (const row of listed) namesakes.set(row.name, [...(namesakes.get(row.name) ?? []), row.place]);

  return (
    <div ref={listRef} data-testid="recent-vault-list" onKeyDown={moveFocus} className="contents">
      <div className="mt-6 mb-1.5 flex h-7 min-w-0 shrink-0 items-center gap-2 [@media(max-height:800px)]:mt-4">{heading}</div>
      {listed.length > 0 ? (
        <RowsThatScroll scrollerRef={scrollerRef} style={scrollerStyle} rowCount={shown.length}>
            {shown.map((row) => (
              <DoorRecentVaultRow
                key={row.key}
                row={row}
                place={recentVaultPlace(row.place, namesakes.get(row.name) ?? [])}
                holders={holdersOf(namesakes.get(row.name) ?? [])}
                active={row.key === activeKey}
                nowMs={nowMs}
                busy={busy}
                onActive={onActiveChange}
                onOpen={onOpen}
                onForget={forgetListed}
                removalNote={removalNote}
                t={t}
              />
            ))}
        </RowsThatScroll>
      ) : null}
      {fold ? (
        <div className={cn(ROW_GRID, 'mt-1.5 min-h-9 shrink-0')}>
          <ShowAllFolders fold={fold} className="col-start-2 col-end-[-1] justify-self-start whitespace-nowrap" t={t} />
        </div>
      ) : null}
      {/* A divider ends the records, so the actions under it do not read as one more folder. */}
      <div
        data-testid="recent-vault-actions"
        className={cn(
          'flex shrink-0 items-center justify-between gap-3',
          listed.length > 0 && 'mt-3.5 border-t border-[color:var(--color-divider)] pt-3',
        )}
      >
        {browse}
        <MissingFolderGroup
          rows={missing}
          inline
          divided={false}
          busy={busy}
          nowMs={nowMs}
          onForget={forgetMissing}
          onForgetAll={forgetAllMissing}
          onLocate={onLocate}
          tellRemovals={tellRemovals}
          t={t}
        />
      </div>
    </div>
  );
}

/** The rows, which fade at the edge that hides more. However short the window is, three of them stay, or all where there are fewer. */
function RowsThatScroll({ scrollerRef, style, rowCount, children }: { scrollerRef: RefObject<HTMLDivElement | null>; style?: CSSProperties; rowCount: number; children: ReactNode }) {
  const edges = useScrollEdges(scrollerRef);
  return (
    <div ref={scrollerRef} style={{ ...style, ...scrollEdgeMask(edges) }} className={cn('grid auto-rows-max gap-0.5 overflow-y-auto overscroll-contain', rowCount > 3 ? 'min-h-27 shrink [@media(max-height:800px)]:min-h-40' : 'shrink-0')}>
      {children}
    </div>
  );
}

function DoorRecentVaultRow({
  row,
  place,
  holders,
  active,
  nowMs,
  busy,
  onActive,
  onOpen,
  onForget,
  removalNote,
  t,
}: {
  row: RecentVaultRow;
  place: RecentVaultPlace | null;
  /** The folders holding this one and its namesakes, so two that end alike are cut apart. */
  holders: readonly string[];
  active: boolean;
  nowMs: number;
  busy: boolean;
  onActive: (record: LocalFsHandleRecord, reachability: RecentVaultReachability) => void;
  onOpen: (record: LocalFsHandleRecord) => void;
  onForget: (record: LocalFsHandleRecord) => void;
  removalNote: ReturnType<typeof useRemovalNote>;
  t: ReturnType<typeof useTranslations>;
}) {
  const age = computeEditAge(row.lastAccessedAt, nowMs);
  const when = t(`age.${age.key}`, { count: age.count });
  const unreached = row.reachability === 'unknown';
  /* A folder not reached has no count to trust, whatever it last held. */
  const counts = unreached ? null : row.counts;
  const contents = rowContentsLabel({ projects: row.projects, counts }, t);
  const organization = counts?.organization;
  // With no document it is counted in jobs, 0 among them, as its stage says.
  const isOfJobs = organization !== undefined && organization.documents === 0;
  // Several projects are counted as such: what the record counted is the one opened last.
  const number = row.projects ?? (isOfJobs ? organization.jobs : organization?.documents ?? counts?.conceptCount ?? null);
  const unit = number === null ? null : t(row.projects !== null ? 'projectUnit' : isOfJobs ? 'jobUnit' : organization ? 'organizationUnit' : 'conceptUnit', { count: number });
  const forgettable = !row.isCurrent;
  const forget = useArmedPress(() => onForget(row.record), () => removalNote(row.record));
  const openAriaLabel = [t('openFolder', { name: row.name }), row.place, contents, when, row.kind ? t(`kind.${row.kind}`) : null, unreached ? t('state.unknown') : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      data-testid="recent-vault-row"
      data-reachability={row.reachability}
      data-current={row.isCurrent ? 'true' : 'false'}
      data-active={active ? 'true' : undefined}
      className="group relative"
      onPointerEnter={() => onActive(row.record, row.reachability)}
    >
      {/* The remove mark centres on this, not on the row, so a question under it moves nothing. */}
      <div className="relative">
      <button
        type="button"
        data-testid="recent-vault-open"
        onClick={() => onOpen(row.record)}
        onFocus={() => onActive(row.record, row.reachability)}
        disabled={busy}
        aria-label={openAriaLabel}
        aria-current={active ? 'true' : undefined}
        title={row.place ? displayFolderPath(row.place) : undefined}
        className={controlClass({
          shape: 'row',
          className: cn(ROW_GRID, 'min-h-[3.25rem] rounded-chip py-1.5', active ? 'bg-[color:var(--color-elevated)]' : 'hover:bg-[color:var(--color-overlay-1)]'),
        })}
      >
        <span className={cn('relative', active ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>
          <AtlasIcon name={row.kind ? KIND_GLYPH[row.kind] : 'folder'} size={20} />
          {unreached ? (
            <span
              data-testid="recent-vault-state-mark"
              className="absolute -bottom-0.5 -right-1 size-[9px] rounded-full bg-[color:var(--color-status-warning)] ring-2 ring-[color:var(--door-pane-surface)]"
            />
          ) : null}
        </span>
        <span className="grid min-w-0">
          {/* Wrapped, never cut: two long names often differ only at their ends. */}
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {/* Namesakes lead with the folder that tells them apart; the shared name follows, quieter. */}
            <span
              data-testid="recent-vault-name"
              className={cn('text-body-lg font-[var(--font-weight-emphasis)]', active ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}
            >
              {place?.differing || row.name}
            </span>
            {place?.differing ? (
              <>
                {' '}
                <span data-testid="recent-vault-namesake" className="inline-block max-w-full text-body-lg text-[color:var(--color-text-tertiary)]">
                  {`/ ${row.name}`}
                </span>
              </>
            ) : null}
            {row.kind ? <span className="ml-2 whitespace-nowrap text-label text-[color:var(--color-text-tertiary)]">{t(`kind.${row.kind}`)}</span> : null}
          </span>
          {/* On the active row's raised fill the ink steps up one, to stay above 7:1. */}
          {place ? (
            <FolderPathLine path={place.holder} among={holders} className={cn('text-label tabular-nums', active ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')} />
          ) : null}
        </span>
        <span className="grid justify-items-end @min-[27rem]/door:contents">
          <span data-testid="recent-vault-count" className={cn('whitespace-nowrap text-right text-body-lg tabular-nums', number !== null ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-quaternary)]')}>
            {number ?? '—'}
            {unit ? <span className="ml-1 text-label text-[color:var(--color-text-tertiary)] @min-[27rem]/door:ml-0 @min-[27rem]/door:block">{unit}</span> : null}
          </span>
        {/* The age keeps its column on every row; the active row adds only the Enter key, the whole row being the button. */}
        <span className="flex min-w-0 items-center justify-end gap-1.5 text-label tabular-nums">
          <span data-testid="recent-vault-age" className="min-w-0 truncate text-[color:var(--color-text-tertiary)]">{when}</span>
          {/* Every row keeps the key's slot, so the ages stand in one column. */}
          <span className="grid w-5 shrink-0 place-items-center">
            {active ? (
              <kbd
                data-testid="recent-vault-enter-hint"
                aria-hidden
                className="inline-grid min-w-5 place-items-center rounded-micro border border-b-2 border-[color:var(--color-border-strong)] px-1 font-mono text-caption text-[color:var(--color-text-tertiary)]"
              >
                ↵
              </kbd>
            ) : null}
          </span>
        </span>
        </span>
      </button>
      {/* A fixed column over the row's right edge; the folder last open keeps it empty. */}
      <div className="absolute inset-y-0 right-1.5 flex items-center">
        {forgettable ? (
          <ForgetFolderButton name={row.name} path={row.place} busy={busy} forget={forget} className="shrink-0 opacity-0 transition-opacity focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100" />
        ) : null}
      </div>
      </div>
      <ForgetFolderQuestion forget={forget} className="pl-[2.75rem] pr-10 pt-1.5" />
    </div>
  );
}
