import { useEffect, useState } from 'react';

import { call } from '@/shared/lib/atlas-client/call';
import { readUntilInTime } from '@/shared/lib/work-status/late-read';

import { charactersOf, LONGEST_PASSED } from './passing';

const MASK = '••••';

/** A selected part as it goes, and whether something of it goes masked. */
interface PartShown {
  words: string;
  isMasked: boolean;
}

/**
 * What Rust would type of the selected `part`. `text` is the answer as it was written, and `null` where nothing in it
 * is masked: a part of it then goes as it is. `null` until it is known, and a mask alone where Rust cannot tell.
 */
export function usePartShown(part: string | null, text: string | null): PartShown | null {
  const [told, setTold] = useState<{ part: string; text: string; shown: PartShown } | null>(null);
  const isAsked = part !== null && text !== null && charactersOf(part) <= LONGEST_PASSED;
  useEffect(() => {
    if (!isAsked) return;
    return readUntilInTime({
      read: () => call('talk_part_shown', { text, part }),
      answered: ({ shown }) => setTold({ part, text, shown: { words: shown ?? part, isMasked: shown !== null } }),
      failed: () => setTold({ part, text, shown: { words: MASK, isMasked: true } }),
    });
  }, [isAsked, part, text]);
  if (part === null) return null;
  if (!isAsked) return { words: part, isMasked: false };
  return told !== null && told.part === part && told.text === text ? told.shown : null;
}
