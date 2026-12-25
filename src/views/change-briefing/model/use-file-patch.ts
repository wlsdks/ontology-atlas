import { useCallback, useEffect, useState } from 'react';

import type { FinishedWork } from '@/shared/contract/git-history';
import { gitSourceBriefingPatch, type ChangeBriefingPatch } from '@/shared/lib/git/tauri-change-briefing';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

const UNREAD: ChangeBriefingPatch = { status: 'unavailable', patch: '', truncated: false };

/** What one file of `work` changed: `null` while it is read. A patch once read is kept, as its two commits never change. */
export function useFilePatch({ sourceRoot, head, base, tip }: FinishedWork, path: string): { patch: ChangeBriefingPatch | null; readAgain: () => void } {
  const key = `patch:${sourceRoot}\0${base ?? ''}\0${tip}\0${path}`;
  const [asked, setAsked] = useState(0);
  const [read, setRead] = useState<{ key: string; asked: number; patch: ChangeBriefingPatch } | null>(null);
  const kept = readArrivalMemory<ChangeBriefingPatch>(key);
  const isKept = kept !== undefined;
  useEffect(() => {
    if (isKept) return undefined;
    let isLeft = false;
    const settle = (patch: ChangeBriefingPatch) => {
      if (patch.status !== 'unavailable' && patch.status !== 'stale') writeArrivalMemory(key, patch);
      if (!isLeft) setRead({ key, asked, patch });
    };
    gitSourceBriefingPatch(sourceRoot, head, base, tip, path).then((patch) => settle(patch ?? UNREAD), () => settle(UNREAD));
    return () => {
      isLeft = true;
    };
  }, [isKept, key, asked, sourceRoot, head, base, tip, path]);
  const readAgain = useCallback(() => setAsked((times) => times + 1), []);
  return { patch: kept ?? (read?.key === key && read.asked === asked ? read.patch : null), readAgain };
}
