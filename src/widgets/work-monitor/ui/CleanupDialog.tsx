import { useId } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { formatSize } from '@/shared/lib/format-size';
import type { FetchState, KeptReason } from '@/shared/contract/work-status';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { RunPulse } from '@/shared/motion/status-glyphs/RunPulse';
import { Button, Dialog } from '@/shared/ui';
import { canPutBack, cleanupStanding, freedBytes, keptGroups, putBackAsked, putBackCount, remainingMinutes, removedCount, type CleanupRow, type CleanupState } from '../model/cleanup-run';
import { BranchName } from './BranchName';

const SHORT_SHA = 7;
const PATHS_SHOWN = 3;
/** Another worktree holds the same branch, so the folder is what tells this one. */
const BY_FOLDER: ReadonlySet<KeptReason['kind']> = new Set(['base', 'unmatched']);
/** The words of each reason, under `kept`. */
const KEPT_WORDS = {
  'not-in-base': 'notInBase',
  'in-other': 'inOther',
  uncommitted: 'uncommitted',
  agent: 'agent',
  terminal: 'terminal',
  program: 'program',
  'live-lock': 'liveLock',
  files: 'files',
  secret: 'secret',
  filtered: 'filtered',
  'holds-worktree': 'holdsWorktree',
  submodule: 'submodule',
  unchecked: 'unchecked',
  'in-progress': 'inProgress',
  settings: 'settings',
  'origin-ahead': 'originAhead',
  outside: 'outside',
  changed: 'changed',
  'git-stopped': 'gitStopped',
  main: 'main',
  base: 'base',
  'no-work': 'noWork',
  'put-back': 'putBack',
  'folder-gone': 'folderGone',
  unmatched: 'unmatched',
} as const satisfies Record<KeptReason['kind'], string>;
const FETCH_WORDS = { fetched: 'done', failed: 'failed', 'no-remote': 'noRemote' } as const satisfies Record<Exclude<FetchState, 'not-fetched'>, string>;
const STANDING_WORDS = { removed: 'done', puttingBack: 'puttingBack', partlyBack: 'partlyBack', back: 'back' } as const satisfies Record<ReturnType<typeof cleanupStanding>, string>;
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
  return (reason: KeptReason): string => {
    switch (reason.kind) {
      case 'in-other':
        return t('kept.inOther', { branch: reason.branch, base: comparedWith });
      case 'not-in-base':
        return t('kept.notInBase', { base: comparedWith });
      case 'files':
      case 'secret':
      case 'filtered':
      case 'holds-worktree':
        return t(`kept.${KEPT_WORDS[reason.kind]}`, { paths: paths(reason.paths, reason.more) });
      default:
        return t(`kept.${KEPT_WORDS[reason.kind]}`, { base });
    }
  };
}

/** What a row says after its name, or on a line of its own where the person has something to do. */
function useRowWords(): (row: CleanupRow) => { text: string; needsRead: boolean } {
  const t = useTranslations('workStatus.cleanup');
  const failure = useFailureLookup();
  return row => {
    const { item, status } = row;
    const says = (text: string) => ({ text, needsRead: false });
    const warns = (text: string) => ({ text, needsRead: true });
    const name = item.branch ?? item.worktree ?? '';
    const place = item.place ?? item.worktree ?? '';
    switch (status) {
      case 'removed':
        return says(t('row.removed', { sha: item.sha.slice(0, SHORT_SHA) }));
      case 'waiting':
      case 'removing':
      case 'gone':
      case 'puttingBack':
      case 'putBack':
      case 'stillStands':
        return says(t(`row.${status}`));
      case 'kept':
        return warns(row.code === 'cleanup-changed' || row.code === 'target-changed' ? t('kept.changed') : (failure(row.code ?? '') ?? t('failed')));
      case 'notPutBack':
        return warns(
          row.code === 'cleanup-branch-taken' ? t('putBack.partly', { name })
            : row.code === 'cleanup-folder-taken' ? t('putBack.partly', { name: place })
              : (failure(row.code ?? '') ?? t('failed')),
        );
      case 'branchLeft':
        return warns(t('row.branchLeft'));
      case 'folderLeft':
        return warns(t('row.folderLeft', { place }));
      case 'folderTaken':
      case 'folderStopped':
        return warns(t(`putBack.${status}`, { place }));
      case 'settingsStopped':
        return warns(t('putBack.settingsStopped'));
      case 'unknown':
        return warns(item.worktree === null ? t('row.unknownBranch') : t('row.unknown', { place }));
      case 'leftUnknown':
        return warns(item.worktree === null ? t('putBack.unknownBranch') : t('putBack.unknown', { place }));
    }
  };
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
  const comparedWith = plan?.fetch === 'no-remote' ? base : `origin/${base}`;
  const reasonText = useReasonText(base, comparedWith);
  const rowWords = useRowWords();
  const failure = useFailureLookup();
  const { phase } = state;
  const busy = phase === 'fetching' || phase === 'removing' || state.putBack === 'running';
  const title = phase === 'confirm' ? t('first.title', { base: comparedWith })
    : phase === 'done' ? t(`title.${STANDING_WORDS[cleanupStanding(state)]}`)
      : phase === 'nothing' ? t('title.nothing')
        : t('title.running');
  const time = plan?.fetchedAt ? new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(plan.fetchedAt)) : '';
  const fetchLine = phase === 'fetching' ? t('fetch.running', { base })
    : !plan || plan.fetch === 'not-fetched' ? null
      : t(`fetch.${FETCH_WORDS[plan.fetch]}`, { base, time });
  const done = removedCount(state);
  const freed = freedBytes(state);
  const asked = putBackAsked(state);
  const minutes = phase === 'removing' ? remainingMinutes(state) : null;
  const groups = plan ? keptGroups(plan.kept) : [];
  // Escape keeps a result, and the header's button shows it again; only Close lets it go.
  const onDismiss = busy || phase === 'done' ? actions.onHide : actions.onClose;

  return (
    <Dialog open={state.open} onClose={onDismiss} labelledBy={titleId} size="md" testId="work-status-cleanup-dialog" initialFocus={phase === 'confirm' ? 'none' : 'first'}>
      <div className="flex max-h-[min(80vh,44rem)] min-h-0 flex-col gap-3" data-cleanup-phase={phase}>
        <h2 id={titleId} className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</h2>
        {fetchLine ? (
          <p className={cn('flex items-center gap-2', plan?.fetch === 'failed' ? 'text-body leading-body text-[color:var(--color-status-warning)]' : TEXT_SECONDARY)} data-testid="cleanup-fetch">
            {phase === 'fetching' ? <WorkingMark working /> : null}
            {fetchLine}
          </p>
        ) : null}
        {phase === 'failed' ? <p className={TEXT_SECONDARY} data-testid="cleanup-failed">{failure(state.failure ?? '') ?? t('failed')}</p> : null}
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
        {phase === 'done' && freed > 0 ? (
          <p className="text-body leading-body tabular-nums text-[color:var(--color-text-primary)]" data-testid="cleanup-freed">{t('freed', { size: formatSize(freed, locale) })}</p>
        ) : null}
        {phase === 'done' && state.putBack === 'done' && state.failure === null && asked > 0 ? (
          <p className="text-body leading-body tabular-nums text-[color:var(--color-text-primary)]" data-testid="cleanup-put-back-done">{t('putBack.done', { count: putBackCount(state), total: asked })}</p>
        ) : null}
        {state.rows.length > 0 ? (
          <ul className="atlas-scroll-quiet -mx-2.5 flex min-h-0 flex-col overflow-y-auto" data-testid="cleanup-rows">
            {state.rows.map(row => {
              const { text, needsRead } = rowWords(row);
              return (
                <li key={row.item.key} data-cleanup-row={row.status} className="flex min-h-8 flex-wrap items-center gap-x-3 px-2.5 py-1">
                  <WorkingMark working={row.status === 'removing' || row.status === 'puttingBack'} />
                  <ItemName branch={row.item.branch} worktree={row.item.worktree} />
                  <span className={needsRead ? 'basis-full pl-6.5 text-label leading-label text-[color:var(--color-status-warning)]' : cn('shrink-0 text-right', TEXT_TERTIARY, row.status === 'removed' && 'font-mono')}>{text}</span>
                </li>
              );
            })}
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
                    {group.items.map(({ item, reason }) => (
                      <li key={item.key} className="flex h-7 items-center gap-3 pl-4"><ItemName branch={BY_FOLDER.has(reason.kind) ? null : item.branch} worktree={item.worktree} /></li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {phase === 'done' && state.failure !== null ? <p className={TEXT_SECONDARY} data-testid="cleanup-failed">{failure(state.failure) ?? t('failed')}</p> : null}
        {canPutBack(state) && state.putBack === 'none' ? <p className={TEXT_TERTIARY}>{t('putBack.note')}</p> : null}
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
              {canPutBack(state) ? (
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
