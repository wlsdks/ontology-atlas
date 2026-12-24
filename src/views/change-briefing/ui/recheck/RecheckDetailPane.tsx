import { useLocale, useTranslations } from 'use-intl';
import { OPENED_FROM_REVIEW, docsVaultAddress } from '@/entities/docs-vault';
import { topologyFocusAddress } from '@/entities/project';
import { gitDocumentAddress } from '@/shared/lib/navigation/git-address';
import { Button, buttonVariants, Chip } from '@/shared/ui';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import type { RecheckRow } from '../../model/recheck';
import { canMarkChecked, canMarkStillTrue, rowKey, rowScope } from '../../model/recheck-triage';
import type { PressPlace } from '../../model/recheck-desk';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { checkedDay, shortDate, useKindLabel, useRowLine } from './recheck-copy';
import { HoldNote } from './HoldNote';
import { NoticeLine } from './NoticeLine';

const SECONDARY = controlClass({ shape: 'chip', size: 'md', hoverSurface: 'lift', hoverInk: 'strong', className: 'justify-center border-[color:var(--color-border-soft)] text-[color:var(--color-text-primary)]' });
const NOTE = 'mt-1.5 text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]';
const PANE_HEADING = 'mt-4 mb-1.5 text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';

/**
 * The selected row in full: the file that changed and the change that moved it, what the document
 * says, its places, and the one way to answer it: Still true where code moved, the document's own
 * review where it changed since or its file is gone, and the document itself where a question is open.
 */
export function RecheckDetailPane({ row, place, board, isBesideWork = false }: {
  row: RecheckRow | null;
  place: PressPlace | null;
  board: RecheckBoard;
  /** The changed lines of one work stand beside it, so the note tells how much more the press settles. */
  isBesideWork?: boolean;
}) {
  const t = useTranslations('changeBriefing.recheck');
  const tForm = useTranslations('settings.projectForm.actions');
  const reach = useTranslations('changeDigest.reach');
  const rowLine = useRowLine(board.areaOf);
  if (!row) return <p className="p-[var(--card-pad)] text-body text-[color:var(--color-text-tertiary)]">{t('pickRow')}</p>;
  const area = board.areaOf(row);
  const scope = rowScope(row);
  const notice = board.notices[scope];
  const asks = row.reason === 'raised' && row.docSlug !== null;
  return <div data-testid="recheck-pane" className="p-[var(--card-pad)]">
    {area ? <p className="text-label text-[color:var(--color-text-tertiary)]">{area}</p> : null}
    <h3 className="mt-0.5 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{row.name}</h3>
    {isBesideWork && row.path && !row.pathGone ? null : row.path ? <MovedCode row={row} board={board} /> : <p className={cn('mt-3 [overflow-wrap:anywhere] [word-break:keep-all]', asks ? 'text-body leading-body text-[color:var(--color-text-primary)]' : 'text-label text-[color:var(--color-text-secondary)]')}>{rowLine(row)}</p>}
    {row.alsoMoved && !isBesideWork ? <MovedCode row={row.alsoMoved} board={board} /> : null}
    {row.summary ? <>
      <p className={PANE_HEADING}>{t('documentSays')}</p>
      <p className="line-clamp-5 text-label leading-body text-[color:var(--color-text-secondary)]">{row.summary}</p>
    </> : null}
    <div className={cn('mt-4 grid gap-2', !asks && 'grid-cols-2')}>
      {row.docSlug !== null && !asks ? <Link {...docsVaultAddress({ slug: row.docSlug, via: OPENED_FROM_REVIEW })} aria-label={reach('openDocumentLabel', { concept: row.name })} className={SECONDARY}>{reach('openDocument')}</Link> : null}
      {row.nodeId !== null ? <Link {...topologyFocusAddress(row.nodeId)} aria-label={reach('showOnMapLabel', { concept: row.name })} className={SECONDARY}>{reach('showOnMap')}</Link> : null}
    </div>
    {canMarkStillTrue(row) && board.canWrite && board.hold === null && board.uncommitted.has(row.docSlug!) ? <div data-testid="recheck-pane-uncommitted" className="mt-4">
      <p className="text-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t('uncommitted')}</p>
      <Link {...gitDocumentAddress(row.docSlug!)} aria-label={t('openInGitLabel', { concept: row.name })} className={cn(buttonVariants({ variant: 'primary', size: 'md' }), 'mt-2 w-full')}>{t('openInGit')}</Link>
    </div> : canMarkStillTrue(row) && board.canWrite && place ? <>
      <Button variant="primary" size="md" data-testid="recheck-pane-still-true" className="mt-2 w-full" busy={board.busy.has(scope)} busyLabel={tForm('saving')} disabled={board.hold !== null || !board.steady || board.awaiting.has(rowKey(row))}
        aria-label={t('stillTrueLabel', { concept: row.name })} onClick={() => board.settle(scope, [row], place)}>{t('stillTrue')}</Button>
      {board.hold === null ? <p className={NOTE}>{t(isBesideWork ? 'stillTrueWorkNote' : 'stillTrueNote')}</p> : <HoldNote hold={board.hold} />}
    </> : null}
    {asks ? <>
      <Link {...docsVaultAddress({ slug: row.docSlug!, via: OPENED_FROM_REVIEW })} data-testid="recheck-pane-decide" aria-label={t('decideLabel', { concept: row.name })}
        className={cn(buttonVariants({ variant: 'primary', size: 'md' }), 'mt-2 w-full')}>{t('decide')}</Link>
      <p className={NOTE}>{t('decideNote')}</p>
    </> : null}
    <CheckedPart row={row} board={board} />
    {notice && notice.kind !== 'uncommitted' ? <NoticeLine notice={notice} className="mt-2" /> : null}
  </div>;
}

/** The cited file that changed or is gone, and the change behind it. */
function MovedCode({ row, board }: { row: RecheckRow; board: RecheckBoard }) {
  const t = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const kind = useKindLabel();
  const told = row.behind ?? row;
  const change = told.commit ? board.triage.changes.get(told.commit) : undefined;
  return <>
    <p className={PANE_HEADING}>{t(row.pathGone ? 'pointedFile' : 'changedCode')}</p>
    <p data-testid="recheck-pane-path" className="font-mono text-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{told.path}</p>
    {row.citedAs ? <p data-testid="recheck-pane-cited-as" className="mt-1 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere] [word-break:keep-all]">{t.rich('citedAs', { path: row.citedAs, code: (path) => <span className="font-mono">{path}</span> })}</p> : null}
    <p className="mt-1 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">
      {row.pathGone ? t('fileGone') : change ? <>
        {change.title} · <span className="font-mono">{change.commit.slice(0, 8)}</span> · {t('causeMeta', { kind: kind(change.type), date: shortDate(locale, new Date(change.committedAt)) })}
      </> : board.readingCauses ? '…' : t('causeUnknown')}
    </p>
  </>;
}

/** The person's review of the row's document: the press, or, once made for a file that is gone, its day, why the row stays, and its Undo. */
function CheckedPart({ row, board }: { row: RecheckRow; board: RecheckBoard }) {
  const t = useTranslations('changeBriefing.recheck');
  const tForm = useTranslations('settings.projectForm.actions');
  const locale = useLocale();
  if (row.checkedOn !== undefined) {
    const uncheck = board.uncheckOf(row);
    const date = checkedDay(locale, row.checkedOn);
    return <div data-testid="recheck-checked" className="mt-3 flex items-center gap-3 border-t border-[color:var(--color-border-soft)] pt-3">
      <p className="min-w-0 flex-1 text-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t('checkedGoneOn', { date })}</p>
      {uncheck ? <Chip size="sm" className="flex-none" disabled={board.checking} hoverSurface="lift" hoverInk="strong" onClick={uncheck}>{t('undo')}</Chip> : null}
    </div>;
  }
  if (!canMarkChecked(row) || !board.canWrite) return null;
  const gone = row.reason === 'stale';
  const said = gone ? t('checkedGone') : undefined;
  return <>
    <Button variant="primary" size="md" data-testid="recheck-pane-check" className="mt-2 w-full" busy={board.checking} busyLabel={tForm('saving')} disabled={!board.steady}
      aria-label={t('stillTrueLabel', { concept: row.name })} onClick={() => board.check(row, said)}>{t('stillTrue')}</Button>
    <p className={NOTE}>{t(gone ? 'goneNote' : 'checkNote')}</p>
  </>;
}
