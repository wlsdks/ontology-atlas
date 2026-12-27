import { atlasToolMode } from '../permissions/atlas-tool-policy';
import type { TalkPermissionRequest } from '../permissions/permission-request';
import { askedTarget, type AskedTarget } from '../permissions/asked-target';
import { nextEventId, type TalkEvent } from '../conversation/talk-events';
import { VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import { isHandTool } from '../tool-calls/tool-label';
import { READING_TOOL_KINDS } from './turn-undo';

/** A call whose Allow went to the agent and whose end the agent has not told. */
interface AllowedCall extends AskedTarget {
  may: 'written' | 'run';
  /** A stop came after the Allow: from here the agent's word for the call's end is no proof of what it did. */
  isCutOff: boolean;
}

/** By the agent's id of the call. */
export type AllowedCalls = Map<string, AllowedCall>;

const WRITING_TOOL_KINDS = new Set(['edit', 'delete', 'move']);

/** Remembers a call the agent may now carry out, unless it only reads. */
export function noteAllowedCall(calls: AllowedCalls, request: TalkPermissionRequest, vaultRoot: string | null): void {
  if (request.toolCallId === null || READING_TOOL_KINDS.has(request.toolKind ?? '')) return;
  // What the hand sent before a stop stands in its own record, which knows and does not guess.
  if (isHandTool(request.toolName)) return;
  if (atlasToolMode(request.toolName, VAULT_MCP_SERVER_NAME) === 'read') return;
  const isWrite = request.reviewKind === 'ontology-write' || WRITING_TOOL_KINDS.has(request.toolKind ?? '');
  calls.set(request.toolCallId, { ...askedTarget(request, vaultRoot), may: isWrite ? 'written' : 'run', isCutOff: false });
}

/** A stop: says of each call allowed before it, and not ended, that it may have happened all the same. */
export function cutOffAllowedCalls(calls: AllowedCalls, push: (event: TalkEvent) => void): void {
  for (const call of calls.values()) {
    if (call.isCutOff) continue;
    call.isCutOff = true;
    const { isCutOff: _said, ...what } = call;
    push({ kind: 'notice', id: nextEventId(), text: 'stopped-after-allow', ...what });
  }
}

/** A turn that ran to its end leaves nothing for a later stop to cut off. */
export function forgetEndedCalls(calls: AllowedCalls): void {
  for (const [id, call] of calls) if (!call.isCutOff) calls.delete(id);
}
