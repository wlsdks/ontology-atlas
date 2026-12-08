import { AlertTriangle, X } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { computeEditAge } from '@/shared/lib/edit-provenance/edit-age';
import { cn } from '@/shared/lib/cn';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { controlClass } from '@/shared/ui/control-class';
import { IconButton } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import {
  buildRecentVaultRows,
  displayFolderPath,
  partitionRecentVaultRows,
  type RecentVaultRow,
} from '../lib/recent-vault-row';
import { useRecentVaultReachability } from '../model/use-recent-vault-reachability';
import { MissingFolderGroup } from './MissingFolderGroup';
import { useForgetMissing } from './use-forget-missing';

const KIND_GLYPH = { code: 'code', fde: 'organization' } as const;

/** The row the door shows first: the folder last open when it can open, else the first listed. */
function defaultActiveRow(listed: readonly RecentVaultRow[]): RecentVaultRow | undefined {
  return listed.find((row) => row.isCurrent) ?? listed[0];
}

/**
 * The door's recent folders: one whole-row press per folder, its kind's glyph, name and one line
 * of facts. The row under the pointer or keyboard is the active one, whose map the stage draws;
 * it shows the Enter hint. Arrow keys move between rows. Gone folders gather in one quiet line.
 */
export function DoorRecentVaultList({
  records,
  currentKey,
  activeKey,
  busy,
  onActiveChange,
  onOpen,
  onForget,
  onForgetAll,
  onLocate,
}: {
  records: ReadonlyArray<LocalFsHandleRecord>;
  currentKey: string | null;
  /** The row whose map the stage draws. */
  activeKey: string | null;
  busy: boolean;
  /** Must be stable: the list calls it once its rows are known. */
  onActiveChange: (record: LocalFsHandleRecord) => void;
  onOpen: (record: LocalFsHandleRecord) => void;
  onForget: (record: LocalFsHandleRecord) => void;
  onForgetAll?: (records: readonly LocalFsHandleRecord[]) => void;
  onLocate?: () => void;
}) {
  const t = useTranslations('vaultSwitch');
  const reachability = useRecentVaultReachability(records);
  /* One clock for the whole list, taken at mount, so rows agree at the age ladder's steps. */
  const [nowMs] = useState(() => Date.now());
  const listRef = useRef<HTMLDivElement>(null);
  const rows = reachability ? buildRecentVaultRows({ records, reachability, currentKey }) : [];
  const { listed, missing } = partitionRecentVaultRows(rows);
  const { forgetMissing, forgetAllMissing } = useForgetMissing({ listRef, missingCount: missing.length, onForget, onForgetAll });
  const fallback = defaultActiveRow(listed);
  const activeListed = listed.some((row) => row.key === activeKey);

  /* A removed row hands focus to the row that took its place, or the one above. */
  const refocusRowAt = useRef<number | null>(null);
  const listedKeys = listed.map((row) => row.key).join('\n');
  useEffect(() => {
    const at = refocusRowAt.current;
    if (at === null) return;
    refocusRowAt.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>('[data-testid="recent-vault-open"]:not([disabled])');
    const next = buttons && buttons.length > 0 ? buttons[Math.min(at, buttons.length - 1)] : listRef.current?.querySelector<HTMLElement>('button:not([disabled])');
    next?.focus({ preventScroll: true });
  }, [listedKeys]);
  const forgetListed = (record: LocalFsHandleRecord) => {
    refocusRowAt.current = listed.findIndex((row) => row.record === record);
    onForget(record);
  };

  /* Once the list knows which folders open, the stage starts on the default row. */
  useEffect(() => {
    if (!activeListed && fallback) onActiveChange(fallback.record);
  }, [activeListed, fallback, onActiveChange]);

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-testid="recent-vault-open"]:not([disabled])') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at === -1) return;
    event.preventDefault();
    const next = buttons[Math.min(buttons.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))];
    next?.focus();
  };

  if (!reachability || rows.length === 0) return null;
  return (
    <div ref={listRef} data-testid="recent-vault-list" onKeyDown={moveFocus} className="grid gap-0.5">
      {listed.map((row) => (
        <DoorRecentVaultRow
          key={row.key}
          row={row}
          active={row.key === activeKey}
          nowMs={nowMs}
          busy={busy}
          onActive={onActiveChange}
          onOpen={onOpen}
          onForget={forgetListed}
          t={t}
        />
      ))}
      <MissingFolderGroup
        rows={missing}
        wide
        divided={false}
        busy={busy}
        nowMs={nowMs}
        onForget={forgetMissing}
        onForgetAll={forgetAllMissing}
        onLocate={onLocate}
        t={t}
      />
    </div>
  );
}

function DoorRecentVaultRow({
  row,
  active,
  nowMs,
  busy,
  onActive,
  onOpen,
  onForget,
  t,
}: {
  row: RecentVaultRow;
  active: boolean;
  nowMs: number;
  busy: boolean;
  onActive: (record: LocalFsHandleRecord) => void;
  onOpen: (record: LocalFsHandleRecord) => void;
  onForget: (record: LocalFsHandleRecord) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const age = computeEditAge(row.lastAccessedAt, nowMs);
  const when = t(`age.${age.key}`, { count: age.count });
  const contents = row.counts
    ? t('door.contents', { concepts: row.counts.conceptCount, docs: row.counts.docCount })
    : t('contentsUncounted');
  const facts = [contents, when, row.kind ? t(`kind.${row.kind}`) : null].filter(Boolean).join(' · ');
  const unchecked = row.reachability === 'unknown';
  const forgettable = !row.isCurrent;
  const openAriaLabel = [t('openFolder', { name: row.name }), row.path, facts, unchecked ? t('state.unknown') : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      data-testid="recent-vault-row"
      data-reachability={row.reachability}
      data-current={row.isCurrent ? 'true' : 'false'}
      data-active={active ? 'true' : undefined}
      className="group relative"
      onPointerEnter={() => onActive(row.record)}
    >
      <button
        type="button"
        data-testid="recent-vault-open"
        onClick={() => onOpen(row.record)}
        onFocus={() => onActive(row.record)}
        disabled={busy}
        aria-label={openAriaLabel}
        aria-current={active ? 'true' : undefined}
        title={row.path ? displayFolderPath(row.path) : undefined}
        className={controlClass({
          shape: 'row',
          className: cn(
            'grid min-h-12 grid-cols-[20px_minmax(0,1fr)_auto] gap-x-3 rounded-chip py-1.5 pl-3 pr-12',
            active ? 'bg-[color:var(--color-elevated)]' : 'hover:bg-[color:var(--color-overlay-1)]',
          ),
        })}
      >
        <span className={active ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]'}>
          <AtlasIcon name={row.kind ? KIND_GLYPH[row.kind] : 'folder'} size={18} />
        </span>
        <span className="grid min-w-0">
          <span
            data-testid="recent-vault-name"
            className={cn(
              /* Wrapped, never cut: two long names often differ only at their ends. */
              '[overflow-wrap:anywhere] text-body-lg font-[var(--font-weight-emphasis)]',
              active ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]',
            )}
          >
            {row.name}
          </span>
          <span className="truncate text-label tabular-nums text-[color:var(--color-text-quaternary)]">{facts}</span>
          {unchecked ? (
            <span data-testid="recent-vault-notice-unknown" className="flex items-center gap-1.5 text-label text-[color:var(--color-amber-source-text-a85)]">
              <AlertTriangle size={ICON_SIZE.sm} aria-hidden className="shrink-0" />
              <span className="truncate">{t('state.unknown')}</span>
            </span>
          ) : null}
        </span>
        <span
          aria-hidden
          data-testid="recent-vault-enter-hint"
          className={cn(
            'flex items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)] transition-opacity',
            active ? 'opacity-100' : 'opacity-0 group-focus-within:opacity-100',
          )}
        >
          {t('open')}
          <kbd className="inline-grid min-w-5 place-items-center rounded-micro border border-b-2 border-[color:var(--color-border-strong)] px-1 font-mono text-caption">↵</kbd>
        </span>
      </button>
      {/* A fixed column over the row's right edge; the folder last open keeps it empty. */}
      <div className="absolute inset-y-0 right-2 flex items-center">
        {forgettable ? (
          <IconButton
            data-testid="recent-vault-forget"
            label={[t('forgetFolder', { name: row.name }), row.path].filter(Boolean).join(' · ')}
            size="sm"
            tone="muted"
            onClick={() => onForget(row.record)}
            disabled={busy}
            className={cn('shrink-0 transition-opacity', active ? 'opacity-100' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100')}
          >
            <X size={ICON_SIZE.sm} aria-hidden />
          </IconButton>
        ) : null}
      </div>
    </div>
  );
}
