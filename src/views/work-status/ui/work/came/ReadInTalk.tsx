import { useState } from 'react';

import { useReadInSight } from './use-read-in-sight';

/** The conversation in the middle says how the agent came to rest, so the end is read there. Each end has its own, by its key. */
export function ReadInTalk({ isInSight, onRead }: { isInSight: boolean; onRead: () => void }) {
  const [isRead, setIsRead] = useState(false);
  useReadInSight(isInSight && !isRead, () => {
    setIsRead(true);
    onRead();
  });
  return null;
}
