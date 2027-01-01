import { useEffect, useState } from 'react';

import { call } from '@/shared/lib/atlas-client/call';
import { readUntilInTime } from '@/shared/lib/work-status/late-read';

const MASK = '••••';

/**
 * Words of an agent as a screen shows them, with what may be a secret masked by Rust. Empty until Rust has
 * answered, and a mask alone where it could not: the words themselves are never drawn in their place.
 */
export function useWordsShown(texts: readonly string[]): (text: string) => string {
  const asked = JSON.stringify([...new Set(texts)]);
  const [shownOf, setShownOf] = useState<ReadonlyMap<string, string>>(() => new Map());
  useEffect(() => {
    const words = JSON.parse(asked) as string[];
    if (words.length === 0) return;
    return readUntilInTime({
      read: () => call('talk_words_shown', { texts: words }),
      answered: ({ shown }) => setShownOf(new Map(words.map((text, at) => [text, shown[at] === null ? text : shown[at] ?? MASK]))),
      failed: () => setShownOf(new Map(words.map((text) => [text, MASK]))),
    });
  }, [asked]);
  return (text) => shownOf.get(text) ?? '';
}
