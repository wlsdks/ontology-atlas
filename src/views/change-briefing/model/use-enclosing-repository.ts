import { useCallback, useEffect, useRef, useState } from 'react';
import { gitEnclosingRepository, type EnclosingRepository } from '@/shared/lib/git/tauri-git';

const NOTHING: EnclosingRepository = { root: null, untrackedProject: null };

/**
 * What Merged may read in place of a missing binding: `enclosing` (`historySource`'s) is undefined
 * until `ask` settles it for this folder and project, then a path or null; `untrackedProject` names
 * the project Git tracks none of. The page asks only once the project's bound read found no
 * binding. Kept per folder and project, not per reload: a reload re-reads the history, never the
 * decision. An untracked project is asked again once the page starts Git there (`askAgain`), and
 * when the window regains focus, since the person may start it in a terminal and come back; only
 * the latest ask for a key may settle it.
 */
export function useEnclosingRepository(vault: string | null, project: string) {
  const key = JSON.stringify([vault, project]);
  const [settled, setSettled] = useState<Readonly<Record<string, EnclosingRepository>>>({});
  const asked = useRef(new Map<string, number>());
  const ask = useCallback((again = false) => {
    if (!vault || (asked.current.has(key) && !again)) return;
    const serial = (asked.current.get(key) ?? 0) + 1;
    asked.current.set(key, serial);
    const settle = (answer: EnclosingRepository | null) => {
      if (asked.current.get(key) !== serial) return;
      setSettled(previous => ({ ...previous, [key]: answer ?? NOTHING }));
    };
    void gitEnclosingRepository(vault, project).then(settle, () => settle(null));
  }, [vault, project, key]);
  const answer = key in settled ? settled[key] : undefined;
  const untrackedProject = answer?.untrackedProject ?? null;
  useEffect(() => {
    if (!untrackedProject) return;
    const askAgain = () => ask(true);
    window.addEventListener('focus', askAgain);
    return () => window.removeEventListener('focus', askAgain);
  }, [untrackedProject, ask]);
  const askOnce = useCallback(() => ask(), [ask]);
  const askAgain = useCallback(() => ask(true), [ask]);
  return { enclosing: answer ? answer.root : undefined, untrackedProject, ask: askOnce, askAgain };
}
