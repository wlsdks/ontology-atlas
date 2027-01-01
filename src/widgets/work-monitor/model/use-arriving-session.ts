import { useEffect, useState, useSyncExternalStore } from 'react';

import { arrivingSession, type ArrivingSession } from '@/shared/lib/navigation/session-arrival';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import type { SessionListWatch } from '@/shared/lib/work-status/use-agent-sessions';

import type { Monitor, MonitorAddress, MonitorSession } from './monitor-view';

/** The first list after a press may be one Rust still held; it runs the next a second after a session came or went. */
const LISTS_SETTLE_MS = 3000;

/** The clock of a program and that of its session differ by up to this, as Rust allows (`START_SLACK_SECONDS`). */
const START_SLACK_MS = 2000;

/** The session pressed in the menu bar that Work still looks for. */
export const useArrivingSession = () => useSyncExternalStore(arrivingSession.subscribe, arrivingSession.read, arrivingSession.read);

/**
 * Opens the task pressed in the menu bar once Work `isThere`, on the repository it settles on for the press: the Work
 * of another one would use the press up and be replaced by one that opens the longest wait. A task taken off the list
 * meanwhile is let go.
 */
export function useOpenArrivingTask(isThere: boolean, tasks: readonly { id: string }[] | null, open: (id: string) => void): void {
  const arriving = useArrivingSession();
  const latest = useLatestRef(open);
  useEffect(() => {
    if (arriving === null || !('task' in arriving) || !isThere || tasks === null) return;
    arrivingSession.write(null);
    if (tasks.some(({ id }) => id === arriving.task)) latest.current(arriving.task);
  }, [arriving, isThere, tasks, latest]);
}

/** Whether it is that session's program, not a later one that got its number. A list may name one before its start is known. */
const isItsProgram = ({ pid, startedAtMs }: MonitorSession['agent'], session: ArrivingSession): boolean =>
  'process' in session && pid === session.process && (startedAtMs === null || startedAtMs <= session.startedAtMs + START_SLACK_MS);

/**
 * The session in the pressed worktree: the one that waits. Of several where none is known to wait, `isSettled` says
 * that Work's lists have had the time to tell it.
 */
function inWorktree(sessions: readonly MonitorSession[], worktrees: Monitor['worktrees'], pressed: ArrivingSession, isSettled: boolean): MonitorSession | undefined {
  // A press by id comes from a screen that counts Claude Code alone.
  const isByPath = 'worktreePath' in pressed;
  const worktree = isByPath ? worktrees.find(({ path }) => path === pressed.worktreePath)?.id : 'worktree' in pressed ? pressed.worktree : undefined;
  if (worktree === undefined) return undefined;
  const live = sessions.filter(({ agent, endedAtMs }) => endedAtMs === null && (isByPath || agent.tool === 'claudeCode'));
  const own = live.filter(({ agent }) => !agent.isVisitor && agent.worktreeId === worktree);
  // A press by path names whichever program works there, also one started in another folder.
  const there = own.length > 0 || !isByPath ? own : live.filter(({ agent }) => agent.worktreeIds.includes(worktree));
  return there.find(({ agent }) => agent.group === 'needsYou') ?? (there.length === 1 || isSettled ? there[0] : undefined);
}

/** `watch` hears of each list Work gets, and draws nothing while no session is looked for; `notFound` is the one those lists did not name. */
export function useArrivalWatch() {
  const [notFound, setNotFound] = useState<ArrivingSession | null>(null);
  const [watch] = useState<SessionListWatch>(() => {
    let first: { of: ArrivingSession; atMs: number } | null = null;
    return {
      noteAnswer(atMs) {
        const of = arrivingSession.read();
        if (of === null) return;
        if (first?.of !== of) first = { of, atMs };
        else if (atMs - first.atMs >= LISTS_SETTLE_MS) setNotFound(of);
      },
      forget: () => undefined,
    };
  });
  return { watch, notFound };
}

/** Selects the session pressed in the menu bar once a list names its process, or by its worktree, which counts only once Work `isThere`, on its repository. One that ended meanwhile is let go, and so is one the person chose another for. */
export function useSelectArriving(notFound: ArrivingSession | null, isThere: boolean, { sessions, worktrees }: Pick<Monitor, 'sessions' | 'worktrees'>, { tab, session: selected }: MonitorAddress, select: (key: string) => void): void {
  const arriving = useArrivingSession();
  useEffect(() => {
    if (arriving === null || 'task' in arriving) return;
    const isFree = tab === 'sessions' && selected === null;
    const isProgram = 'process' in arriving;
    if (isFree && !isProgram && !isThere) return;
    const pressed = () => (!isProgram ? inWorktree(sessions, worktrees, arriving, notFound === arriving) : sessions.find(({ agent, endedAtMs }) => endedAtMs === null && isItsProgram(agent, arriving)));
    const found = isFree ? pressed() : undefined;
    if (!found && notFound !== arriving) return;
    arrivingSession.write(null);
    if (found) select(found.key);
  }, [arriving, notFound, isThere, sessions, worktrees, tab, selected, select]);
}
