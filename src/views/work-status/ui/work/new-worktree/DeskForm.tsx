import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { talkBoxes } from '@/features/talk-box';
import { together } from '@/shared/lib/agent-chat/message-box';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { TaskProjects } from '../../../model/work/task-projects';
import { NEW_TASK, type StartBox } from '../../../model/work/start-boxes';
import { workDesk } from '../desk';
import { NewWorktreeForm } from './NewWorktreeForm';
import { useStartWorktree } from './use-start-worktree';
import { useWorktreeForm, type WorktreeForm } from './use-worktree-form';

export interface DeskFormProps {
  repository: string | null;
  /** What the list beside the form calls it, so both say one name from the start. */
  repositoryName?: string;
  projects: TaskProjects | null;
  /** Why nothing can start in `repository`. */
  unusable?: string;
  /** The tasks whose agent asks the person something. */
  waiting: ReadonlySet<string>;
  onChooseFolder?: () => void;
  uncommittedOf?: (folder: string) => number | null;
  onTask: (id: string) => void;
  /** Leads to the agents of a worktree that Atlas did not start. */
  onOutside: (worktree: string, repository: string) => void;
}

/** The form over the desk's own box: what its press does, and what is shown until that is done. */
export function DeskForm({ task, repository, repositoryName, projects, unusable, waiting, onChooseFolder, uncommittedOf, onTask, onOutside, onListed, presses, titleId, onClose, below, nowMs }: DeskFormProps & { /** The failed one it makes again. */ task?: StartedTask; onListed?: (id: string) => void; presses: number; titleId?: string; onClose?: () => void; /** What the page shows under the form. */ below?: (form: WorktreeForm) => ReactNode; nowMs: number }) {
  const state = useSyncExternalStore(workDesk.subscribe, workDesk.read, workDesk.read);
  // A start that failed is a task by then, and the form goes on with that one.
  const [failedId, setFailedId] = useState<string | null>(null);
  const failed = task ?? state.tasks?.find(({ id, phase }) => id === failedId && phase.is === 'failed');
  const boxKey = failed?.id ?? NEW_TASK;
  const [making, setMaking] = useState<{ box: StartBox; sinceMs: number } | null>(null);
  const form = useWorktreeForm({ boxKey, task: failed, repository: failed?.repository ?? repository, repositoryName: failed ? undefined : repositoryName, projects: failed ? null : projects, unusable: failed ? undefined : unusable, waiting, making: making?.box, uncommittedOf, desk: workDesk, state });
  const start = useStartWorktree(onTask);
  const isStanding = useRef(false);
  // Over another screen nobody has asked for the tasks yet, and one of them may work on the branch that is chosen.
  useEffect(() => void workDesk.refresh(), []);
  useEffect(() => {
    isStanding.current = true;
    return () => void (isStanding.current = false);
  }, []);

  const onPress = async () => {
    const { press, place, box } = form;
    if (place === null) return;
    if (press.does === 'openTask') {
      if (!form.isEmpty) talkBoxes.write(press.task, together(talkBoxes.read(press.task).draft, box.text));
      workDesk.editBox(boxKey, { text: '', goesOnWith: null, preview: null });
      onClose?.();
      return onTask(press.task);
    }
    if (press.does === 'showOutside') {
      onClose?.();
      return onOutside(press.worktree, place);
    }
    setMaking({ box, sinceMs: Date.now() });
    try {
      const became = await start({ boxKey, place, branch: form.chosen?.name ?? box.branch ?? box.newBranch?.branch ?? '', onListed, isWatched: () => isStanding.current });
      if (!isStanding.current || became === null) return;
      if (became.phase.is === 'failed') setFailedId(became.id);
      else onClose?.();
    } finally {
      setMaking(null);
    }
  };
  return (
    <NewWorktreeForm
      form={form}
      task={failed}
      presses={presses}
      titleId={titleId}
      makingSinceMs={making?.sinceMs ?? null}
      onPress={() => void onPress()}
      onClose={onClose}
      onChooseFolder={failed || projects ? undefined : onChooseFolder}
      uncommittedOf={uncommittedOf}
      below={below}
      nowMs={nowMs}
    />
  );
}
