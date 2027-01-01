import '@/shared/contract/ended-sessions';
import { offerAndPress } from '@/shared/lib/atlas-client/act';

import { SIZE_BEFORE_SHOWN } from './task-terminals';

/** Where the conversation goes on now. */
export type WentOnIn = { is: 'task'; task: string } | { is: 'ownFolder'; folder: string; terminal: string };
export type NotGoneOn = { is: 'failed'; failure: unknown } | { is: 'unknown' };

export const pressGoOn = (pid: number, repositoryPath: string, task: string) => offerAndPress('ended_session_go_on', { pid, repositoryPath, task, ...SIZE_BEFORE_SHOWN });

interface Desk {
  refresh: () => Promise<unknown>;
  read: () => { tasks: readonly { id: string }[] | null };
}

/** Goes on with the conversation of the ended program `pid`, as a task of its worktree in the project `repository` or in a terminal of the project's own folder. */
export async function goOnHere(pid: number, repository: string, desk: Desk, press = pressGoOn): Promise<WentOnIn | NotGoneOn> {
  const task = crypto.randomUUID();
  const pressed = await press(pid, repository, task);
  await desk.refresh();
  // The list tells, also where the answer was lost.
  if (desk.read().tasks?.some(({ id }) => id === task)) return { is: 'task', task };
  if (pressed.kind === 'failed') return { is: 'failed', failure: pressed.failure };
  const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
  if (became?.kind === 'not-done') return { is: 'failed', failure: became.failure };
  if (became?.kind === 'done' && became.did.kind === 'in-own-folder') return { is: 'ownFolder', folder: became.did.folder, terminal: became.did.terminal };
  return { is: 'unknown' };
}
