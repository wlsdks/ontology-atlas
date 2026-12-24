import { agentDisplayName } from '@/shared/lib/agent-activity/agent-display-name';
import { hasWrites, type AgentWorkSession } from '@/shared/lib/agent-activity/agent-work-session';
import type { ChatWait } from '@/shared/lib/agent-chat/chat-waits';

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
  /** The open permission request; `since` is new for each ask, so it tells two asks of one turn apart. */
  ask: { since: number } | null;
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
  /** The folder the session last entered; a check run of another folder was ended by the switch. */
  folder: string | null;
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

/**
 * Leaving a folder ends its running check as `failed` (the card says so); the person made that
 * switch, so it is no failure to tell them of. A check that failed on its own did so before the switch.
 */
function checkState(run: ObservedCheckRun, enteredFolder: string | null): AgentTaskState {
  if (run.phase === 'asking') return 'waiting';
  if (run.phase === 'running') return 'running';
  if (run.phase === 'found' || run.phase === 'clean') return 'finished';
  if (enteredFolder !== null && run.folder !== enteredFolder) return 'quiet';
  return run.phase === 'failed' || run.phase === 'unreadable' ? 'failed' : 'quiet';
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
      const turn = String(entry.run.ask?.since ?? 0);
      out.push({ ...common, turn, state: turnState(run.phase), folderName: entry.run.folderName || null });
    } else if (entry.kind === 'mapping') {
      out.push({ ...common, turn: String(entry.run.requestsSent), state: mappingState(entry.run), folderName: entry.run.folderName || null });
    } else {
      const folderName = run.folder === openFolder.scope ? openFolder.name : null;
      out.push({ ...common, turn: '0', state: checkState(run, snapshot.folder), folderName });
    }
  }
  return out;
}

/**
 * The log's agent field is whatever the writing program called itself (an MCP client's own name),
 * so a notification sent under Atlas's name names only an agent Atlas knows; any other is "an agent".
 */
export function knownAgentName(raw: string | null): string | null {
  const name = agentDisplayName(raw);
  return name !== null && name !== raw?.trim() ? name : null;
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
    agent: knownAgentName(session.agent),
    folderName,
    source: 'log',
    startedAt: session.startAt,
    endedAt: session.done ? session.endAt : null,
  }));
}

/** Each open permission request of a mounted conversation, one task per request. */
export function observeChatWaits(waits: ReadonlyMap<string, ChatWait>): AgentTaskObservation[] {
  return [...waits].map(([key, wait]) => ({
    key: `chat:${key}`,
    turn: '0',
    state: 'waiting',
    agent: wait.agent,
    folderName: wait.folderName,
    source: 'chat',
    startedAt: wait.since,
    endedAt: null,
  }));
}
