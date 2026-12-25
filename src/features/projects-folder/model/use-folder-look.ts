import { useEffect, useMemo, useState } from 'react';

import type { Look } from '@/shared/contract/projects-folder';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { lookAgain, seeFolder } from '@/shared/lib/projects-folder/tauri-projects-folder';

const FAST_MS = 60;
const SLOW_MS = 400;
/** Most folders are done by then; a slow disk is asked less often. */
const FAST_FOR_MS = 2000;

export interface FolderLook {
  /** `null` before the first answer. */
  look: Look | null;
  isOver: boolean;
  /** Atlas gave no answer, which `again` asks for once more. */
  isUnanswered: boolean;
}

const NOTHING_YET: FolderLook = { look: null, isOver: false, isUnanswered: false };

const pause = (ms: number) => new Promise<void>((resolve) => void pollAgain(resolve, ms));

/** Follows the look through the picked folder until it is over; `isOn` is false where none was begun. */
export function useFolderLook(isOn: boolean) {
  const [seen, setSeen] = useState(NOTHING_YET);
  const [asked, setAsked] = useState({ round: 0, isAnew: false });

  useEffect(() => {
    if (!isOn) return;
    let isLeft = false;
    void (async () => {
      if (asked.isAnew) await lookAgain();
      const began = performance.now();
      let number = 0;
      while (!isLeft) {
        const reply = await seeFolder(number);
        if (isLeft) return;
        if (reply.kind === 'failed') {
          setSeen((before) => ({ ...before, isOver: true, isUnanswered: true }));
          return;
        }
        const { look, isOver } = reply.value;
        number = reply.value.number;
        // What was told before stands until there is something newer to show in its place.
        setSeen((before) => (look === null && before.isOver === isOver && !before.isUnanswered ? before : { look: look ?? before.look, isOver, isUnanswered: false }));
        if (isOver) return;
        await pause(performance.now() - began < FAST_FOR_MS ? FAST_MS : SLOW_MS);
      }
    })();
    return () => {
      isLeft = true;
    };
  }, [isOn, asked]);

  const asks = useMemo(() => ({
    /** Looks through the folder anew, as after the person allowed it. */
    again: () => {
      setSeen((before) => ({ ...before, isOver: false }));
      setAsked(({ round }) => ({ round: round + 1, isAnew: true }));
    },
    /** Hears what the same look has now, as after a project was added to it. */
    refresh: () => setAsked(({ round }) => ({ round: round + 1, isAnew: false })),
  }), []);
  return { seen, ...asks };
}
