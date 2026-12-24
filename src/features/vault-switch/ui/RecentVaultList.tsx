import { AlertTriangle, Building2, Code2, HardDrive, Search } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useRef, useState, type ReactNode } from 'react';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { computeEditAge } from '@/shared/lib/edit-provenance/edit-age';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import {
  buildRecentVaultRows,
  canOpenReachability,
  staleCountAge,
  partitionRecentVaultRows,
  type RecentVaultReachability,
  type RecentVaultRow,
} from '../lib/recent-vault-row';
import { useRecentVaultReachability } from '../model/use-recent-vault-reachability';
import { useFoldedFolders } from '../model/use-folded-folders';
import { folderCountsLabel } from './folder-counts-label';
import { FolderPathLine } from './FolderPathLine';
import { ForgetFolderButton, ForgetFolderQuestion } from './ForgetFolderButton';
import { MissingFolderGroup } from './MissingFolderGroup';
import { ShowAllFolders } from './ShowAllFolders';
import { useForgetMissing } from './use-forget-missing';
import { useRemovalNote, type TellRemovals } from '../model/use-removal-notes';
import { useArmedPress } from '@/shared/ui/controls/armed-chip';

/**
 * The known folders, each stating what it holds and whether it opens: the first five, then Show all.
 * One component for the Library's welcome and the folder switcher, so both answer "which folder is
 * which" the same way.
 */
export function RecentVaultList({
  records,
  currentKey,
  busy,
  onOpen,
  onForget,
  onForgetAll,
  onLocate,
  tellRemovals,
  emphasis = false,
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
  tellRemovals: TellRemovals;
  /** The chooser's one accent stroke; the rail switcher leaves it off. */
  emphasis?: boolean;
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
  const rows = reachability ? buildRecentVaultRows({ records, reachability, currentKey }) : [];
  const { listed, missing } = partitionRecentVaultRows(rows);
  const removalNote = useRemovalNote(tellRemovals);
  const { forgetMissing, forgetAllMissing } = useForgetMissing({ listRef, missingKeys: missing.map((row) => row.key), onForget, onForgetAll });

  const { scrollerRef, scrollerStyle, shown, fold } = useFoldedFolders(listed);
  const paths = listed.flatMap((row) => row.path ?? []);

  /* Nothing is drawn until the probe answers, so the first frame is the real shape. */
  if (!reachability || rows.length === 0) return null;

  return (
    <>
      <div
        ref={listRef}
        data-testid="recent-vault-list"
        className={cn(
          'flex max-h-[var(--recent-vault-list-max-h)] flex-col rounded-chip border bg-[color:var(--color-panel)]',
          emphasis ? 'border-[color:var(--color-indigo-accent-a50)]' : 'border-[color:var(--color-border-soft)]',
          className,
        )}
      >
        <div ref={scrollerRef} style={scrollerStyle} className="min-h-0 overflow-y-auto overscroll-contain">
          {shown.map((row, index) => (
            <RecentVaultRowView
              key={row.key}
              row={row}
              paths={paths}
              nowMs={nowMs}
              busy={busy}
              divided={index > 0}
              onOpen={onOpen}
              onForget={onForget}
              removalNote={removalNote}
              t={t}
            />
          ))}
        </div>
        {fold ? (
          <div className="grid min-h-9 shrink-0 grid-cols-[28px_1fr] items-center gap-3 border-t border-[color:var(--color-border-soft)] px-3">
            <ShowAllFolders fold={fold} className="col-start-2 justify-self-start" t={t} />
          </div>
        ) : null}
        {/*
          Mounted with no missing folders too: it then draws nothing in the list, and its review
          dialog can still leave through its exit after the last one is forgotten.
        */}
        <MissingFolderGroup
          rows={missing}
          divided={listed.length > 0}
          busy={busy}
          nowMs={nowMs}
          onReview={onReviewMissing}
          onForget={forgetMissing}
          onForgetAll={forgetAllMissing}
          onLocate={onLocate}
          tellRemovals={tellRemovals}
          t={t}
        />
      </div>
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

/** The switcher's compact row: the whole row opens, and Remove sits over its top-right corner. */
function RecentVaultRowView({
  row,
  paths,
  nowMs,
  busy,
  divided,
  onOpen,
  onForget,
  removalNote,
  t,
}: {
  row: RecentVaultRow;
  /** Every listed folder's path, so two that end alike are cut apart. */
  paths: readonly string[];
  nowMs: number;
  busy: boolean;
  divided: boolean;
  onOpen: (record: LocalFsHandleRecord) => void;
  onForget: (record: LocalFsHandleRecord) => void;
  removalNote: ReturnType<typeof useRemovalNote>;
  t: ReturnType<typeof useTranslations>;
}) {
  const age = computeEditAge(row.lastAccessedAt, nowMs);
  const openedLabel = t('openedAgo', { when: t(`age.${age.key}`, { count: age.count }) });
  const contents = folderCountsLabel(row.counts, t);
  const countedAge = staleCountAge(row, nowMs);
  const countedLabel = countedAge
    ? t('countedAgo', { when: t(`age.${countedAge.key}`, { count: countedAge.count }) })
    : null;
  const notice = noticeFor(row.reachability, t);
  const openable = canOpenReachability(row.reachability);
  const forget = useArmedPress(() => onForget(row.record), () => removalNote(row.record));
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
          {/* The "Open" label shows only where no remove mark takes the corner. */}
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
          <FolderPathLine path={row.path} among={paths} className="mt-1 font-mono text-label leading-body text-[color:var(--color-text-tertiary)]" />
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
        <ForgetFolderButton name={row.name} path={row.path} busy={busy} forget={forget} />
      </div>
      )}
      <ForgetFolderQuestion forget={forget} className="pl-[3.25rem] pr-3" />
    </div>
  );
}
