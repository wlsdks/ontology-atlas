import { useEffect, useState } from 'react';

import type { NewTaskChoices } from '@/shared/contract/new-tasks';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';

/** What Start would make of the example, as Rust answers it. */
export interface StartExample {
  branch: string;
  /** How much of the branch the prefix is. */
  prefixLength: number;
  folder: string;
  /** What is typed gives no branch, so the rest is what the last good one gave. */
  isPrefixRefused: boolean;
}

/**
 * Asks what `message` would become with what is kept, and with `typed` in place of the kept prefix. The last
 * answer stands while a newer one is asked for; `null` before the first, and where nothing can start.
 */
export function useStartExample(repositoryPath: string, message: string, choices: NewTaskChoices | null, typed: string | null): StartExample | null {
  const [example, setExample] = useState<{ of: string; is: StartExample | null } | null>(null);
  useEffect(() => {
    if (choices === null) return undefined;
    let isOver = false;
    // Where the kept folder takes none, the names still come from the place Atlas would use by itself.
    const place = choices.place.kept && choices.place.kept.stands !== 'usable' ? { kind: 'beside' as const } : undefined;
    const ask = (branch: string | null) => startedWorkLink.preview({ repositoryPath, message, branch, place });
    const answer = async (): Promise<StartExample | null> => {
      const plain = await ask(null);
      if (plain.is === 'refused') return null;
      const kept = choices.prefix ?? '';
      const own = { branch: plain.branch, prefixLength: plain.branch.startsWith(kept) ? kept.length : 0, folder: plain.folder, isPrefixRefused: false };
      if (typed === null || typed.trim() === kept) return own;
      const name = plain.branch.slice(own.prefixLength);
      const asked = await ask(`${typed.trim()}${name}`);
      if (asked.is === 'refused') return own;
      if (asked.problem?.is === 'nameInvalid') return { ...own, isPrefixRefused: true };
      return { branch: asked.branch, prefixLength: Math.max(0, asked.branch.length - name.length), folder: asked.folder, isPrefixRefused: false };
    };
    void answer().then(
      (is) => {
        if (!isOver) setExample((last) => ({ of: repositoryPath, is: is?.isPrefixRefused && last?.of === repositoryPath && last.is ? { ...last.is, isPrefixRefused: true } : is }));
      },
      () => undefined,
    );
    return () => {
      isOver = true;
    };
  }, [repositoryPath, message, choices, typed]);
  return example?.of === repositoryPath ? example.is : null;
}
