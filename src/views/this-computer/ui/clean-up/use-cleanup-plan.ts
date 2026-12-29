import { useEffect, useState } from 'react';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { readCleanupPlan } from '@/shared/lib/work-status/tauri-cleanup';

/** The plan of a cleanup without a fetch, read again whenever `madeOf` changes; the last one stands until then. */
export function useCleanupPlan(root: string, isAsking: boolean, madeOf: string): { isAnswered: boolean; plan: CleanupPlan | null } {
  const [told, setTold] = useState<{ isAnswered: boolean; plan: CleanupPlan | null }>({ isAnswered: false, plan: null });
  useEffect(() => {
    if (!isAsking) return undefined;
    let isLast = true;
    void readCleanupPlan(root).then((reply) => {
      if (isLast) setTold((before) => ({ isAnswered: true, plan: reply.kind === 'ok' ? reply.value : before.plan }));
    });
    return () => { isLast = false; };
  }, [root, isAsking, madeOf]);
  return told;
}
