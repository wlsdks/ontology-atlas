import type { OpenTerminal } from '@/widgets/terminal';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { agentTerminalOf, boxOf, type DeskState, type WorkDesk } from '../../model/work/work-desk';
import { StartBox } from './StartBox';

export interface TaskBoxProps {
  /** `NEW_TASK`, or the failed task it starts again. */
  boxKey: string;
  task?: StartedTask;
  /** Any folder of the repository the task starts in. */
  repositoryPath: string;
  /** Why nothing can start there. */
  unusable?: string;
  word: string;
  presses: number;
  desk: WorkDesk<OpenTerminal>;
  state: DeskState;
  nowMs: number;
}

/** The box as the desk keeps it. */
export function TaskBox({ boxKey, task, repositoryPath, unusable, word, presses, desk, state, nowMs }: TaskBoxProps) {
  const start = async () => {
    const started = await desk.startBox(boxKey, repositoryPath);
    const listed = started && desk.read().open === started ? desk.read().tasks?.find(({ id }) => id === started) : null;
    const terminal = listed && agentTerminalOf(listed);
    // They pressed for this terminal; whoever has put the cursor elsewhere meanwhile keeps it there.
    if (terminal && document.activeElement === document.body) desk.terminal(terminal.id).focus();
  };
  return (
    <StartBox
      box={boxOf(state.boxes, boxKey, task)}
      nowMs={nowMs}
      word={word}
      presses={presses}
      onEdit={(patch) => desk.editBox(boxKey, patch)}
      unusable={unusable}
      onPreview={async () => unusable === undefined && desk.previewBox(boxKey, repositoryPath)}
      onStart={() => void start()}
    />
  );
}
