import type { Heartbeat, WorkDecision } from '@/shared/contract/vault';
import { agentDisplayName } from '@/shared/lib/agent-activity/agent-display-name';
import {
  AGENT_TURN_LIMIT,
  type AgentNotificationKind,
  type FolderNotice,
} from '@/shared/lib/agent-activity/agent-notifications';
import { AGENT_TASK_IDLE_MS, hasWrites, type AgentWorkSession } from '@/shared/lib/agent-activity/agent-work-session';
import { conceptsByTouches, turnChangeGroups, type ChangeGroup } from '@/shared/lib/agent-activity/turn-changes';
import { compareText } from '@/shared/lib/locale-text/text-order';

/** The person's answers to one turn's writes, and the writes nobody was asked about. */
export interface TurnAnswers {
  allowed: number;
  rejected: number;
  withoutReview: number;
}

export interface AgentTurn {
  kind: 'turn';
  id: string;
  at: number;
  startAt: number;
  isUnseen: boolean;
  isRunning: boolean;
  /** Product names, the one that wrote the most lines first; empty when none named itself. */
  agents: string[];
  groups: ChangeGroup[];
  /** The concepts it changed, the most changed first. */
  concepts: { slug: string; count: number }[];
  notices: FolderNotice[];
  /** Null for a turn that did not come from a conversation in this app. */
  answers: TurnAnswers | null;
}

/** A write asked for in this app that no line of the log stands for: refused, stopped or failed. */
export interface AgentDecision {
  kind: 'decision';
  id: string;
  at: number;
  isUnseen: boolean;
  agents: string[];
  decided: WorkDecision;
}

/** An agent outside this app that waits for an answer only its own window takes. */
export interface OutsideWait {
  at: number;
  agent: string | null;
  summary: string | null;
  slug: string | null;
}

export interface AgentChanges {
  waiting: OutsideWait | null;
  rows: (AgentTurn | AgentDecision)[];
  unseen: number;
}

export interface AgentChangesInput {
  sessions: readonly AgentWorkSession[];
  notices: readonly FolderNotice[];
  decisions: readonly WorkDecision[];
  /** The folder's heartbeat while it says something of now. */
  heartbeat: Heartbeat | null;
  mutedKinds: ReadonlySet<AgentNotificationKind>;
  readAt: number;
}

/** Atlas writes the heartbeat of its own conversations, whose questions stand in Needs you. */
export function outsideWaitOf(heartbeat: Heartbeat | null): OutsideWait | null {
  if (!heartbeat || heartbeat.state !== 'blocked' || heartbeat.byAtlas) return null;
  return {
    at: Date.parse(heartbeat.updatedAt),
    agent: agentDisplayName(heartbeat.agent),
    summary: heartbeat.summary,
    slug: heartbeat.concept,
  };
}

/** The leading token of an agent id: a decision carries the runtime (`claude-acp`), a log line the MCP client (`claude-code`). */
function agentFamily(raw: string | null | undefined): string | null {
  return raw?.trim().toLowerCase().split(/[-_ ]/)[0] || null;
}

/**
 * The turn a decision belongs to. It precedes its write, so the idle window is the tolerance, and it
 * counts for one turn at most. Two named agents must match; where either is silent, time decides.
 */
function sessionOfDecision(decision: WorkDecision, at: number, sessions: readonly AgentWorkSession[]): AgentWorkSession | null {
  const decidedBy = agentFamily(decision.agent);
  let best: AgentWorkSession | null = null;
  let bestDistance = AGENT_TASK_IDLE_MS;
  for (const session of sessions) {
    const wroteBy = agentFamily(session.agent);
    if (decidedBy && wroteBy && decidedBy !== wroteBy) continue;
    const distance = Math.max(0, session.startAt - at, at - session.endAt);
    if (distance > bestDistance) continue;
    best = session;
    bestDistance = distance;
  }
  return best;
}

function answersOf(decisions: readonly WorkDecision[] | undefined): TurnAnswers | null {
  if (!decisions) return null;
  const answers: TurnAnswers = { allowed: 0, rejected: 0, withoutReview: 0 };
  for (const { appliedWithoutReview, decision } of decisions) answers[appliedWithoutReview ? 'withoutReview' : decision] += 1;
  return answers;
}

/** A name people know comes before the raw name of a program, then the one that wrote more. */
function agentsOf(session: AgentWorkSession): string[] {
  const names = new Map<string, { isKnown: boolean; lines: number }>();
  for (const { agent } of session.entries) {
    const name = agentDisplayName(agent);
    if (name) names.set(name, { isKnown: name !== agent, lines: (names.get(name)?.lines ?? 0) + 1 });
  }
  return [...names].sort(([, a], [, b]) => Number(b.isKnown) - Number(a.isKnown) || b.lines - a.lines).map(([name]) => name);
}

/** What agents did to the map, newest first. A turn that wrote nothing changed nothing and is no row. */
export function deriveAgentChanges({ sessions, notices, decisions, heartbeat, mutedKinds, readAt }: AgentChangesInput): AgentChanges {
  const decisionsByTurn = new Map<string, WorkDecision[]>();
  const rows: AgentChanges['rows'] = [];
  for (const decided of decisions) {
    const at = Date.parse(decided.updatedAt);
    if (!Number.isFinite(at)) continue;
    const session = sessionOfDecision(decided, at, sessions);
    if (session) {
      decisionsByTurn.set(session.id, [...(decisionsByTurn.get(session.id) ?? []), decided]);
      continue;
    }
    const agent = agentDisplayName(decided.agent);
    // The person's own press is no news to them.
    const isNews = decided.appliedWithoutReview || (decided.decision === 'allowed' && decided.result !== 'completed');
    rows.push({ kind: 'decision', id: decided.id, at, isUnseen: isNews && at > readAt, agents: agent ? [agent] : [], decided });
  }
  const shownNotices = notices.filter(({ kind }) => !mutedKinds.has(kind));
  for (const session of sessions) {
    const isRunning = !session.done;
    const itsNotices = shownNotices.filter(({ taskId }) => taskId === session.id);
    const isShown = hasWrites(session.counts) && !mutedKinds.has(isRunning ? 'task-start' : 'task-end');
    if (!isShown && itsNotices.length === 0) continue;
    const groups = turnChangeGroups(session.entries);
    rows.push({
      kind: 'turn',
      id: session.id,
      at: session.endAt,
      startAt: session.startAt,
      isUnseen: !isRunning && session.endAt > readAt,
      isRunning,
      agents: agentsOf(session),
      groups,
      concepts: conceptsByTouches(groups),
      notices: itsNotices,
      answers: answersOf(decisionsByTurn.get(session.id)),
    });
  }
  const newest = rows.sort((a, b) => b.at - a.at || compareText(a.id, b.id)).slice(0, AGENT_TURN_LIMIT);
  return { waiting: outsideWaitOf(heartbeat), rows: newest, unseen: newest.filter(({ isUnseen }) => isUnseen).length };
}
