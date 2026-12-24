import { useId } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { formatSize } from '@/shared/lib/format-size';
import type { CleanupKeptReason } from '@/shared/lib/work-status/tauri-cleanup';
import { RunPulse } from '@/shared/motion/status-glyphs/RunPulse';
import { Button, Dialog } from '@/shared/ui';
import { keptGroups, remainingMinutes, removedCount, type CleanupRow, type CleanupState } from '../model/cleanup-run';
import { BranchName } from './BranchName';

const SHORT_SHA = 7;
const PATHS_SHOWN = 3;
/** Another worktree holds the same branch, so the folder is what tells this one. */
const BY_FOLDER: ReadonlySet<CleanupKeptReason['kind']> = new Set(['base', 'unmatched']);
const TEXT_SECONDARY = 'text-body leading-body text-[color:var(--color-text-secondary)]';
const TEXT_TERTIARY = 'text-label leading-label text-[color:var(--color-text-tertiary)]';

export interface CleanupDialogActions {
  onConfirm: () => void;
  onHide: () => void;
  onPutBack: () => void;
  onClose: () => void;
}

/** The mark of the item being worked on: the run-stage pulse, mounted only while it works. Reduce Motion stills it. */
function WorkingMark({ working }: { working: boolean }) {
  if (working) return <RunPulse />;
  return (
    <svg aria-hidden viewBox="0 0 14 14" className="size-3.5 shrink-0">
      <circle cx={7} cy={7} r={3} fill="none" stroke="var(--color-overlay-3)" strokeWidth={1.5} />
    </svg>
  );
}

function useReasonText(base: string, comparedWith: string) {
  const t = useTranslations('workStatus.cleanup');
  const paths = (list: string[], more: number) => {
    const shown = list.slice(0, PATHS_SHOWN).join(', ');
    return more > 0 ? t('kept.morePaths', { paths: shown, more }) : shown;
  };
  return (reason: CleanupKeptReason): string => {
    switch (reason.kind) {
      case 'inOther':
        return t('kept.inOther', { branch: reason.branch, base: comparedWith });
      case 'notInBase':
        return t('kept.notInBase', { base: comparedWith });
      case 'files':
      case 'secret':
      case 'filtered':
        return t(`kept.${reason.kind}`, { paths: paths(reason.paths, reason.more) });
      default:
        return t(`kept.${reason.kind}`, { base });
    }
  };
}

function RowStatus({ row, reasonText }: { row: CleanupRow; reasonText: (reason: CleanupKeptReason) => string }) {
  const t = useTranslations('workStatus.cleanup');
  switch (row.status) {
    case 'waiting':
      return <>{t('row.waiting')}</>;
    case 'removing':
      return <>{t('row.removing')}</>;
    case 'removed':
      return <span className="font-mono">{t('row.removed', { sha: row.item.sha.slice(0, SHORT_SHA) })}</span>;
    case 'gone':
      return <>{t('row.gone')}</>;
    case 'kept':
      return <span className="text-[color:var(--color-status-warning)]">{row.reason ? reasonText(row.reason) : null}</span>;
    case 'puttingBack':
      return <>{t('row.puttingBack')}</>;
    case 'putBack':
      return <>{t('row.putBack')}</>;
    case 'notPutBack':
      return <span className="text-[color:var(--color-status-warning)]">{t('putBack.partly', { name: row.taken ?? '' })}</span>;
  }
}

function ItemName({ branch, worktree }: { branch: string | null; worktree: string | null }) {
  const t = useTranslations('workStatus.cleanup');
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="min-w-0 truncate text-body leading-body text-[color:var(--color-text-primary)]">
        {branch ? <BranchName branch={branch} /> : <span className="font-mono">{worktree}</span>}
      </span>
      {worktree === null ? <span className={cn('shrink-0', TEXT_TERTIARY)}>{t('row.branchOnly')}</span> : null}
    </span>
  );
}

/**
 * The cleanup in the centre of the screen: the plan on a Mac's first press, then each item going
 * from waiting to removed with its sha, what stayed by name under its reason, and Put back until Close.
 */
export function CleanupDialog({ state, actions }: { state: CleanupState; actions: CleanupDialogActions }) {
  const t = useTranslations('workStatus.cleanup');
  const locale = useLocale();
  const titleId = useId();
  const plan = state.plan;
  const base = plan?.baseBranch ?? 'main';
  // The local branch of the same name may hold more than what the work was compared with.
  const comparedWith = plan?.fetch.state === 'noRemote' ? base : `origin/${base}`;
  const reasonText = useReasonText(base, comparedWith);
  const { phase } = state;
  const busy = phase === 'fetching' || phase === 'removing' || state.putBack === 'running';
  const title = phase === 'confirm' ? t('first.title', { base: comparedWith })
    : phase === 'done' ? t('title.done')
      : phase === 'nothing' ? t('title.nothing')
        : t('title.running');
  const time = plan?.fetch.at ? new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(plan.fetch.at) : '';
  const fetchLine = phase === 'fetching' ? t('fetch.running', { base })
    : !plan ? null
      : plan.fetch.state === 'noRemote' ? t('fetch.noRemote', { base })
        : plan.fetch.state === 'failed' ? t('fetch.failed', { base, time })
          : t('fetch.done', { base, time });
  const done = removedCount(state);
  const minutes = phase === 'removing' ? remainingMinutes(state) : null;
  const groups = plan ? keptGroups(plan.kept) : [];
  const onDismiss = busy ? actions.onHide : actions.onClose;

  return (
    <Dialog open={state.open} onClose={onDismiss} labelledBy={titleId} size="md" testId="work-status-cleanup-dialog" initialFocus={phase === 'confirm' ? 'none' : 'first'}>
      <div className="flex max-h-[min(80vh,44rem)] min-h-0 flex-col gap-3" data-cleanup-phase={phase}>
        <h2 id={titleId} className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</h2>
        {fetchLine ? (
          <p className={cn('flex items-center gap-2', plan?.fetch.state === 'failed' ? 'text-body leading-body text-[color:var(--color-status-warning)]' : TEXT_SECONDARY)} data-testid="cleanup-fetch">
            {phase === 'fetching' ? <WorkingMark working /> : null}
            {fetchLine}
          </p>
        ) : null}
        {phase === 'failed' ? <p className={TEXT_SECONDARY}>{t('failed')}</p> : null}
        {phase === 'confirm' && plan ? <p className={TEXT_SECONDARY}>{t('first.body', { base: comparedWith, count: plan.remove.length })}</p> : null}
        {phase === 'removing' ? (
          <div className="flex flex-col gap-1" data-testid="cleanup-progress">
            <p className="text-body leading-body font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">
              {t('progress', { done, total: state.rows.length })}
              {minutes !== null ? <span className="text-[color:var(--color-text-tertiary)]">{' · '}{t('remaining', { minutes })}</span> : null}
            </p>
            <p className={TEXT_TERTIARY}>{t('meanwhile')}</p>
          </div>
        ) : null}
        {phase === 'done' && state.freed !== null && state.freed > 0 ? (
          <p className="text-body leading-body tabular-nums text-[color:var(--color-text-primary)]" data-testid="cleanup-freed">{t('freed', { size: formatSize(state.freed, locale) })}</p>
        ) : null}
        {state.rows.length > 0 ? (
          <ul className="atlas-scroll-quiet -mx-2.5 flex min-h-0 flex-col overflow-y-auto" data-testid="cleanup-rows">
            {state.rows.map(row => (
              <li key={row.item.key} data-cleanup-row={row.status} className="flex min-h-8 items-center gap-3 px-2.5 py-1">
                <WorkingMark working={row.status === 'removing' || row.status === 'puttingBack'} />
                <ItemName branch={row.item.branch} worktree={row.item.worktree} />
                <span className={cn('shrink-0 text-right', TEXT_TERTIARY)}><RowStatus row={row} reasonText={reasonText} /></span>
              </li>
            ))}
          </ul>
        ) : null}
        {groups.length > 0 && phase !== 'fetching' && phase !== 'removing' ? (
          <section className="flex min-h-0 flex-col gap-1" data-testid="cleanup-kept">
            <h3 className={cn('font-[var(--font-weight-emphasis)]', TEXT_SECONDARY)}>{t('kept.heading', { count: plan?.kept.length ?? 0 })}</h3>
            <div className={cn('atlas-scroll-quiet flex flex-col overflow-y-auto', state.rows.length > 0 && 'max-h-48')}>
              {groups.map(group => (
                <div key={group.key} className="px-0.5 py-1" data-kept-group={group.reason.kind}>
                  <h4 className={cn('flex items-baseline gap-2 font-normal', TEXT_SECONDARY)}>
                    <span className="min-w-0 flex-1">{reasonText(group.reason)}</span>
                    <span className="shrink-0 tabular-nums text-[color:var(--color-text-tertiary)]">{group.items.length}</span>
                  </h4>
                  <ul className="mt-1 flex flex-col">
                    {group.items.map(item => (
                      <li key={item.key} className="flex h-7 items-center gap-3 pl-4"><ItemName branch={BY_FOLDER.has(item.reason.kind) ? null : item.branch} worktree={item.worktree} /></li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {phase === 'done' && state.putBack === 'done' && state.putBackCount !== null ? (
          <p className={TEXT_SECONDARY} data-testid="cleanup-put-back-done">{t('putBack.done', { count: state.putBackCount })}</p>
        ) : null}
        {phase === 'done' && state.putBack === 'none' && done > 0 ? <p className={TEXT_TERTIARY}>{t('putBack.note')}</p> : null}
        <div className="mt-1 flex shrink-0 justify-end gap-2">
          {phase === 'confirm' ? (
            <>
              {/* Cancel is the default on the plan: a press that deletes folders is never the reflex. */}
              <Button variant="ghost" onClick={actions.onClose} data-testid="cleanup-cancel" autoFocus>{t('cancel')}</Button>
              <Button variant="primary" onClick={actions.onConfirm} data-testid="cleanup-confirm">{t('first.confirm', { count: plan?.remove.length ?? 0 })}</Button>
            </>
          ) : busy ? (
            <Button variant="ghost" onClick={actions.onHide} data-testid="cleanup-hide">{t('hide')}</Button>
          ) : (
            <>
              {phase === 'done' && state.putBack === 'none' && done > 0 ? (
                <Button variant="ghost" onClick={actions.onPutBack} data-testid="cleanup-put-back">{t('putBack.button')}</Button>
              ) : null}
              <Button variant="ghost" onClick={actions.onClose} data-testid="cleanup-close">{t('close')}</Button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
