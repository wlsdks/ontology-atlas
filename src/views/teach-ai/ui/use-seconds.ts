import { useEffect, useState } from 'react';

import { pollAgain } from '@/shared/lib/scheduling/delays';

/** Which second it is since `since`, from the first: each tick is a new number, so the next one is always waited for. */
const secondsOf = (since: number) => Math.max(0, Math.floor((Date.now() - since) / 1000)) + 1;

export function useSeconds(since: number): number {
  const [told, setTold] = useState({ since, seconds: secondsOf(since) });
  const seconds = told.since === since ? told.seconds : secondsOf(since);
  useEffect(() => pollAgain(() => setTold({ since, seconds: secondsOf(since) }), 1000 - ((Date.now() - since) % 1000)), [since, seconds]);
  return seconds;
}
