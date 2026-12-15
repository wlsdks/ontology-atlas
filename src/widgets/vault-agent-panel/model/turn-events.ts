import type { AgentEvent, AgentTurn } from '@/features/vault-agent';
import type { AgentTurnEvent, TurnErrorCode } from '@/shared/lib/llm-connection/agent-turn-protocol';

/**
 * The runner's events folded into the turn the transcript draws. Rust sends codes; the sentence is
 * chosen here, in the screen's language, from the panel's existing notices.
 */

export interface VaultAgentNotices {
  roundCap: string;
  noToolCall: (args: { round: number; cap: number }) => string;
  aborted: string;
  networkFailed: string;
  timedOut: string;
  rateLimited: string;
  rejected: string;
  auditBlocked: string;
  cloudModel: string;
  cloudModelUnconfirmed: string;
  providerRefused: string;
  failed: string;
}

const ERROR_NOTICE: Record<TurnErrorCode, keyof Omit<VaultAgentNotices, 'noToolCall'>> = {
  'network-failed': 'networkFailed',
  'timed-out': 'timedOut',
  'rate-limited': 'rateLimited',
  rejected: 'rejected',
  'audit-blocked': 'auditBlocked',
  'cloud-model': 'cloudModel',
  'cloud-model-unconfirmed': 'cloudModelUnconfirmed',
  'provider-refused': 'providerRefused',
  failed: 'failed',
};

/** The turn after one event; an event that draws nothing returns the same turn. */
export function foldTurnEvent(turn: AgentTurn, event: AgentTurnEvent, notices: VaultAgentNotices): AgentTurn {
  const withEvent = (added: AgentEvent, status: AgentTurn['status'] = turn.status): AgentTurn => ({
    ...turn,
    events: [...turn.events, added],
    status,
  });
  switch (event.kind) {
    case 'sent':
      return { ...turn, roundsUsed: event.roundsUsed, sentChars: event.sentChars, auditCount: event.auditCount };
    case 'text':
      return withEvent({
        kind: 'assistant',
        paragraphs: event.paragraphs,
        grounding: event.grounding,
        sources: event.sources,
        nextStep: event.nextStep,
      });
    case 'toolResult':
      return withEvent({
        kind: 'toolLine',
        call: {
          id: event.callId,
          name: event.name,
          args: event.args,
          target: event.target,
          sentChars: event.sentChars,
          outcome: event.outcome,
          summary: event.summary,
        },
      });
    case 'notice':
      return withEvent(event.code === 'round-cap'
        ? { kind: 'notice', code: 'round-cap', text: notices.roundCap }
        : { kind: 'notice', code: 'no-tool-call', text: notices.noToolCall({ round: event.round, cap: event.cap }) });
    case 'done':
      return { ...turn, status: 'done' };
    case 'cancelled':
      return withEvent({ kind: 'notice', code: 'aborted', text: notices.aborted }, 'aborted');
    case 'error': {
      const sentence = notices[ERROR_NOTICE[event.code]];
      return withEvent({ kind: 'notice', code: event.code, text: event.detail ? `${sentence} (${event.detail})` : sentence }, 'failed');
    }
    case 'toolCall':
    case 'writeHeld':
      return turn;
  }
}

/** The last event of every turn. */
export function endsTurn(event: AgentTurnEvent): boolean {
  return event.kind === 'done' || event.kind === 'cancelled' || event.kind === 'error';
}

/**
 * Whether the screen is redrawn after this event. The panel redraws when a tool row lands and when
 * the turn ends, as it always has: a round's words and its totals appear with the row that follows
 * them, so a turn reads the same whether its steps arrive quickly or slowly.
 */
export function redrawsAfter(event: AgentTurnEvent): boolean {
  return event.kind === 'toolResult' || endsTurn(event);
}
