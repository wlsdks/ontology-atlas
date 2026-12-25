import { isTauri } from '@tauri-apps/api/core';

import type { TaskAsksActs, TaskAsksStreams } from '@/shared/contract/task-asks';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { openStream } from '@/shared/lib/atlas-client/open-stream';

import { createTaskAsks, type Sending } from '../../../model/work/task-asks';

declare module '@/shared/lib/atlas-client/call' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- adds the acts of this domain
  interface Acts extends TaskAsksActs {}
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- adds the streams of this domain
  interface Streams extends TaskAsksStreams {}
}

async function send(...[ask, answer]: Parameters<Parameters<typeof createTaskAsks>[0]['send']>): Promise<Sending> {
  const pressed = await offerAndPress('task_ask_answer', { ask, answer });
  if (pressed.kind === 'unknown') return 'unknown';
  const became = pressed.kind === 'ok' ? pressed.value[0]! : { kind: 'not-done' as const, failure: pressed.failure };
  if (became.kind !== 'not-done') return became.kind;
  return became.failure.code === 'task-ask-not-waiting' ? 'gone' : 'failed';
}

/** This page's one list of what the agents ask: leaving Work and coming back finds every half-written answer. */
export const pageAsks = createTaskAsks({
  // A browser has no agents.
  read: (reader) => (isTauri() ? openStream('task_asks', {}, reader) : () => {}),
  send,
});
