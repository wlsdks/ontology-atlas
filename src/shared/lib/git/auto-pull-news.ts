import { useSyncExternalStore } from 'react';

import { followAutoPull, type AutoPullNewsNow } from './auto-pull';

const NOTHING_HEARD: AutoPullNewsNow = { changes: 0, needsPerson: [] };

let heard = NOTHING_HEARD;
let close: (() => void) | null = null;
const readers = new Set<() => void>();

function tell(now: AutoPullNewsNow) {
  heard = now;
  for (const reader of readers) reader();
}

function subscribe(reader: () => void): () => void {
  readers.add(reader);
  // The app log holds why it was refused; each reader still reads the state by itself.
  close ??= followAutoPull(tell, () => {});
  return () => {
    readers.delete(reader);
    if (readers.size > 0) return;
    close?.();
    close = null;
  };
}

/** What Auto-pull told last, over one stream however many parts of the page read it. */
export const useAutoPullNews = (): AutoPullNewsNow => useSyncExternalStore(subscribe, () => heard, () => NOTHING_HEARD);
