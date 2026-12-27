import { withoutSelectedConcept } from '@/shared/lib/agent-request/selected-concept';
import { cutText } from '@/shared/lib/cut-text';

import { canonicalToolTitle } from './tool-label';
import { readToolTargets } from './tool-targets';
import type { TalkEvent, TalkSessionStatus } from '../conversation/talk-events';
import type { PendingPermission } from '../permissions/ask-permission';

type TalkTurnActivityState = 'planning' | 'editing' | 'verifying' | 'blocked';

export interface TalkTurnActivity {
  state: TalkTurnActivityState;
  summary: string | null;
  ontologySlug: string | null;
  toolName: string | null;
}

/** The current, actually reported tool call; this helper does not infer a target from tool prose. */
export interface TalkTurnToolActivity {
  id: string;
  /** The tool's own name, `mcp__<server>__<tool>` for an MCP tool. */
  title: string | null;
  toolKind: string | null;
  status: string;
  rawInput: unknown;
  pendingPermission: boolean;
}

const VERIFY_TOOL = /(?:verify|validate|health|check|test|diagnos)/i;
const EDIT_TOOL = /(?:add|create|patch|write|edit|rename|replace|merge|delete|remove|move)/i;
const DONE_TOOL_STATES = new Set(['completed', 'failed', 'cancelled']);

function boundedSummary(value: string | null | undefined): string | null {
  const compact = value?.replace(/\s+/g, ' ').trim();
  if (!compact) return null;
  return compact.length <= 160 ? compact : `${cutText(compact, 159).trimEnd()}…`;
}

function latestUserText(events: readonly TalkEvent[]): string | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.kind === 'user') return boundedSummary(withoutSelectedConcept(event.text));
  }
  return null;
}

function latestPendingTool(events: readonly TalkEvent[]): Extract<TalkEvent, { kind: 'tool' }> | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    // The transcript may retain a previous turn's unfinished row. Once we reach the newest
    // person turn, anything older is history and cannot be shown as the current tool.
    if (event?.kind === 'user') return null;
    if (event?.kind === 'tool' && !DONE_TOOL_STATES.has(event.status)) return event;
  }
  return null;
}

export function deriveTalkTurnToolActivity(
  status: TalkSessionStatus,
  events: readonly TalkEvent[],
  pending: PendingPermission | null,
): TalkTurnToolActivity | null {
  if (status !== 'thinking') return null;
  if (pending) {
    return {
      id: pending.request.toolCallId ?? `permission:${pending.request.toolName ?? 'unknown'}`,
      title: pending.request.toolName,
      toolKind: pending.request.toolKind,
      status: 'waiting-permission',
      rawInput: pending.request.rawInput,
      pendingPermission: true,
    };
  }
  const tool = latestPendingTool(events);
  if (!tool) return null;
  return {
    id: tool.id,
    title: canonicalToolTitle(tool.title, tool.rawInput),
    toolKind: tool.toolKind || null,
    status: tool.status,
    rawInput: tool.rawInput,
    pendingPermission: false,
  };
}

function targetOf(rawInput: unknown, knownSlugs: ReadonlySet<string>): string | null {
  return readToolTargets(rawInput, knownSlugs)[0] ?? null;
}

export function deriveTalkTurnActivity(
  status: TalkSessionStatus,
  events: readonly TalkEvent[],
  pending: PendingPermission | null,
  knownSlugs: ReadonlySet<string>,
): TalkTurnActivity | null {
  if (status !== 'thinking') return null;
  const summary = latestUserText(events);

  if (pending) {
    return {
      state: 'blocked',
      summary,
      ontologySlug: targetOf(pending.request.rawInput, knownSlugs),
      toolName: pending.request.toolName,
    };
  }

  const tool = latestPendingTool(events);
  if (!tool) {
    return { state: 'planning', summary, ontologySlug: null, toolName: null };
  }
  const signature = `${tool.title} ${tool.toolKind}`;
  const state: TalkTurnActivityState = VERIFY_TOOL.test(signature)
    ? 'verifying'
    : EDIT_TOOL.test(signature)
      ? 'editing'
      : 'planning';
  return {
    state,
    summary,
    ontologySlug: targetOf(tool.rawInput, knownSlugs),
    toolName: tool.title.trim() || null,
  };
}
