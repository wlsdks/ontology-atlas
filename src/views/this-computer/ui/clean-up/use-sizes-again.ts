import { useEffect, useState } from 'react';

import { modalStands } from '@/shared/lib/overlays/escape-layers';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { rereadWorktrees } from '@/widgets/work-monitor';

/** What kept a build cache from being judged is mostly over in seconds; a reading of every file is not repeated for long. */
const FIRST_MS = 5000;
const NEXT_MS = 30_000;
const MOST = 5;
const HELD_MS = 1000;

/** Rows never move under an open menu or question. */
const isHeldOpen = () => modalStands() || document.querySelector('[role="menu"]:not([inert], [inert] *)') !== null;

/** Reads the sizes again by itself while `isWanted`, a few times in one visit; the old ones stand until the new ones came. */
export function useSizesAgain(root: string, isWanted: boolean): void {
  const [asked, setAsked] = useState({ root, times: 0 });
  const times = asked.root === root ? asked.times : 0;
  useEffect(() => {
    if (!isWanted || times >= MOST) return undefined;
    const ask = () => {
      if (isHeldOpen()) {
        cancel = pollAgain(ask, HELD_MS);
        return;
      }
      setAsked({ root, times: times + 1 });
      rereadWorktrees();
    };
    let cancel = pollAgain(ask, times === 0 ? FIRST_MS : NEXT_MS);
    return () => cancel();
  }, [root, isWanted, times]);
}
