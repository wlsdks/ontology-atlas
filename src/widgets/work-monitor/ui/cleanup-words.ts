import { useTranslations } from 'use-intl';

import type { CleanupPlan, KeptReason } from '@/shared/contract/work-status';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';

import type { CleanupRow } from '../model/cleanup-run';

const SHORT_SHA = 7;
const PATHS_SHOWN = 3;
/** The words of each reason, under `kept`. */
const KEPT_WORDS = {
  'not-seen-in-base': 'notSeenInBase',
  'in-base-as-other-commits': 'asOtherCommits',
  'in-other': 'inOther',
  'commits-in-log-only': 'commitsInLogOnly',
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
  task: 'task',
  'tasks-unknown': 'tasksUnknown',
  changed: 'changed',
  'git-stopped': 'gitStopped',
  main: 'main',
  base: 'base',
  'no-work': 'noWork',
  'put-back': 'putBack',
  'folder-gone': 'folderGone',
  unmatched: 'unmatched',
} as const satisfies Record<KeptReason['kind'], string>;

/** The base branch, and what the work was compared with: the local branch of the same name may hold more. */
export function basesOf(plan: CleanupPlan | null): { base: string; comparedWith: string } {
  const base = plan?.baseBranch ?? 'main';
  return { base, comparedWith: plan?.fetch === 'no-remote' ? base : `origin/${base}` };
}

/** Why an item stays, in a sentence. */
export function useReasonText(plan: CleanupPlan | null) {
  const { base, comparedWith } = basesOf(plan);
  const t = useTranslations('workStatus.cleanup');
  const paths = (list: string[], more: number) => {
    const shown = list.slice(0, PATHS_SHOWN).join(', ');
    return more > 0 ? t('kept.morePaths', { paths: shown, more }) : shown;
  };
  return (reason: KeptReason): string => {
    switch (reason.kind) {
      case 'in-other':
        return t('kept.inOther', { branch: reason.branch, base: comparedWith });
      case 'not-seen-in-base':
        return t('kept.notSeenInBase', { base: comparedWith });
      case 'in-base-as-other-commits':
        return t('kept.asOtherCommits', { base: comparedWith });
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
export function useRowWords(): (row: CleanupRow) => { text: string; needsRead: boolean } {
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
      case 'filesHeld':
        return warns(t(`putBack.${status}`));
      case 'unknown':
        return warns(item.worktree === null ? t('row.unknownBranch') : t('row.unknown', { place }));
      case 'leftUnknown':
        return warns(item.worktree === null ? t('putBack.unknownBranch') : t('putBack.unknown', { place }));
    }
  };
}
