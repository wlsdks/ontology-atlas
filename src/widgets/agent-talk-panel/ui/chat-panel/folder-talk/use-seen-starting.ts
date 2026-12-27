import { useEffect, useState } from 'react';

import { holdFor } from '@/shared/lib/scheduling/delays';

/** A start shorter than this says nothing. */
const SAID_AFTER_MS = 200;
/** Once said, it stays long enough to be read. */
const SAID_FOR_MS = 400;

/** Whether the start is said: not one that is over at once, and never for a blink. */
export function useSeenStarting(isStarting: boolean): boolean {
  const [isSaid, setSaid] = useState(false);
  const [isReadable, setReadable] = useState(false);
  useEffect(() => (isStarting && !isSaid ? holdFor(() => setSaid(true), SAID_AFTER_MS) : undefined), [isSaid, isStarting]);
  useEffect(() => (isSaid ? holdFor(() => setReadable(true), SAID_FOR_MS) : undefined), [isSaid]);
  if (isSaid && isReadable && !isStarting) {
    setSaid(false);
    setReadable(false);
  }
  return isSaid;
}
