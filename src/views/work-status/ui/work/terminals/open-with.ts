import type { Startable } from '../../../model/work/started-programs';
import { startedPrograms, workDesk } from '../desk';

/** Opens a terminal in the task's folder and types the line of `program` at its prompt. */
export async function openWith(task: string, program?: Startable): Promise<void> {
  const terminal = await workDesk.openTerminal(task);
  if (terminal === null || !program) return;
  startedPrograms.start(terminal, program);
  if (!(await workDesk.terminal(terminal).run(program.line))) startedPrograms.forget(terminal);
}
