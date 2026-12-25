import { useEffect, useState } from 'react';

import { sleep } from '@/shared/lib/scheduling/sleep';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { startedWorkFile } from '@/shared/lib/started-work/tauri-started-work-link';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { answerOf, type FileAnswer, type SinceRead } from '../../../model/work/file-answer';

/** The file before stays this long, so a quick answer shows no sentence between the two. */
const BEFORE_WORDS_MS = 200;
const WORDS_LEAST_MS = 400;

export interface ShownFile {
  task: string;
  path: string;
  /** `reading` is said only once the read is slow; `opening` shows nothing yet. */
  answer: FileAnswer | { is: 'opening' } | { is: 'reading' };
  /** A later read found this of a text that stays as it was read. */
  found: SinceRead | null;
  /** The list as it stood when the answer came. */
  list: TaskChangesRead | null;
}

/** The open file as it was last read. It is read when it opens and when the person asks for it, never by itself. */
export function useFileRead(task: StartedTask | null, path: string | null, list: TaskChangesRead | null): { shown: ShownFile | null; readAgain: () => void } {
  const [held, setHeld] = useState<ShownFile | null>(null);
  const [turn, setTurn] = useState(0);
  const latestList = useLatestRef(list);
  const [id, repository] = [task?.id ?? null, task?.repository ?? null];
  // A closed file leaves nothing of its text behind.
  if (held && (path === null || held.task !== id)) setHeld(null);
  useEffect(() => {
    if (id === null || repository === null || path === null) return undefined;
    let isWanted = true;
    let saidAtMs: number | null = null;
    const show = (answer: ShownFile['answer']) =>
      setHeld((before) => {
        const hasText = before?.task === id && before.path === path && before.answer.is === 'text';
        if (hasText && (answer.is === 'noLonger' || answer.is === 'folderGone')) return { ...before, found: answer.is };
        return { task: id, path, answer, found: null, list: latestList.current };
      });
    const cancelWords = holdFor(() => {
      saidAtMs = Date.now();
      show({ is: 'reading' });
    }, BEFORE_WORDS_MS);
    void startedWorkFile(repository, id, path).then(async (reply) => {
      cancelWords();
      if (saidAtMs !== null) await sleep(Math.max(0, saidAtMs + WORDS_LEAST_MS - Date.now()));
      if (isWanted) show(answerOf(reply));
    });
    return () => {
      isWanted = false;
      cancelWords();
    };
  }, [id, repository, path, turn, latestList]);
  const opening = id !== null && path !== null ? { task: id, path, answer: { is: 'opening' as const }, found: null, list: null } : null;
  const isHeld = held !== null && path !== null && held.task === id;
  return { shown: isHeld ? held : opening, readAgain: () => setTurn((before) => before + 1) };
}
