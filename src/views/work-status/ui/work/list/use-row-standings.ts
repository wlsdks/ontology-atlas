import { useEffect, useSyncExternalStore } from 'react';

import type { AgentStanding } from '@/shared/contract/task-asks';
import { agentTerminalOf, waitsForPerson, type Monitor, type WorkRow } from '@/widgets/work-monitor';

import { asksSinceDone, rowStandingApart, withThoseAtWork, type RowStanding } from '../../../model/talk/row-standing';
import { answeredAgentsOf } from '../../../model/work/answered-agents';
import type { DeskState } from '../../../model/work/work-desk';
import { pageAsks } from '../answer/page-asks';
import { workDesk } from '../desk';
import { sawStandings } from '../left/NextStep';
import { cameInRow } from '../row-line';
import type { TaskSpell } from '../TaskState';
import { isFolderAway } from '../use-place-words';
import { useTaskEnds } from '../use-task-ends';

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
  standings: Standings;
  spellOf: (row: WorkRow) => TaskSpell;
  /** The open task, and what its conversation says of it. */
  open: { task: string | null; says: RowStanding | null };
}

/** What each row says of its agent: how it stands, whether it waits for the person, and what came of it. */
export function useRowStandings({ monitor: { sessionsReadAtMs, nowMs }, state, standings, spellOf, open }: RowStandingsParts) {
  const asks = useSyncExternalStore(pageAsks.subscribe, () => pageAsks.read().asks);
  const standsOf = (row: WorkRow): RowStanding | null => {
    if (row.kind !== 'task' || isFolderAway(row.task)) return null;
    // Of the open task its conversation tells it first.
    const says = (row.key === open.task ? open.says : null) ?? rowStandingApart(standings[agentTerminalOf(row.task)?.id ?? ''], asks);
    return withThoseAtWork(says, row.session?.agent.allSubagents ?? [], sessionsReadAtMs);
  };
  const isAsked = (row: WorkRow) => asks.some((ask) => ask.task === row.key);
  /** Whether its row says that Claude Code waits, though nothing it was told of does. */
  const asksInTerminal = (row: WorkRow): boolean => {
    const heard = standsOf(row);
    return waitsForPerson(row.session) && (heard === null || asksSinceDone(heard, true, sessionsReadAtMs, nowMs));
  };
  const { ends, settle } = useTaskEnds(state.tasks ?? [], standings);
  const cameOf = (row: WorkRow) => {
    if (row.kind !== 'task') return null;
    const heard = standsOf(row);
    const stands = asksSinceDone(heard, waitsForPerson(row.session), sessionsReadAtMs, nowMs) ? null : heard;
    const waits = stands ? stands.is === 'waits' : waitsForPerson(row.session) || isAsked(row);
    return cameInRow(row.task, ends.get(row.key), { session: row.session, spell: spellOf(row), stands, waits, isStopping: state.stopping.has(row.key) });
  };
  return {
    asks,
    standsOf,
    /** By any account: its stream, Monitor or a question it asked. */
    waits: (row: WorkRow) => standsOf(row)?.is === 'waits' || waitsForPerson(row.session) || isAsked(row),
    asksInTerminal,
    cameOf,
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
