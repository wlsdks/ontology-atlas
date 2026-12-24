import { useState } from 'react';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

import { usePageVisible } from '../../model/use-visible-clock';

/** Whole seconds since `atMs`, counted on while the page is shown. */
export function useSecondsSince(atMs: number): number {
  const visible = usePageVisible();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const seconds = Math.max(0, Math.floor((nowMs - atMs) / 1000));
  useTimeout(() => setNowMs(Date.now()), visible ? { at: atMs + (seconds + 1) * 1000 } : null);
  return seconds;
}
