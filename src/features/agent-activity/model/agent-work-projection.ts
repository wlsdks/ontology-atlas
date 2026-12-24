import { freshHeartbeat, type AgentActivityStatus } from '@/entities/vault-session';
import type { AgentState } from '@/shared/contract/vault';
import type { AgentWorkSession } from '@/shared/lib/agent-activity/agent-work-session';
import { agentDisplayName } from '@/shared/lib/agent-activity/agent-display-name';

type AgentWorkMode = 'idle' | 'live' | 'recent-write' | 'completed';

export interface AgentWorkProjection {
  mode: AgentWorkMode;
  agentName: string | null;
  rawAgentName: string | null;
  phase: AgentState | null;
  summary: string | null;
  targetSlug: string | null;
  files: string[];
  nextStep: string | null;
  lastTool: string | null;
  updatedAt: number | null;
  startedAt?: number | null;
}

export interface AgentLiveWorkInput {
  rawAgentName: string | null;
  phase: Exclude<AgentState, 'complete'>;
  summary: string | null;
  targetSlug: string | null;
  lastTool: string | null;
  updatedAt: number;
  startedAt?: number | null;
}

const IDLE: AgentWorkProjection = {
  mode: 'idle',
  agentName: null,
  rawAgentName: null,
  phase: null,
  summary: null,
  targetSlug: null,
  files: [],
  nextStep: null,
  lastTool: null,
  updatedAt: null,
};

/**
 * Honest precedence: a fresh declared heartbeat may say live; successful write
 * rows without one may only say a write was recent. Silence is never upgraded
 * into a live claim.
 */
export function deriveAgentWorkProjection(
  status: AgentActivityStatus | null | undefined,
  sessions: readonly AgentWorkSession[],
  _nowMs: number,
  liveWork: AgentLiveWorkInput | null = null,
): AgentWorkProjection {
  if (liveWork) {
    return {
      mode: 'live',
      agentName: agentDisplayName(liveWork.rawAgentName),
      rawAgentName: liveWork.rawAgentName,
      phase: liveWork.phase,
      summary: liveWork.summary,
      targetSlug: liveWork.targetSlug,
      files: [],
      nextStep: null,
      lastTool: liveWork.lastTool,
      updatedAt: liveWork.updatedAt,
      startedAt: liveWork.startedAt,
    };
  }
  const beat = freshHeartbeat(status);
  const last = sessions.at(-1) ?? null;

  if (beat && beat.state !== 'complete') {
    return {
      mode: 'live',
      agentName: agentDisplayName(beat.agent),
      rawAgentName: beat.agent,
      phase: beat.state,
      summary: beat.summary,
      targetSlug: beat.concept,
      files: beat.files,
      nextStep: beat.nextStep,
      lastTool: beat.lastTool,
      updatedAt: Date.parse(beat.updatedAt),
    };
  }

  if (last) {
    return {
      mode: last.done ? 'completed' : 'recent-write',
      agentName: agentDisplayName(last.agent),
      rawAgentName: last.agent,
      phase: null,
      summary: beat?.summary ?? null,
      targetSlug: beat?.concept ?? last.lastTarget,
      files: beat?.files ?? [],
      nextStep: null,
      lastTool: last.lastTool,
      updatedAt: last.endAt,
    };
  }

  if (beat) {
    return {
      mode: 'completed',
      agentName: agentDisplayName(beat.agent),
      rawAgentName: beat.agent,
      phase: null,
      summary: beat.summary,
      targetSlug: beat.concept,
      files: beat.files,
      nextStep: null,
      lastTool: beat.lastTool,
      updatedAt: Date.parse(beat.updatedAt),
    };
  }

  return IDLE;
}
