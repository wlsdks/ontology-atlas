import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';

import type { TaskAsk, TaskAsksItem, TaskAsksSnapshot } from '@/shared/contract/task-asks';
import { openStream } from '@/shared/lib/atlas-client/open-stream';

/** The requests that stand after what the stream told. O(requests). */
export function asksAfter(asks: readonly TaskAsk[], told: TaskAsksSnapshot | TaskAsksItem): readonly TaskAsk[] {
  if (!('kind' in told)) return told.asks;
  if (told.kind === 'came') return [...asks.filter(({ id }) => id !== told.ask.id), told.ask];
  if (told.kind === 'went') return asks.filter(({ id }) => id !== told.id);
  return told.kind === 'left' ? asks.filter(({ terminal }) => terminal !== told.terminal) : asks;
}

/** What the agents of started tasks ask now, read only while `isAsked`. */
export function useTaskAsks(isAsked: boolean): readonly TaskAsk[] {
  const [asks, setAsks] = useState<readonly TaskAsk[]>([]);
  useEffect(() => {
    if (!isAsked || !isTauri()) return undefined;
    const close = openStream('task_asks', {}, {
      onSnapshot: (snapshot) => setAsks((before) => asksAfter(before, snapshot)),
      onItem: (item) => setAsks((before) => asksAfter(before, item)),
      onFailed: () => setAsks([]),
    });
    return () => {
      close();
      setAsks([]);
    };
  }, [isAsked]);
  return asks;
}
