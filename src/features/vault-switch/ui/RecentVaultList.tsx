import { AlertTriangle, Building2, Code2, Folder, HardDrive, Search, X } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { computeEditAge } from '@/shared/lib/edit-provenance/edit-age';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { MOTION } from '@/shared/motion';
import { IconButton } from '@/shared/ui/controls/controls';
import { buttonVariants } from '@/shared/ui/controls/button';
import {
  buildRecentVaultRows,
  canOpenReachability,
  displayFolderPath,
  staleCountAge,
  partitionRecentVaultRows,
  type RecentVaultReachability,
  type RecentVaultRow,
} from '../lib/recent-vault-row';
import { useRecentVaultReachability } from '../model/use-recent-vault-reachability';
import { MissingFolderGroup } from './MissingFolderGroup';

/**
 * The known folders, each stating what it holds and whether it opens. One component for the
 * launch chooser and the rail switcher, so both answer "which folder is which" the same way.
 */
export function RecentVaultList({
  records,
  currentKey,
  busy,
  onOpen,
  onForget,
  onForgetAll,
  onLocate,
  emphasis = false,
  leadCurrent = false,
  scroll = 'contained',
  onReviewMissing,
  footnote,
  className,
}: {
  records: ReadonlyArray<LocalFsHandleRecord>;
  /** Key of the folder the last session had open, so one row can be marked as such. */
  currentKey: string | null;
  busy: boolean;
  onOpen: (record: LocalFsHandleRecord) => void;
  onForget: (record: LocalFsHandleRecord) => void;
  /** Forgets several folders in one write, so the list redraws once. */
  onForgetAll?: (records: readonly LocalFsHandleRecord[]) => void;
  /** Opens the folder picker, so a row that cannot be pressed is still not a dead end. */
  onLocate?: () => void;
  /** The chooser's one accent stroke; the rail switcher leaves it off. */
  emphasis?: boolean;
  /** Wide only: the folder last open leads as a Continue card above the others. */
  leadCurrent?: boolean;
  /** The viewport chooser fills its allocated space; popovers retain their compact cap. */
  scroll?: 'page' | 'contained' | 'viewport';
  /** Opens the review of the folders that are gone in a dialog the caller owns; without it the list owns one. */
  onReviewMissing?: (rows: readonly RecentVaultRow[]) => void;
  /** A line under the list, drawn with it so it never jumps down when the list appears. */
  footnote?: ReactNode;
  className?: string;
}) {
  const t = useTranslations('vaultSwitch');
  const reachability = useRecentVaultReachability(records);
  /*
   * One clock for the whole list, taken at mount: per-row reads disagree at ladder boundaries,
   * and a read during render is impure (`react-hooks/purity`).
   */
  const [nowMs] = useState(() => Date.now());
  const listRef = useRef<HTMLDivElement | null>(null);
  /* After the last missing folder is forgotten, focus lands on the list's first control. */
  const refocusAfterForget = useRef(false);
  const rows = reachability ? buildRecentVaultRows({ records, reachability, currentKey }) : [];
  const { listed, missing } = partitionRecentVaultRows(rows);
  useEffect(() => {
    if (!refocusAfterForget.current) return;
    refocusAfterForget.current = false;
    if (missing.length > 0) return;
    listRef.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true });
  }, [missing.length]);
  const forgetMissing = useCallback(
    (record: LocalFsHandleRecord) => {
      refocusAfterForget.current = true;
      onForget(record);
    },
    [onForget],
  );
  const forgetAllMissing = useCallback(
    (all: readonly LocalFsHandleRecord[]) => {
      refocusAfterForget.current = true;
      if (onForgetAll) onForgetAll(all);
      else for (const record of all) onForget(record);
    },
    [onForget, onForgetAll],
  );

  /* Nothing is drawn until the probe answers, so the first frame is the real shape. */
  if (!reachability || rows.length === 0) return null;
  const wide = scroll !== 'contained';
  const lead = leadCurrent && wide
    ? listed.find((row) => row.isCurrent && canOpenReachability(row.reachability))
    : undefined;
  const rest = lead ? listed.filter((row) => row !== lead) : listed;
  const restEmpty = rest.length === 0 && missing.length === 0;

  const panelClass = cn(
    'grid border bg-[color:var(--color-panel)]',
    wide ? 'rounded-card' : 'rounded-chip',
    emphasis ? 'border-[color:var(--color-indigo-accent-a50)]' : 'border-[color:var(--color-border-soft)]',
  );
  const scrollClass = cn(
    scroll === 'contained' && 'max-h-[var(--recent-vault-list-max-h)] overflow-y-auto overscroll-contain',
    scroll === 'viewport' && 'min-h-0 auto-rows-max overflow-y-auto overscroll-contain',
  );
  const items = (
    <>
        {rest.map((row, index) => wide ? (
          <WideRecentVaultRow
            key={row.key}
            row={row}
            nowMs={nowMs}
            busy={busy}
            divided={index > 0}
            onOpen={onOpen}
            onForget={onForget}
            onLocate={onLocate}
            t={t}
          />
        ) : (
          <RecentVaultRowView
            key={row.key}
            row={row}
            nowMs={nowMs}
            busy={busy}
            divided={index > 0}
            onOpen={onOpen}
            onForget={onForget}
            t={t}
          />
        ))}
        {/*
          Mounted with no missing folders too: it then draws nothing in the list, and its review
          dialog can still leave through its exit after the last one is forgotten.
        */}
        <MissingFolderGroup
          rows={missing}
          wide={wide}
          divided={rest.length > 0}
          busy={busy}
          nowMs={nowMs}
          onReview={onReviewMissing}
          onForget={forgetMissing}
          onForgetAll={forgetAllMissing}
          onLocate={onLocate}
          t={t}
        />
    </>
  );

  return (
    <>
      {lead ? (
        // The lead and the others scroll as one list, so the screen around them stays fixed.
        <div ref={listRef} data-testid="recent-vault-list" className={cn('grid gap-2', scrollClass, className)}>
          <LeadRecentVaultCard row={lead} nowMs={nowMs} busy={busy} onOpen={onOpen} t={t} />
          {restEmpty ? null : (
            <p className="mt-3 px-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('lead.others')}</p>
          )}
          {/* Kept mounted when empty, so the missing-folder dialog can still exit. */}
          <div className={cn(panelClass, restEmpty && 'hidden')}>{items}</div>
        </div>
      ) : (
        <div ref={listRef} data-testid="recent-vault-list" className={cn(panelClass, scrollClass, className)}>
          {items}
        </div>
      )}
      {footnote}
    </>
  );
}

/** The caution each unreachable or unchecked state owes the person before a press. */
function noticeFor(
  state: RecentVaultReachability,
  t: ReturnType<typeof useTranslations>,
): { text: string; Icon: typeof AlertTriangle; danger: boolean } | null {
  switch (state) {
    case 'missing':
      return { text: t('state.missing'), Icon: AlertTriangle, danger: true };
    case 'unknown':
      return { text: t('state.unknown'), Icon: Search, danger: false };
    case 'ready':
      return null;
  }
}

const KIND_ICON = { code: Code2, fde: Building2 } as const;

/**
 * The folder last open, as the screen's lead: most launches reopen it, so it is one large press
 * with its counts as numbers and the Open action drawn as the primary button.
 */
function LeadRecentVaultCard({
  row,
  nowMs,
  busy,
  onOpen,
  t,
}: {
  row: RecentVaultRow;
  nowMs: number;
  busy: boolean;
  onOpen: (record: LocalFsHandleRecord) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const age = computeEditAge(row.lastAccessedAt, nowMs);
  const openedLabel = t('openedAgo', { when: t(`age.${age.key}`, { count: age.count }) });
  const contents = row.counts
    ? t('contents', { docs: row.counts.docCount, concepts: row.counts.conceptCount })
    : t('contentsUncounted');
  const notice = noticeFor(row.reachability, t);
  const KindIcon = row.kind ? KIND_ICON[row.kind] : Folder;
  const openAriaLabel = [
    t('openFolder', { name: row.name }),
    row.kind ? t(`kind.${row.kind}`) : null,
    t('lead.continue'),
    row.path,
    contents,
    openedLabel,
    notice?.text,
  ]
    .filter(Boolean)
    .join(' · ');
  const stat = (value: number, label: string) => (
    <span className="flex items-baseline gap-1.5">
      <span className="text-title leading-title font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">{value}</span>
      <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{label}</span>
    </span>
  );

  return (
    <div data-testid="recent-vault-row" data-reachability={row.reachability} data-current="true" data-lead="true">
      <button
        type="button"
        data-testid="recent-vault-open"
        onClick={() => onOpen(row.record)}
        disabled={busy}
        aria-label={openAriaLabel}
        className={controlClass({
          shape: 'row',
          stacked: true,
          hoverSurface: 'lift',
          className: 'group relative grid w-full grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-5 py-5 text-left',
        })}
      >
        {/* One light behind the mark: the card the screen points at. */}
        <span aria-hidden className="pointer-events-none absolute -left-16 -top-20 size-64 bg-[radial-gradient(closest-side,var(--color-indigo-a14),transparent)]" />
        <span className="relative flex size-12 items-center justify-center rounded-card border border-[color:var(--color-indigo-line-a32)] bg-[color:var(--color-indigo-a14)] text-[color:var(--color-indigo-pale-a94)]">
          <KindIcon size={ICON_SIZE.lg} aria-hidden />
        </span>
        <span className="relative grid min-w-0 gap-1">
          <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('lead.continue')}</span>
          <span className="flex min-w-0 items-center gap-2">
            <span data-testid="recent-vault-name" className="min-w-0 break-all text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {row.name}
            </span>
            {row.kind ? (
              <span data-testid="recent-vault-kind" data-kind={row.kind} className="shrink-0 rounded-micro border border-[color:var(--color-border-soft)] px-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
                {t(`kind.${row.kind}`)}
              </span>
            ) : null}
          </span>
          {row.path ? (
            <span title={row.path} className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">
              {displayFolderPath(row.path)}
            </span>
          ) : null}
        </span>
        <span aria-hidden className={cn(buttonVariants({ variant: 'primary', size: 'md' }), 'pointer-events-none relative')}>
          {t('open')}
        </span>
        <span className="relative col-start-2 col-end-4 flex flex-wrap items-baseline gap-x-5 gap-y-1">
          {row.counts ? (
            <>
              {stat(row.counts.docCount, t('lead.statDocs', { count: row.counts.docCount }))}
              {stat(row.counts.conceptCount, t('lead.statConcepts', { count: row.counts.conceptCount }))}
            </>
          ) : (
            <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{contents}</span>
          )}
          <span className="text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">{openedLabel}</span>
          {notice ? (
            <span data-testid={`recent-vault-notice-${row.reachability}`} className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-amber-source-text-a85)]">
              <notice.Icon size={ICON_SIZE.sm} aria-hidden className="shrink-0" />
              {notice.text}
            </span>
          ) : null}
        </span>
      </button>
    </div>
  );
}

/**
 * The chooser's row, read like a table: the kind's mark, name and kind, the path under it, what it
 * holds and when it was open in a right column, and a remove mark in one fixed column. The whole
 * row opens, so no Open label competes with the name.
 */
function WideRecentVaultRow({
  row,
  nowMs,
  busy,
  divided,
  onOpen,
  onForget,
  onLocate,
  t,
}: {
  row: RecentVaultRow;
  nowMs: number;
  busy: boolean;
  divided: boolean;
  onOpen: (record: LocalFsHandleRecord) => void;
  onForget: (record: LocalFsHandleRecord) => void;
  onLocate?: () => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const reducedMotion = useReducedMotion();
  const age = computeEditAge(row.lastAccessedAt, nowMs);
  const openedLabel = t('openedAgo', { when: t(`age.${age.key}`, { count: age.count }) });
  const contents = row.counts
    ? t('contents', { docs: row.counts.docCount, concepts: row.counts.conceptCount })
    : t('contentsUncounted');
  const countedAge = staleCountAge(row, nowMs);
  const countedLabel = countedAge
    ? t('countedAgo', { when: t(`age.${countedAge.key}`, { count: countedAge.count }) })
    : null;
  const notice = noticeFor(row.reachability, t);
  const openable = canOpenReachability(row.reachability);
  const KindIcon = row.kind ? KIND_ICON[row.kind] : Folder;
  const forgettable = !(row.isCurrent && openable);
  const openAriaLabel = [
    t('openFolder', { name: row.name }),
    row.kind ? t(`kind.${row.kind}`) : null,
    row.isCurrent ? t('lastOpenBadge') : null,
    row.path,
    contents,
    countedLabel,
    openedLabel,
    notice?.text,
  ]
    .filter(Boolean)
    .join(' · ');

  const body = (
    <>
      <span
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-chip bg-[color:var(--color-overlay-1)]',
          openable ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-quaternary)]',
        )}
      >
        <KindIcon size={ICON_SIZE.md} aria-hidden />
      </span>
      <span className="grid min-w-0 gap-0.5">
        {/* A name is the folder's identity, so it wraps rather than losing its end. */}
        <span className="flex min-w-0 items-center gap-2">
          <span data-testid="recent-vault-name" className="min-w-0 break-all text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {row.name}
          </span>
          {row.kind ? (
            <span data-testid="recent-vault-kind" data-kind={row.kind} className="shrink-0 rounded-micro border border-[color:var(--color-border-soft)] px-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
              {t(`kind.${row.kind}`)}
            </span>
          ) : null}
        </span>
        {row.path ? (
          <span title={row.path} className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">
            {displayFolderPath(row.path)}
          </span>
        ) : null}
        {notice ? (
          <span
            data-testid={`recent-vault-notice-${row.reachability}`}
            className={cn(
              'mt-0.5 flex items-start gap-1.5 text-label leading-label',
              notice.danger ? 'text-[color:var(--color-danger-text)]' : 'text-[color:var(--color-amber-source-text-a85)]',
            )}
          >
            <notice.Icon size={ICON_SIZE.sm} aria-hidden className="mt-px shrink-0" />
            <span className="min-w-0">{openable ? notice.text : t(`state.${row.reachability}Short`)}</span>
          </span>
        ) : null}
      </span>
      {/* What is inside and when it was open: one right-aligned column, so rows compare at a glance. */}
      <span className="hidden shrink-0 justify-items-end gap-0.5 text-right text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)] sm:grid">
        <span>
          {contents}
          {countedLabel ? <span className="text-[color:var(--color-text-quaternary)]"> ({countedLabel})</span> : null}
        </span>
        <span className="text-[color:var(--color-text-quaternary)]">{openedLabel}</span>
      </span>
    </>
  );
  // The right padding keeps the actions laid over the row clear of the facts column.
  const rowClass = cn(
    'grid w-full min-w-0 grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-3 py-3 pl-4',
    !openable && onLocate ? 'pr-32' : 'pr-12',
  );

  return (
    // Removing a row slides the rest up instead of jumping.
    <motion.div
      layout={reducedMotion ? false : 'position'}
      initial={false}
      transition={MOTION.settle}
      data-testid="recent-vault-row"
      data-reachability={row.reachability}
      data-current={row.isCurrent ? 'true' : 'false'}
      className={cn('relative min-w-0', divided && 'border-t border-[color:var(--color-border-soft)]')}
    >
      {openable ? (
        <button
          type="button"
          data-testid="recent-vault-open"
          onClick={() => onOpen(row.record)}
          disabled={busy}
          aria-label={openAriaLabel}
          className={controlClass({ shape: 'row', stacked: true, hoverSurface: 'lift', className: cn(rowClass, 'border-0') })}
        >
          {body}
        </button>
      ) : (
        <div className={rowClass}>{body}</div>
      )}
      {/* Over the row's right edge, so the row's hover reaches under them and every row lines up. */}
      <div className="absolute inset-y-0 right-3 flex items-center gap-1">
      {!openable && onLocate ? (
        <button
          type="button"
          data-testid="recent-vault-locate"
          onClick={onLocate}
          disabled={busy}
          aria-label={[t('locateFolder', { name: row.name }), row.path].filter(Boolean).join(' · ')}
          className={controlClass({ shape: 'chip', size: 'sm', tone: 'secondary', className: 'shrink-0 justify-center rounded-micro' })}
        >
          {t('locate')}
        </button>
      ) : null}
      {/* One fixed column for removing; the folder last open keeps the space empty. */}
      {forgettable ? (
        <IconButton
          data-testid="recent-vault-forget"
          label={[t('forgetFolder', { name: row.name }), row.path].filter(Boolean).join(' · ')}
          size="sm"
          tone="muted"
          onClick={() => onForget(row.record)}
          disabled={busy}
          className="shrink-0"
        >
          <X size={ICON_SIZE.sm} aria-hidden />
        </IconButton>
      ) : (
        <span aria-hidden className="size-6 shrink-0" />
      )}
      </div>
    </motion.div>
  );
}

/** The switcher's compact row: the whole row opens, and Remove sits over its top-right corner. */
function RecentVaultRowView({
  row,
  nowMs,
  busy,
  divided,
  onOpen,
  onForget,
  t,
}: {
  row: RecentVaultRow;
  nowMs: number;
  busy: boolean;
  divided: boolean;
  onOpen: (record: LocalFsHandleRecord) => void;
  onForget: (record: LocalFsHandleRecord) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const age = computeEditAge(row.lastAccessedAt, nowMs);
  const openedLabel = t('openedAgo', { when: t(`age.${age.key}`, { count: age.count }) });
  const contents = row.counts
    ? t('contents', {
        docs: row.counts.docCount,
        concepts: row.counts.conceptCount,
      })
    : t('contentsUncounted');
  const countedAge = staleCountAge(row, nowMs);
  const countedLabel = countedAge
    ? t('countedAgo', { when: t(`age.${countedAge.key}`, { count: countedAge.count }) })
    : null;
  const notice = noticeFor(row.reachability, t);
  const openable = canOpenReachability(row.reachability);
  const KindIcon = row.kind ? KIND_ICON[row.kind] : HardDrive;
  /* The accessible name carries the facts, or a screen reader hears only the bare name. */
  const openAriaLabel = [
    t('openFolder', { name: row.name }),
    row.kind ? t(`kind.${row.kind}`) : null,
    row.path,
    contents,
    countedLabel,
    openedLabel,
    notice?.text,
  ]
    .filter(Boolean)
    .join(' · ');

  const body = (
    <>
      <span
        className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-chip border',
          notice?.danger
            ? 'border-[color:var(--color-danger-a32)] text-[color:var(--color-danger-text)]'
            : 'border-[color:var(--color-divider)] text-[color:var(--color-text-tertiary)]',
        )}
      >
        <KindIcon size={ICON_SIZE.sm} aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span data-testid="recent-vault-name" className="min-w-0 truncate text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
            {row.name}
          </span>
          {row.kind ? (
            <span data-testid="recent-vault-kind" data-kind={row.kind} className="shrink-0 self-center rounded-micro border border-[color:var(--color-border-soft)] px-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
              {t(`kind.${row.kind}`)}
            </span>
          ) : null}
          {row.isCurrent ? (
            <span className="shrink-0 text-label leading-label text-[color:var(--color-text-quaternary)]">
              {t('lastOpenBadge')}
            </span>
          ) : null}
          {/* The "Open" label shows only where no "Remove" chip takes the corner. */}
          {openable && row.isCurrent ? (
            <span
              aria-hidden
              className={controlClass({
                shape: 'chip',
                size: 'xs',
                tone: 'muted',
                className: 'pointer-events-none ml-auto shrink-0 justify-center rounded-micro',
              })}
            >
              {t('open')}
            </span>
          ) : null}
        </span>
        {/* What is inside, and when it was last open - the two facts a name cannot carry. */}
        <span className="mt-0.5 block truncate text-label leading-body text-[color:var(--color-text-tertiary)]">
          <span className="tabular-nums">{contents}</span>
          {countedLabel ? (
            <>
              {' '}
              <span className="tabular-nums text-[color:var(--color-text-quaternary)]">
                ({countedLabel})
              </span>
            </>
          ) : null}
          {' · '}
          <span className="tabular-nums">{openedLabel}</span>
        </span>
        {row.path ? (
          <span title={row.path} className="mt-1 block break-words font-mono text-label leading-body text-[color:var(--color-text-tertiary)]">
            {displayFolderPath(row.path)}
          </span>
        ) : null}
        {notice ? (
          <span
            data-testid={`recent-vault-notice-${row.reachability}`}
            className={cn(
              'mt-1 flex items-start gap-1.5 text-label leading-body',
              notice.danger
                ? 'text-[color:var(--color-danger-text)]'
                : 'text-[color:var(--color-amber-source-text-a85)]',
            )}
          >
            <notice.Icon size={ICON_SIZE.sm} aria-hidden className="mt-0.5 shrink-0" />
            <span className="min-w-0">{notice.text}</span>
          </span>
        ) : null}
      </span>
    </>
  );

  // The wrapper draws the divider; repeating it here doubles the hairline.
  const rowClass = cn(
    'grid min-w-0 grid-cols-[28px_1fr] gap-3 px-3 py-2.5',
    // Space kept clear for the action chip laid over the top-right corner. The token binds
    // the reserve to the chip's promoted touch width so the two cannot drift apart.
    (!row.isCurrent || !openable) && 'pr-[var(--recent-vault-action-reserve)]',
  );

  return (
    <div
      data-testid="recent-vault-row"
      data-reachability={row.reachability}
      data-current={row.isCurrent ? 'true' : 'false'}
      className={cn('relative', divided && 'border-t border-[color:var(--color-border-soft)]')}
    >
      {openable ? (
        <button
          type="button"
          data-testid="recent-vault-open"
          onClick={() => onOpen(row.record)}
          disabled={busy}
          aria-label={openAriaLabel}
          // Hover comes from the axis; the hover-axis ratchet only lets hand hovers fall.
          className={controlClass({
            shape: 'row',
            stacked: true,
            hoverSurface: 'lift',
            className: cn(rowClass, 'border-0'),
          })}
        >
          {body}
        </button>
      ) : (
        /* A folder that cannot be opened is not a button; the row states why and offers forget. */
        <div className={rowClass}>{body}</div>
      )}
      {/* No forget on the current folder; laid over the corner so rows keep equal height, clear of the name via the row's action reserve. */}
      {row.isCurrent && openable ? null : (
      <div className="absolute right-2 top-2">
        <button
          type="button"
          data-testid="recent-vault-forget"
          onClick={() => onForget(row.record)}
          disabled={busy}
          aria-label={[t('forgetFolder', { name: row.name }), row.path]
            .filter(Boolean)
            .join(' · ')}
          // `shape: 'chip'` carries only the height half of the touch floor; this is the width half.
          className={controlClass({
            shape: 'chip',
            size: 'xs',
            tone: 'muted',
            className: 'atlas-touch-floor-wide justify-center rounded-micro',
          })}
        >
          {t('forget')}
        </button>
      </div>
      )}
    </div>
  );
}
