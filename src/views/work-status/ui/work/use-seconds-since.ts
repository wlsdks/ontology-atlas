import { useState } from 'react';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

import { usePageVisible } from '../../model/use-visible-clock';

/** Whole seconds since `atMs`, counted on while the page is shown; 0 while there is nothing to count. */
export function useSecondsSince(atMs: number | null): number {
  const visible = usePageVisible();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const seconds = atMs === null ? 0 : Math.max(0, Math.floor((nowMs - atMs) / 1000));
  useTimeout(() => setNowMs(Date.now()), visible && atMs !== null ? { at: atMs + (seconds + 1) * 1000 } : null);
  return seconds;
}
