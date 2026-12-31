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
 * The plan of a cleanup without a fetch, read again whenever `madeOf` changes; the last one stands until then,
 * and with none yet the first to arrive does, though a newer one is on its way. `fetch` has origin asked first,
 * and removes nothing.
 */
export function useCleanupPlan(root: string, isAsking: boolean, madeOf: string): Told & { fetchPlan: () => Promise<void> } {
  const [told, setTold] = useState(NOTHING_TOLD);
  const lastAsk = useRef(0);
  /** Asks up to this one are dropped: one that began before a fetch would tell of the time before. */
  const droppedTo = useRef(0);
  /** Each ask has Git look at every file of every worktree, so the next one waits, and those it overtakes are never sent. */
  const running = useRef({ root, ended: Promise.resolve() });
  useEffect(() => {
    if (!isAsking) return undefined;
    const mine = ++lastAsk.current;
    const ask = async () => {
      if (mine !== lastAsk.current) return;
      const reply = await readCleanupPlan(root);
      if (mine <= droppedTo.current || running.current.root !== root) return;
      const isOvertaken = mine !== lastAsk.current;
      setTold((before) => (isOvertaken && before.isAnswered ? before : { isAnswered: true, plan: reply.kind === 'ok' ? reply.value : before.plan, fetch: before.fetch }));
    };
    const before = running.current.root === root ? running.current.ended : Promise.resolve();
    running.current = { root, ended: before.then(ask, ask) };
    return () => { lastAsk.current += 1; };
  }, [root, isAsking, madeOf]);
  const fetchPlan = async () => {
    setTold((before) => ({ ...before, fetch: 'running' }));
    const plan = await fetchCleanupPlan(root);
    lastAsk.current += 1;
    droppedTo.current = lastAsk.current;
    setTold((before) => ({ isAnswered: true, plan: plan ?? before.plan, fetch: plan === null || plan.fetch === 'failed' ? 'failed' : 'none' }));
  };
  return { ...told, fetchPlan };
}
