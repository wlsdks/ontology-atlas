import { agentDisplayName } from '@/shared/lib/agent-activity/agent-display-name';
import { hasWrites, type AgentWorkSession } from '@/shared/lib/agent-activity/agent-work-session';

import type { AgentTaskObservation, AgentTaskState } from './attention-moments';

/**
 * The parts of the app session's run store this slice reads, written out here because a feature
 * may not import a sibling feature; the store's snapshot satisfies it structurally, and
 * `attention-sources.test.ts` drives the real run model through it.
 */
interface ObservedCheckRun {
  id: number;
  folder: string;
  agent: string;
  phase: string;
  startedAt: number;
  endedAt: number | null;
}

interface ObservedTurnRun extends ObservedCheckRun {
  folderName: string;
}

interface ObservedMappingRun extends ObservedCheckRun {
  folderName: string;
  stopReason: string | null;
  requestsSent: number;
}

export type ObservedSeatRun =
  | { kind: 'check'; run: ObservedCheckRun }
  | { kind: 'turn'; run: ObservedTurnRun }
  | { kind: 'mapping'; run: ObservedMappingRun }
  | { kind: 'scheduled'; run: unknown }
  | { kind: 'meaning'; run: unknown };

export interface ObservedRuns {
  runs: ReadonlyMap<string, ObservedSeatRun>;
}

export interface ObservedRunsStore {
  subscribe: (listener: () => void) => () => void;
  read: () => ObservedRuns;
  readServer: () => ObservedRuns;
}

function turnState(phase: string): AgentTaskState {
  if (phase === 'asking') return 'waiting';
  if (phase === 'running' || phase === 'stopping') return 'running';
  if (phase === 'written' || phase === 'answered') return 'finished';
  return phase === 'ended' ? 'failed' : 'quiet';
}

function checkState(phase: string): AgentTaskState {
  if (phase === 'asking') return 'waiting';
  if (phase === 'running') return 'running';
  if (phase === 'found' || phase === 'clean') return 'finished';
  return phase === 'failed' || phase === 'unreadable' ? 'failed' : 'quiet';
}

/** A Stop the person pressed, or a switch they made, is theirs to know already: it stays quiet. */
const MAPPING_FAILURES: ReadonlySet<string> = new Set(['agentError', 'usageLimit', 'lineLost']);
const MAPPING_SELF_ENDS: ReadonlySet<string> = new Set(['noProgress', 'pastEstimate']);

function mappingState(run: ObservedMappingRun): AgentTaskState {
  if (run.phase === 'asking') return 'waiting';
  if (run.phase === 'running' || run.phase === 'stopping') return 'running';
  if (run.phase === 'finished') return 'finished';
  if (run.phase !== 'stopped' || run.stopReason === null) return 'quiet';
  if (MAPPING_FAILURES.has(run.stopReason)) return 'failed';
  return MAPPING_SELF_ENDS.has(run.stopReason) ? 'finished' : 'quiet';
}

/**
 * Scheduled automations run unattended by design and the meaning index is not an agent, so
 * neither raises a moment; a check run names no folder, so it borrows the open one's name.
 */
export function observeHostedRuns(
  snapshot: ObservedRuns,
  openFolder: { scope: string; name: string | null },
): AgentTaskObservation[] {
  const out: AgentTaskObservation[] = [];
  for (const [key, entry] of snapshot.runs) {
    if (entry.kind === 'scheduled' || entry.kind === 'meaning') continue;
    const { run } = entry;
    const common = {
      key: `run:${key}:${run.id}`,
      agent: run.agent.trim() || null,
      source: 'hosted' as const,
      startedAt: run.startedAt,
      endedAt: run.endedAt,
    };
    if (entry.kind === 'turn') {
      out.push({ ...common, turn: '0', state: turnState(run.phase), folderName: entry.run.folderName || null });
    } else if (entry.kind === 'mapping') {
      out.push({ ...common, turn: String(entry.run.requestsSent), state: mappingState(entry.run), folderName: entry.run.folderName || null });
    } else {
      out.push({ ...common, turn: '0', state: checkState(run.phase), folderName: run.folder === openFolder.scope ? openFolder.name : null });
    }
  }
  return out;
}

/** The bell's sessions: an agent working in the open folder from outside Atlas, ended after a quiet spell. */
export function observeLogSessions(
  sessions: readonly AgentWorkSession[],
  folderName: string | null,
): AgentTaskObservation[] {
  return sessions.map((session) => ({
    key: `log:${session.id}`,
    turn: session.id,
    state: !session.done ? 'running' : hasWrites(session.counts) ? 'finished' : 'quiet',
    agent: agentDisplayName(session.agent),
    folderName,
    source: 'log',
    startedAt: session.startAt,
    endedAt: session.done ? session.endAt : null,
  }));
}
