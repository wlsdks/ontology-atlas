import { useEffect, useRef, useState } from 'react';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { readCleanupPlan } from '@/shared/lib/work-status/tauri-cleanup';
import { fetchCleanupPlan } from '@/widgets/work-monitor';

interface Told {
  isAnswered: boolean;
  plan: CleanupPlan | null;
  /** The fetch a person pressed. */
  fetch: 'none' | 'running' | 'failed';
}
const NOTHING_TOLD: Told = { isAnswered: false, plan: null, fetch: 'none' };

/**
 * The plan of a cleanup without a fetch, read again whenever `madeOf` changes; the last one stands until then.
 * `fetch` has origin asked first, and removes nothing.
 */
export function useCleanupPlan(root: string, isAsking: boolean, madeOf: string): Told & { fetchPlan: () => Promise<void> } {
  const [told, setTold] = useState(NOTHING_TOLD);
  /** Only the last ask is taken: one that began before a fetch would tell of the time before. */
  const lastAsk = useRef(0);
  useEffect(() => {
    if (!isAsking) return undefined;
    const mine = ++lastAsk.current;
    void readCleanupPlan(root).then((reply) => {
      if (mine === lastAsk.current) setTold((before) => ({ isAnswered: true, plan: reply.kind === 'ok' ? reply.value : before.plan, fetch: before.fetch }));
    });
    return () => { lastAsk.current += 1; };
  }, [root, isAsking, madeOf]);
  const fetchPlan = async () => {
    setTold((before) => ({ ...before, fetch: 'running' }));
    const plan = await fetchCleanupPlan(root);
    lastAsk.current += 1;
    setTold((before) => ({ isAnswered: true, plan: plan ?? before.plan, fetch: plan === null || plan.fetch === 'failed' ? 'failed' : 'none' }));
  };
  return { ...told, fetchPlan };
}
