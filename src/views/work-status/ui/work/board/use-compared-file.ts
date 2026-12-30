import { useEffect, useState } from 'react';

import type { WorktreeFileCompareOutput } from '@/shared/contract/work-changes';
import type { Reply } from '@/shared/lib/atlas-client/call';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { worktreeFileCompare } from '@/shared/lib/started-work/tauri-started-work-link';

/** A read this quick says nothing of itself. */
const BEFORE_WORDS_MS = 200;

export interface ComparedFile {
  path: string;
  reply: Reply<WorktreeFileCompareOutput>;
}

/** What two worktrees each changed in `path`, read as it opens and when the person asks again. Its text leaves memory with the screen. */
export function useComparedFile(root: string, here: string, there: string, path: string): { read: ComparedFile | null; isSlow: boolean; readAgain: () => void } {
  const [held, setHeld] = useState<ComparedFile | null>(null);
  const [slowTurn, setSlowTurn] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const asked = `${path} ${turn}`;
  useEffect(() => {
    let isWanted = true;
    const cancelWords = holdFor(() => setSlowTurn(asked), BEFORE_WORDS_MS);
    void worktreeFileCompare(root, here, there, path).then((reply) => {
      cancelWords();
      if (!isWanted) return;
      setSlowTurn(null);
      setHeld({ path, reply });
    });
    return () => {
      isWanted = false;
      cancelWords();
    };
  }, [root, here, there, path, asked]);
  return { read: held?.path === path ? held : null, isSlow: slowTurn === asked, readAgain: () => setTurn((before) => before + 1) };
}
