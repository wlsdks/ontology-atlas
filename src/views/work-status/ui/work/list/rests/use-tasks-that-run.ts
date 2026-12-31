import { useEffect, useState } from 'react';

import { terminalRunsProgram } from '@/shared/lib/terminal-host/tauri-terminal-link';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { type Monitor, runsAgent, type WorkRow } from '@/widgets/work-monitor';

const NONE: ReadonlySet<string> = new Set();

const isTrue = (told: PromiseSettledResult<boolean | null>) => told.status === 'fulfilled' && told.value === true;

/** The tasks in which a server or another command runs beside the agent, asked on Monitor's clock. */
export function useTasksThatRun(rows: readonly WorkRow[], { load, worktrees, nowMs }: Pick<Monitor, 'load' | 'worktrees' | 'nowMs'>): ReadonlySet<string> {
  // A sample may leave the ports out; what the one before told still holds then.
  const told = load.sample?.ports ?? null;
  const [ports, setPorts] = useState(told);
  if (told !== null && told !== ports) setPorts(told);
  const [busy, setBusy] = useState(NONE);
  const listed = useLatestRef(rows);
  useEffect(() => {
    let isLeft = false;
    // Of a terminal that holds an agent only the agent's own steps tell what runs beside it.
    const shells = listed.current.flatMap((row) => (row.kind === 'task' ? row.task.terminals.filter((terminal) => terminal.isRunning && !runsAgent(terminal)) : []));
    // One the system does not tell of counts as at rest: the ports still tell of a server in it.
    void Promise.allSettled(shells.map(({ id }) => terminalRunsProgram(id))).then((told) => {
      if (isLeft) return;
      const next = new Set(shells.flatMap(({ id }, index) => (isTrue(told[index]!) ? [id] : [])));
      setBusy((before) => (before.size === next.size && [...next].every((id) => before.has(id)) ? before : next));
    });
    return () => void (isLeft = true);
  }, [listed, nowMs]);
  const serves = new Set(load.status === 'off' ? [] : (told ?? ports ?? []).flatMap(({ isServer, worktreeId }) => (isServer && worktreeId !== null ? [worktreeId as string] : [])));
  const folders = new Set(worktrees.flatMap(({ id, path }) => (serves.has(id) ? [path] : [])));
  return new Set(rows.flatMap((row) => {
    if (row.kind !== 'task') return [];
    const isRunning = folders.has(row.task.folder) || row.task.terminals.some(({ id }) => busy.has(id)) || row.session?.agent.background.some(({ running }) => running) === true;
    return isRunning ? [row.key] : [];
  }));
}
