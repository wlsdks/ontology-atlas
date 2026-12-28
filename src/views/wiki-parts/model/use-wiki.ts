import { useCallback, useMemo, useRef } from 'react';

import type { AskedMap, RecentChange, WikiPartOutput, WikiPlace, WikiRecentOutput } from '@/shared/contract/wiki';
import { call } from '@/shared/lib/atlas-client/call';
import type { LiveFact } from '@/shared/lib/live-fact/live-facts';
import { useLiveFact } from '@/shared/lib/live-fact/use-live-fact';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';

import { keyOfPlace } from './parts';

/** Without a new commit an answer costs a look at where the branch stands. */
const EVERY_MS = 5_000;
/** A search reads the history again each time. */
const FOUND_EVERY_MS = 60_000;

/** The map moved while it was asked about: the page knows the new one by the next look. */
const settled = <Answer extends { kind: string }>(answer: Answer) => {
  if (answer.kind === 'map-moved') throw new Error(answer.kind);
  return answer as Exclude<Answer, { kind: 'map-moved' }>;
};

/** Keeps the answer before while the new one says the same, so nothing is drawn again. */
function useSteady<Answer>() {
  const last = useRef<{ text: string; answer: Answer } | null>(null);
  return useCallback((answer: Answer) => {
    const text = JSON.stringify(answer);
    if (last.current?.text !== text) last.current = { text, answer };
    return last.current.answer;
  }, []);
}

export type WikiRecent = Exclude<WikiRecentOutput, { kind: 'map-moved' }>;
export type WikiPartRead = Exclude<WikiPartOutput, { kind: 'map-moved' }>;

/** The newest reasons that still stand, kept current while the screen shows them. `null` asks nothing. */
export function useWikiRecent(repositoryPath: string | null, map: AskedMap | null, concepts: readonly string[], attempt: number): LiveFact<WikiRecent> {
  const steady = useSteady<WikiRecent>();
  const minutesEast = -new Date().getTimezoneOffset();
  const isByMap = map !== null && concepts.length > 0;
  const name = useMemo(() => JSON.stringify(['wiki recent', attempt, isByMap]), [attempt, isByMap]);
  return useLiveFact(repositoryPath === null ? null : { name, repository: repositoryPath, everyMs: EVERY_MS }, async () => {
    const reply = await call('wiki_recent', { repositoryPath: repositoryPath!, map, concepts, minutesEast });
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    return steady(settled(reply.value));
  });
}

/** The commits behind one part's code, kept current in the same way. */
export function useWikiPart(repositoryPath: string, map: AskedMap | null, place: WikiPlace, attempt: number): LiveFact<WikiPartRead> {
  const steady = useSteady<WikiPartRead>();
  return useLiveFact({ name: JSON.stringify(['wiki part', attempt, place.kind, keyOfPlace(place)]), repository: repositoryPath, everyMs: EVERY_MS }, async () => {
    if (place.kind === 'concept' && map === null) throw new Error('map-moved');
    const reply = await call('wiki_part', { repositoryPath, part: place.kind === 'folder' ? place : { ...place, map: map! } });
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    return steady(settled(reply.value));
  });
}

/** The person has stopped typing. */
const TYPED_MS = 250;
const NOTHING: LiveFact<readonly RecentChange[]> = { value: [], isOld: false, hasFailed: false };

/** Every reason with `query` in it that still stands, from the whole history; no `value` while it is looked for. */
export function useFoundReasons(repositoryPath: string | null, map: AskedMap | null, concepts: readonly string[], query: string): Pick<LiveFact<readonly RecentChange[]>, 'value' | 'hasFailed'> {
  const typed = query.trim();
  const words = useDebounced(typed, TYPED_MS);
  const isAsked = repositoryPath !== null && words !== '';
  const answer = useLiveFact<readonly RecentChange[]>(isAsked ? { name: JSON.stringify(['wiki find', words]), repository: repositoryPath, everyMs: FOUND_EVERY_MS } : null, async () => {
    const reply = await call('wiki_find', { repositoryPath: repositoryPath!, map, concepts, words });
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    const told = settled(reply.value);
    if (told.kind === 'unread') throw new Error(told.why);
    return told.found;
  });
  if (typed === '' || repositoryPath === null) return NOTHING;
  return typed === words ? answer : { value: undefined, hasFailed: false };
}
