import { useCallback, useEffect, useRef, useState } from 'react';

import type { TaskAsk } from '@/shared/contract/task-asks';
import { call } from '@/shared/lib/atlas-client/call';
import { deadline, holdFor } from '@/shared/lib/scheduling/delays';

import type { AskedFile } from '../../../model/work/written-file';

/** A read that takes no longer is not told of. */
const QUIET_MS = 200;
/** The most a person waits to answer: what the file holds is then said to be unknown. */
const MOST_WAIT_MS = 2_000;

/** `null`: the request writes no whole file. `turn` is another number for another answer. */
export type AskedFileRead = { is: 'read'; file: AskedFile; turn: number } | { is: 'reads'; isSaid: boolean } | null;

export type LookedAgain = 'same' | 'changed' | 'unread';

interface Found {
  id: string;
  file: AskedFile;
  turn: number;
}

/** Whether the newest commit has the text is another matter than the text. */
const textOf = (file: AskedFile) => JSON.stringify(file.kind === 'there' ? { ...file, isCommitted: null } : file);

/** A read that failed says less than the one before it. A turn is another text, and Git's word on the same one opens none. */
function newer(before: Found | null, id: string, file: AskedFile): Found {
  if (before?.id !== id) return { id, file, turn: (before?.turn ?? 0) + 1 };
  if (file.kind === 'late') return before;
  if (textOf(before.file) !== textOf(file)) return { id, file, turn: before.turn + 1 };
  return file.kind !== 'there' || file.isCommitted === null ? before : { ...before, file };
}

/** `null`: the request waits no more, and leaves the page by itself. */
async function readFileOf(ask: string): Promise<AskedFile | null> {
  const reply = await call('task_ask_file', { ask });
  if (reply.kind !== 'ok') return { kind: 'late' };
  return reply.value.kind === 'not-asked' ? null : reply.value;
}

/** What stands where the agent asks to write a whole file, read as the request shows and again as the window comes back. `lookAgain` reads it once more, before an Allow of what was shown goes out. */
export function useAskedFile({ id, what }: Pick<TaskAsk, 'id' | 'what'>): { file: AskedFileRead; lookAgain: () => Promise<LookedAgain> } {
  const isAsked = what.kind === 'write';
  const [found, setFound] = useState<Found | null>(null);
  const shown = useRef(found);
  const take = useCallback((file: AskedFile) => {
    shown.current = newer(shown.current, id, file);
    setFound(shown.current);
  }, [id]);
  const [saidOf, setSaidOf] = useState<string | null>(null);
  useEffect(() => {
    if (!isAsked) return undefined;
    let isLeft = false;
    let asked = 0;
    const read = () => {
      const mine = ++asked;
      void readFileOf(id).then((file) => {
        if (!isLeft && mine === asked && file !== null) take(file);
      });
    };
    read();
    const says = holdFor(() => setSaidOf(id), QUIET_MS);
    const late = deadline(() => take({ kind: 'late' }), MOST_WAIT_MS);
    window.addEventListener('focus', read);
    return () => {
      isLeft = true;
      says();
      late();
      window.removeEventListener('focus', read);
    };
  }, [id, isAsked, take]);
  const lookAgain = useCallback(async (): Promise<LookedAgain> => {
    // What stood there as the person pressed: a read that was under way may put another text on show meanwhile.
    const pressedOn = shown.current;
    // Who allows what nobody could read has nothing to compare.
    if (!isAsked || pressedOn?.file.kind === 'late') return 'same';
    const late = new Promise<AskedFile>((resolve) => void deadline(() => resolve({ kind: 'late' }), MOST_WAIT_MS));
    const file = await Promise.race([readFileOf(id), late]);
    if (file === null) return 'same';
    if (file.kind === 'late') return 'unread';
    take(file);
    return shown.current?.id === pressedOn?.id && shown.current?.turn === pressedOn?.turn ? 'same' : 'changed';
  }, [id, isAsked, take]);
  const file: AskedFileRead = !isAsked ? null : found?.id === id ? { is: 'read', file: found.file, turn: found.turn } : { is: 'reads', isSaid: saidOf === id };
  return { file, lookAgain };
}
