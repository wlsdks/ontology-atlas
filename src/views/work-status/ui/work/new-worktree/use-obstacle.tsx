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
import type { WorktreeForm } from './use-worktree-form';

const WHY_NOT_MADE = { failed: 'fail.folder', timedOut: 'fail.timedOut', stopped: 'fail.stopped', busy: 'fail.repositoryBusy' } as const;

/** What stands in the way of a start, or is worth knowing before it, in a sentence of its own under the tiles. */
export interface Obstacle {
  says: string;
  /** What Git said, and what a failed start left behind. */
  detail?: ReactNode;
  /** Where the person puts it right. */
  door?: ReactNode;
  isFault: boolean;
}

export function useObstacle(form: WorktreeForm, { task, hasPastedPicture, onChooseFolder }: { task?: StartedTask; hasPastedPicture: boolean; onChooseFolder?: () => void }): Obstacle | null {
  const t = useTranslations('workStatus.startWork');
  const ofFolder = useTranslations('codeFolder');
  const wordsOf = useRefusalWords();
  const keptAtFault = useKeptAtFault();
  const { unusable, refusal, isNameAtFault, hasNoCommit, would, goesOn } = form;
  const picksFolder = onChooseFolder && <Button size="xs" variant="outline" data-testid="new-worktree-pick-folder" className="flex-none" onClick={onChooseFolder}>{ofFolder('chooseOther')}</Button>;
  if (unusable !== undefined) return { says: unusable, door: picksFolder, isFault: true };
  // The name says it itself, and that there is no commit stands beside the button.
  if (refusal !== null && !isNameAtFault && !hasNoCommit) {
    return { says: wordsOf(refusal), door: refusal.is === 'account' ? <AgentsLink door={doorOf(refusal.why)} /> : refusal.is === 'notGranted' ? picksFolder : undefined, isFault: true };
  }
  if (task?.phase.is === 'failed') {
    const left = namesOf([task.phase.left, ...task.leftBefore]);
    return {
      says: t(left.length > 0 ? 'fail.leftover' : WHY_NOT_MADE[task.phase.ended]),
      detail: (
        <>
          {left.map((part) => <span key={part} className="block"><WholePath path={part} /></span>)}
          {task.phase.said.length > 0 ? <pre data-testid="work-failed-said" className="max-h-16 overflow-y-auto whitespace-pre-wrap break-words font-mono text-label leading-label">{task.phase.said.join('\n')}</pre> : null}
        </>
      ),
      isFault: true,
    };
  }
  if (hasPastedPicture) return { says: t('picture'), isFault: false };
  const kept = would && !goesOn ? keptAtFault(would) : null;
  if (kept) return { says: kept.says, door: <Button variant="outline" size="xs" data-testid="work-box-settings" className="flex-none" onClick={() => requestSettingsOpen({ settingId: kept.settingId })}>{t('keep.open')}</Button>, isFault: false };
  return null;
}
