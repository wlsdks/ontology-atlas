import { useState } from 'react';

import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';

/**
 * When a conversation was last spoken in, so that two of one day differ; `null` where nothing tells
 * it. What is today counts from the mount, so a list calls this inside what mounts as it opens.
 */
export function useTimeOfTalk(): (updatedAt: string | null) => string | null {
  const [now] = useState(() => Date.now());
  const clockTime = useClockTime(now);
  return (updatedAt) => {
    const at = Date.parse(updatedAt ?? '');
    return Number.isNaN(at) ? null : clockTime(at);
  };
}
