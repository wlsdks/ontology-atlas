import { useState } from 'react';

import { arrange, type Part, type PartsOrder } from '../../../model/work/changed-parts';
import type { TaskChangesRead } from '../../../model/work/changes-reader';

export interface PanelOrder {
  parts: Part[];
  order: PartsOrder;
}

/** One task's files in the order they were first drawn in, held while the task is chosen: the panel and the open file's arrows go by it. */
export function usePanelOrder(task: string | null, read: TaskChangesRead | null): PanelOrder | null {
  const [held, setHeld] = useState<{ task: string | null; order: PartsOrder } | null>(null);
  const isRead = read?.kind === 'read' && read.total.files > 0;
  const arranged = isRead ? arrange(read, held?.task === task ? held.order : null) : null;
  if (held && held.task !== task && !arranged) setHeld(null);
  if (arranged && (held?.task !== task || held.order !== arranged.order)) setHeld({ task, order: arranged.order });
  return arranged;
}
