import { useEffect, useState } from 'react';

import type { TaskAsk } from '@/shared/contract/task-asks';
import { call } from '@/shared/lib/atlas-client/call';
import { deadline, holdFor } from '@/shared/lib/scheduling/delays';

import type { AskedFile } from '../../../model/work/written-file';

/** A read that takes no longer is not told of. */
const QUIET_MS = 200;
/** The most a person waits to answer: what the file holds is then said to be unknown. */
const MOST_WAIT_MS = 2_000;

/** `null`: the request writes no whole file. */
export type AskedFileRead = { is: 'read'; file: AskedFile } | { is: 'reads'; isSaid: boolean } | null;

/** What stands where the agent asks to write a whole file, read as the request shows and again as the window comes back. */
export function useAskedFile({ id, what }: Pick<TaskAsk, 'id' | 'what'>): AskedFileRead {
  const isAsked = what.kind === 'write';
  const [found, setFound] = useState<{ id: string; file: AskedFile } | null>(null);
  const [saidOf, setSaidOf] = useState<string | null>(null);
  useEffect(() => {
    if (!isAsked) return undefined;
    let isLeft = false;
    let asked = 0;
    const read = () => {
      const mine = ++asked;
      void call('task_ask_file', { ask: id }).then((reply) => {
        if (isLeft || mine !== asked) return;
        // A request that waits no more leaves the page by itself.
        if (reply.kind === 'ok' && reply.value.kind === 'not-asked') return;
        const file: AskedFile = reply.kind === 'ok' ? (reply.value as AskedFile) : { kind: 'late' };
        // A later read that failed says less than the one before it.
        setFound((before) => (file.kind === 'late' && before?.id === id ? before : { id, file }));
      });
    };
    read();
    const says = holdFor(() => setSaidOf(id), QUIET_MS);
    const late = deadline(() => setFound((before) => (before?.id === id ? before : { id, file: { kind: 'late' } })), MOST_WAIT_MS);
    window.addEventListener('focus', read);
    return () => {
      isLeft = true;
      says();
      late();
      window.removeEventListener('focus', read);
    };
  }, [id, isAsked]);
  if (!isAsked) return null;
  return found?.id === id ? { is: 'read', file: found.file } : { is: 'reads', isSaid: saidOf === id };
}
