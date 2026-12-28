import { useEffect } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import type { OpenTerminal } from '@/features/terminal';
import { tellProjectOnWork } from '@/shared/lib/started-work/new-task-choices';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { folderName } from '@/shared/lib/work-status/work-tracks';

import { agentTerminalOf, boxOf, type DeskState, type WorkDesk } from '../../model/work/work-desk';
import type { TaskProjects } from '../../model/work/task-projects';
import { StartBox } from './StartBox';

export interface TaskBoxProps {
  /** `NEW_TASK`, or the failed task it starts again. */
  boxKey: string;
  task?: StartedTask;
  /** Any folder of the repository the task starts in. */
  repositoryPath: string;
  /** Those a person chooses from first, where several are open; `repositoryPath` is then not asked. */
  projects?: TaskProjects | null;
  /** Opens the system's folder chooser; without it the folder is settled. */
  onChooseFolder?: () => void;
  /** Why nothing can start there. */
  unusable?: string;
  word: string;
  presses: number;
  desk: WorkDesk<OpenTerminal>;
  state: DeskState;
  nowMs: number;
}

/** The box as the desk keeps it. */
export function TaskBox({ boxKey, task, repositoryPath, onChooseFolder, projects = null, unusable, word, presses, desk, state, nowMs }: TaskBoxProps) {
  const box = boxOf(state.boxes, boxKey, task);
  const wanted = box.project ?? projects?.meant ?? null;
  const project = projects?.open.find(({ path }) => path === wanted) ?? null;
  const place = projects ? (project?.path ?? null) : repositoryPath;
  const cannot = projects ? undefined : unusable;
  const name = project?.name ?? (place === null ? '' : folderName(place));
  const { handle } = useLocalVaultState('handle');
  const openFolder = (handle && getTauriVaultRootPath(handle)) ?? null;
  // Settings begins with the project a person was starting a task in.
  useEffect(() => {
    if (place !== null && cannot === undefined) tellProjectOnWork({ path: place, name, openFolder });
  }, [place, name, openFolder, cannot]);
  const start = async () => {
    if (place === null) return;
    const started = await desk.startBox(boxKey, place);
    const listed = started && desk.read().open === started ? desk.read().tasks?.find(({ id }) => id === started) : null;
    const terminal = listed && agentTerminalOf(listed);
    // They pressed for this terminal; whoever has put the cursor elsewhere meanwhile keeps it there.
    if (terminal && document.activeElement === document.body) desk.terminal(terminal.id).focus();
  };
  return (
    <StartBox
      box={box}
      project={place === null || cannot !== undefined ? null : { path: place, name }}
      nowMs={nowMs}
      word={word}
      presses={presses}
      onEdit={(patch) => desk.editBox(boxKey, patch)}
      choice={projects ? { projects: projects.open, chosen: project, onChoose: (path) => desk.editBox(boxKey, { project: path, branch: null, startsFrom: null, place: null, preview: null, refusal: null }) } : null}
      folder={onChooseFolder && !projects ? { path: repositoryPath, onChoose: onChooseFolder } : null}
      unusable={cannot}
      onPreview={async () => cannot === undefined && place !== null && desk.previewBox(boxKey, place)}
      onStart={() => void start()}
    />
  );
}
