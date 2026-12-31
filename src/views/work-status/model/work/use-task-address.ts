import { useLayoutEffect, useRef } from 'react';

import type { MonitorAddress, MonitorGo } from '@/widgets/work-monitor';

export interface TaskAddressParts {
  address: Pick<MonitorAddress, 'tab' | 'task'>;
  /** The open task, or `new`; `null` until it is settled what opens first. */
  open: string | null;
  /** Whether a task of this name can be opened. */
  isListed: (task: string) => boolean;
  openTask: (task: string) => void;
  nameTask: MonitorGo['nameTask'];
}

/**
 * Keeps the open task and the address the same. What the person opens is written into the entry on
 * show, which `MonitorGo.step` made for it; an entry that Back or Forward brings names its own task, and that
 * one opens. A write arrives later than it is made, so those on their way are known and none is taken
 * for a move of the person's.
 */
export function useTaskAddress({ address: { tab, task }, open, isListed, openTask, nameTask }: TaskAddressParts) {
  const seen = useRef<string | null>(null);
  const onTheWay = useRef<string[]>([]);
  useLayoutEffect(() => {
    if (tab !== 'sessions') {
      seen.current = null;
      onTheWay.current = [];
      return;
    }
    if (open === null) {
      // What opens first reads the address itself, and a press before that goes over it.
      seen.current = task;
      return;
    }
    const hasMoved = task !== seen.current;
    seen.current = task;
    if (hasMoved) {
      const at = task === null ? -1 : onTheWay.current.indexOf(task);
      // A later write takes the place of those before it.
      onTheWay.current = at < 0 ? [] : onTheWay.current.slice(at + 1);
      if (at < 0 && task !== null && task !== open && isListed(task)) return openTask(task);
    }
    if (task === open || onTheWay.current.at(-1) === open) return;
    onTheWay.current.push(open);
    nameTask(open);
  });
}
