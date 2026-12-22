import { atlasReadStaysInOpenedFolders, atlasWriteAppliesWithoutCard, bindsOpenedFolder } from '@/features/acp-session';
import type { AgentToolApproval } from '@/features/vault-agent';
import { isTrackedByUndo, isUndoReady } from '@/shared/lib/agent-undo';
import type { AgentTurnEvent, GateAnswer } from '@/shared/lib/llm-connection/agent-turn-protocol';

import { writeTouchedPaths } from './write-touched-paths';

/**
 * The panel's answer to the runner's question before one tool call, by the ACP chat's own write
 * policy. A read goes when its paths stay in the opened folders. A write applies at once only when
 * Ask before every write is off, the turn's undo snapshot was taken, the policy passes it and the
 * undo store copies every file it touches; any other write waits on the card. A preview, which
 * writes nothing, may run before the card only when it names an opened folder. The runner settles
 * which folder a binding means before it asks, so one that names none passes nothing here.
 */

export type GatedToolCall = Extract<AgentTurnEvent, { kind: 'toolCall' }>;

export interface GateContext {
  vaultPath: string;
  conversationId: string;
  askEveryWrite: boolean;
}

export interface GateDecision {
  answer: GateAnswer;
  /** Why a write waits, when that is the person's setting or a missing snapshot. */
  heldBecause: Exclude<AgentToolApproval['reason'], 'policy'> | null;
}

function bindsUnnamedFolder(name: string, args: Record<string, unknown>): boolean {
  return name === 'connect_project_source' && typeof args.rootPath !== 'string';
}

async function appliesNow(name: string, args: Record<string, unknown>, context: GateContext): Promise<GateDecision['heldBecause'] | boolean> {
  if (context.askEveryWrite) return 'ask-every-write';
  if (!isUndoReady(context.conversationId)) return 'undo-not-ready';
  if (bindsUnnamedFolder(name, args) || !atlasWriteAppliesWithoutCard(name, args, context.vaultPath)) return false;
  // Only files the store copies apply unasked; it decides by its own walk rules.
  const paths = writeTouchedPaths(name, args);
  return paths !== null && await isTrackedByUndo(context.vaultPath, paths);
}

export async function decideGate(call: GatedToolCall, context: GateContext): Promise<GateDecision> {
  const args = (call.args ?? {}) as Record<string, unknown>;
  if (call.gate === 'read') {
    return { answer: { kind: 'read', send: atlasReadStaysInOpenedFolders(args, context.vaultPath) }, heldBecause: null };
  }
  const mayPreview = call.previews && !bindsUnnamedFolder(call.name, args) && bindsOpenedFolder({ ...args, confirm: false }, context.vaultPath);
  // A preview the model asked for never applies; it runs or waits by `mayPreview` alone.
  if (args.confirm === false) return { answer: { kind: 'write', apply: false, mayPreview }, heldBecause: null };
  const verdict = await appliesNow(call.name, args, context);
  return {
    answer: { kind: 'write', apply: verdict === true, mayPreview },
    heldBecause: typeof verdict === 'string' ? verdict : null,
  };
}
