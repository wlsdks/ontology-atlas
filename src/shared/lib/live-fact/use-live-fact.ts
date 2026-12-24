import { useCallback, useSyncExternalStore } from 'react';

import { useLatestRef } from '../use-latest-ref';
import { createLiveFacts, factKey, NOTHING_KNOWN, type Fact, type LiveFact } from './live-facts';

const liveFacts = createLiveFacts();
const nothingKnown = () => NOTHING_KNOWN;

/**
 * `fact` as it is now, read by `read` at the fact's pace while the calling screen and the window are
 * shown; `null` reads nothing. An answer equal to the one shown (`Object.is`) draws nothing again.
 */
export function useLiveFact<T>(fact: Fact | null, read: () => Promise<T>): LiveFact<T> {
  const latestRead = useLatestRef(read);
  const { name, repository, everyMs } = fact ?? { name: null, repository: '', everyMs: 0 };
  const subscribe = useCallback(
    (tell: () => void) => (name === null ? () => undefined : liveFacts.hold({ name, repository, everyMs }, () => latestRead.current(), tell)),
    [name, repository, everyMs, latestRead],
  );
  const shown = useSyncExternalStore(subscribe, () => (fact ? liveFacts.shown(factKey(fact)) : NOTHING_KNOWN), nothingKnown);
  // Two reads under one name answer the same kind of thing, which is what `Fact.name` says.
  return shown as LiveFact<T>;
}
