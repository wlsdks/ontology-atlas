import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { requestSettingsOpen } from '@/shared/lib/keyboard/surface-requests';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';

import { WholePath } from '../../ask/FolderPath';
import { AgentsLink, doorOf } from '../AgentsLink';
import { namesOf } from '../left-behind';
import { useKeptAtFault } from '../use-kept-at-fault';
import { useRefusalWords } from '../use-refusal-words';
import { useGitStart } from './use-git-start';
import type { WorktreeForm } from './use-worktree-form';

const WHY_NOT_MADE = { failed: 'fail.folder', timedOut: 'fail.timedOut', busy: 'fail.repositoryBusy' } as const;

/** What stands in the way of a start, or is worth knowing before it, in a sentence of its own under the box. */
export interface Obstacle {
  says: string;
  /** What Git said, and what a failed start left behind. */
  detail?: ReactNode;
  /** Where the person puts it right. */
  door?: ReactNode;
  isFault: boolean;
}

/** The nearest name that no branch has yet: said whole, or as what it adds to the one that was typed. */
function FreeName({ typed, free, onTake }: { typed: string; free: string; onTake: () => void }) {
  const t = useTranslations('workStatus.startWork.name');
  const added = free.startsWith(typed) ? free.slice(typed.length) : null;
  return <Button size="xs" variant="outline" data-testid="new-worktree-free-name" title={free} className="flex-none" onClick={onTake}>{added === null || !/^-\d+$/.test(added) ? t('useFree') : t('append', { suffix: added })}</Button>;
}

export function useObstacle(form: WorktreeForm, { task, isOverTerminal, onChooseFolder }: { task?: StartedTask; /** The folder's own terminal stands under the form. */ isOverTerminal: boolean; onChooseFolder?: () => void }): Obstacle | null {
  const t = useTranslations('workStatus.startWork');
  const ofWork = useTranslations('workStatus');
  const ofFolder = useTranslations('codeFolder');
  const wordsOf = useRefusalWords();
  const keptAtFault = useKeptAtFault();
  const gitStart = useGitStart(form);
  const { unusable, refusal, isNameAtFault, newName, hasNoCommit, would, goesOn, edit } = form;
  const picksFolder = onChooseFolder && <Button size="xs" variant="outline" data-testid="new-worktree-pick-folder" className="flex-none" onClick={onChooseFolder}>{ofFolder('chooseOther')}</Button>;
  if (unusable !== undefined) return { says: unusable, door: picksFolder, isFault: true };
  if (isNameAtFault) {
    const free = refusal?.is === 'nameTaken' ? refusal.free : null;
    return { says: t(free === null ? 'name.invalid' : 'name.taken'), detail: <span className="font-mono">{newName}</span>, door: free === null ? undefined : <FreeName typed={newName} free={free} onTake={() => edit({ branch: free })} />, isFault: true };
  }
  // The words of a refusal speak of a task's own repository; a folder without Git was added on purpose.
  if (task === undefined && refusal?.is === 'noRepository') {
    return { says: isOverTerminal ? t('cannot.notRepository', { folder: form.name }) : ofWork('notRepository', { folder: form.name }), detail: gitStart.fault, door: gitStart.button, isFault: gitStart.fault !== undefined };
  }
  if (form.didNotStart && refusal !== null && !hasNoCommit) {
    const cause = wordsOf(refusal);
    const isKnown = cause !== t('fail.other');
    return { says: t(isKnown ? 'fail.start' : 'fail.startAgain'), detail: isKnown ? cause : undefined, door: refusal.is === 'account' ? <AgentsLink door={doorOf(refusal.why)} /> : refusal.is === 'notGranted' ? picksFolder : undefined, isFault: true };
  }
  // That there is no commit stands under the box.
  if (refusal !== null && !hasNoCommit) {
    return { says: wordsOf(refusal), door: refusal.is === 'account' ? <AgentsLink door={doorOf(refusal.why)} /> : refusal.is === 'notGranted' ? picksFolder : undefined, isFault: true };
  }
  if (task?.phase.is === 'failed') {
    const left = namesOf([task.phase.left, ...task.leftBefore]);
    const { ended } = task.phase;
    const cause = left.length > 0 ? 'fail.leftover' : ended === 'stopped' ? null : WHY_NOT_MADE[ended];
    return {
      says: t(ended === 'stopped' ? 'fail.stopped' : 'fail.startAgain'),
      detail: cause === null && task.phase.said.length === 0 ? undefined : (
        <>
          {cause && <p>{t(cause)}</p>}
          {left.map((part) => <span key={part} className="block"><WholePath path={part} /></span>)}
          {task.phase.said.length > 0 ? <pre data-testid="work-failed-said" className="max-h-16 overflow-y-auto whitespace-pre-wrap break-words font-mono text-label leading-label">{task.phase.said.join('\n')}</pre> : null}
        </>
      ),
      isFault: true,
    };
  }
  const kept = would && !goesOn ? keptAtFault(would) : null;
  if (kept) return { says: kept.says, door: <Button variant="outline" size="xs" data-testid="work-box-settings" className="flex-none" onClick={() => requestSettingsOpen({ settingId: kept.settingId })}>{t('keep.open')}</Button>, isFault: false };
  return null;
}
