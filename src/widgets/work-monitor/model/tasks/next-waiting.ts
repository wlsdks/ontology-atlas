import type { TaskAsk } from '@/shared/contract/task-asks';

/** The task after `onShow` among those that ask, the one that asked first in front and round to it again; `null` where nobody asks. */
export function nextWaitingTask(asks: readonly Pick<TaskAsk, 'task'>[], onShow: string | null): string | null {
  const waiting = [...new Set(asks.map(({ task }) => task))];
  return waiting[(onShow === null ? 0 : waiting.indexOf(onShow) + 1) % waiting.length] ?? null;
}
