import { useEffect, useState, useSyncExternalStore } from 'react';

import type { AgentStanding } from '@/shared/contract/task-asks';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { agentTerminalOf, type Monitor, pageAsks, waitsForPerson, type WorkRow } from '@/widgets/work-monitor';

import { asksSinceDone, rowStandingApart, withLimit, withThoseAtWork, type RowStanding } from '../../../model/talk/row-standing';
import { answeredAgentsOf } from '../../../model/work/answered-agents';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import type { DeskState } from '../../../model/work/work-desk';
import { workDesk } from '../desk';
import { sawStandings } from '../left/NextStep';
import { cameInRow } from '../row-line';
import type { TaskSpell } from '../TaskState';
import { isFolderAway } from '../use-place-words';
import { useTaskEnds } from '../use-task-ends';
import { restOfRow } from './rests/rest-of-row';
import { useTasksThatRun } from './rests/use-tasks-that-run';

export type Standings = Readonly<Record<string, AgentStanding>>;

/** How each agent stands by its own stream; the desk and the next steps hear of it as it changes. */
export function useStandings(rows: readonly WorkRow[]): Standings {
  const standings = useSyncExternalStore(pageAsks.subscribe, () => pageAsks.read().standings);
  useEffect(() => answeredAgentsOf(rows, standings).forEach(workDesk.sawAnswer));
  useEffect(() => sawStandings(standings), [standings]);
  return standings;
}

export interface RowStandingsParts {
  monitor: Monitor;
  state: DeskState;
  rows: readonly WorkRow[];
  standings: Standings;
  spellOf: (row: WorkRow) => TaskSpell;
  changesOf: (task: StartedTask) => TaskChangesRead | null;
  /** The open task, and what its conversation says of it. */
  open: { task: string | null; says: RowStanding | null };
}

/** What each row says of its agent: how it stands, whether it waits for the person, and what came of it. */
export function useRowStandings({ monitor, state, rows, standings, spellOf, changesOf, open }: RowStandingsParts) {
  const { sessionsReadAtMs, nowMs } = monitor;
  const asks = useSyncExternalStore(pageAsks.subscribe, () => pageAsks.read().asks);
  // Only an open conversation tells that it was the limit, which its row goes on saying once another task is open.
  const [limitsMet] = useState(() => new Map<string, number>());
  const { task: openTask, says: openSays } = open;
  useEffect(() => {
    if (openTask !== null && openSays?.is === 'failed' && openSays.metLimit && openSays.atMs !== null) limitsMet.set(openTask, openSays.atMs);
  }, [limitsMet, openTask, openSays]);
  const apartOf = (task: StartedTask): RowStanding | null => {
    const says = rowStandingApart(standings[agentTerminalOf(task)?.id ?? ''], asks);
    return withLimit(says, says?.is === 'failed' && says.atMs !== null && limitsMet.get(task.id) === says.atMs);
  };
  const standsOf = (row: WorkRow): RowStanding | null => {
    if (row.kind !== 'task' || isFolderAway(row.task)) return null;
    // Of the open task its conversation tells it first.
    const says = (row.key === openTask ? openSays : null) ?? apartOf(row.task);
    return withThoseAtWork(says, row.session?.agent.allSubagents ?? [], sessionsReadAtMs);
  };
  const isAsked = (row: WorkRow) => asks.some((ask) => ask.task === row.key);
  /** Whether its row says that Claude Code waits, though nothing it was told of does. */
  const asksInTerminal = (row: WorkRow): boolean => {
    const heard = standsOf(row);
    return waitsForPerson(row.session) && (heard === null || asksSinceDone(heard, true, sessionsReadAtMs, nowMs));
  };
  /** By any account: its stream, Monitor or a question it asked. */
  const waits = (row: WorkRow) => standsOf(row)?.is === 'waits' || waitsForPerson(row.session) || isAsked(row);
  const { ends, settle, isTold: areEndsTold } = useTaskEnds(state.tasks ?? [], standings);
  const cameOf = (row: WorkRow) => {
    if (row.kind !== 'task') return null;
    const heard = standsOf(row);
    const stands = asksSinceDone(heard, waitsForPerson(row.session), sessionsReadAtMs, nowMs) ? null : heard;
    const isWaiting = stands ? stands.is === 'waits' : waitsForPerson(row.session) || isAsked(row);
    return cameInRow(row.task, ends.get(row.key), { session: row.session, spell: spellOf(row), stands, waits: isWaiting, isStopping: state.stopping.has(row.key) }, changesOf(row.task));
  };
  const thatRun = useTasksThatRun(rows, monitor);
  const restOf = (row: WorkRow) => {
    if (row.kind !== 'task') return null;
    const isBusy = thatRun.has(row.key) || state.stopping.has(row.key) || state.removing.has(row.key) || waits(row);
    return restOfRow({ task: row.task, session: row.session, spell: spellOf(row), stands: standsOf(row), came: cameOf(row), end: ends.get(row.key), seenGoneAtMs: state.endedAtMs[row.key] ?? null, isBusy });
  };
  return {
    asks,
    standsOf,
    waits,
    asksInTerminal,
    cameOf,
    /** How its task rests, for the line that holds those; `null` for one that does not. */
    restOf,
    /** What came of the tasks was told since Atlas opened. */
    areEndsTold,
    ends,
    settle,
  };
}

export type RowStandings = ReturnType<typeof useRowStandings>;

/** An agent whose conversation or question was heard has begun, whatever Monitor reads of it. */
export function useHeardBeginnings(terminal: string | null) {
  useEffect(() => {
    if (terminal) workDesk.sawBegin([terminal]);
  }, [terminal]);
  useEffect(() => {
    const look = () => workDesk.sawBegin(pageAsks.read().asks.map((ask) => ask.terminal));
    look();
    return pageAsks.subscribe(look);
  }, []);
}
