import type { OpenTerminal } from '@/features/terminal';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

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
  /** Why nothing can start there. */
  unusable?: string;
  word: string;
  presses: number;
  desk: WorkDesk<OpenTerminal>;
  state: DeskState;
  nowMs: number;
}

/** The box as the desk keeps it. */
export function TaskBox({ boxKey, task, repositoryPath, projects = null, unusable, word, presses, desk, state, nowMs }: TaskBoxProps) {
  const box = boxOf(state.boxes, boxKey, task);
  const wanted = box.project ?? projects?.meant ?? null;
  const project = projects?.open.find(({ path }) => path === wanted) ?? null;
  const place = projects ? (project?.path ?? null) : repositoryPath;
  const cannot = projects ? undefined : unusable;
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
      nowMs={nowMs}
      word={word}
      presses={presses}
      onEdit={(patch) => desk.editBox(boxKey, patch)}
      choice={projects ? { projects: projects.open, chosen: project, onChoose: (path) => desk.editBox(boxKey, { project: path, branch: null, preview: null, refusal: null }) } : null}
      unusable={cannot}
      onPreview={async () => cannot === undefined && place !== null && desk.previewBox(boxKey, place)}
      onStart={() => void start()}
    />
  );
}
