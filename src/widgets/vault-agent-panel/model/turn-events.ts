import type { AgentEvent, AgentTurn } from '@/features/vault-agent';
import type { AgentTurnEvent, TurnErrorCode } from '@/shared/lib/llm-connection/agent-turn-protocol';

/**
 * The runner's events folded into the turn the transcript draws. Rust sends codes; the sentence is
 * chosen here, in the screen's language, from the panel's existing notices.
 */

export interface VaultAgentNotices {
  roundCap: string;
  noToolCall: (args: { round: number; cap: number }) => string;
  outputLimit: string;
  aborted: string;
  networkFailed: string;
  timedOut: string;
  rateLimited: string;
  rejected: string;
  providerError: string;
  modelUnknown: string;
  keyUnreadable: string;
  modelInvalid: string;
  auditBlocked: string;
  answerUnrecorded: string;
  cloudModel: string;
  cloudModelUnconfirmed: string;
  providerRefused: string;
  modelStopped: string;
  modelWithoutTools: string;
  failed: string;
}

const ERROR_NOTICE: Record<TurnErrorCode, keyof Omit<VaultAgentNotices, 'noToolCall'>> = {
  'network-failed': 'networkFailed',
  'timed-out': 'timedOut',
  'rate-limited': 'rateLimited',
  rejected: 'rejected',
  'provider-error': 'providerError',
  'model-unknown': 'modelUnknown',
  'key-unreadable': 'keyUnreadable',
  'model-invalid': 'modelInvalid',
  'audit-blocked': 'auditBlocked',
  'answer-unrecorded': 'answerUnrecorded',
  'cloud-model': 'cloudModel',
  'cloud-model-unconfirmed': 'cloudModelUnconfirmed',
  'provider-refused': 'providerRefused',
  'model-stopped': 'modelStopped',
  'model-without-tools': 'modelWithoutTools',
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
    case 'toolCall':
      return withEvent({
        kind: 'toolLine',
        call: { id: event.callId, name: event.name, args: event.args, target: '', sentChars: 0, outcome: 'ok', summary: '' },
        running: true,
      });
    case 'toolResult': {
      const landed: AgentEvent = {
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
      };
      const started = turn.events.some((line) => line.kind === 'toolLine' && line.running && line.call.id === event.callId);
      // The result takes the started row's place; a call refused before it ran arrives as a result alone.
      return started
        ? mapToolLine(turn, event.callId, () => landed)
        : withEvent(landed);
    }
    case 'notice':
      return withEvent(runnerNotice(event, notices));
    case 'done':
      return { ...turn, status: 'done' };
    case 'cancelled':
      return withEvent({ kind: 'notice', code: 'aborted', text: notices.aborted }, 'aborted');
    case 'error': {
      const sentence = notices[ERROR_NOTICE[event.code]];
      return withEvent({ kind: 'notice', code: event.code, text: event.detail ? `${sentence} (${event.detail})` : sentence }, 'failed');
    }
    case 'undoOpened':
    case 'settingAsked':
    case 'writeWaits':
    case 'writeHeld':
      return turn;
  }
}

/** A quiet line the runner ends with, in the screen's words. */
function runnerNotice(event: Extract<AgentTurnEvent, { kind: 'notice' }>, notices: VaultAgentNotices): AgentEvent {
  switch (event.code) {
    case 'round-cap':
      return { kind: 'notice', code: 'round-cap', text: notices.roundCap };
    case 'no-tool-call':
      return { kind: 'notice', code: 'no-tool-call', text: notices.noToolCall({ round: event.round, cap: event.cap }) };
    case 'output-limit':
      return { kind: 'notice', code: 'output-limit', text: notices.outputLimit };
  }
}

type ToolLineEvent = Extract<AgentEvent, { kind: 'toolLine' }>;

/** The turn with the open row of one call replaced; a row that already landed keeps its result. */
function mapToolLine(turn: AgentTurn, callId: string, change: (line: ToolLineEvent) => AgentEvent): AgentTurn {
  let changed = false;
  const events = turn.events.map((line) => {
    if (changed || line.kind !== 'toolLine' || line.call.id !== callId || !line.running) return line;
    changed = true;
    return change(line);
  });
  return changed ? { ...turn, events } : turn;
}

/** The last event of every turn. */
export function endsTurn(event: AgentTurnEvent): boolean {
  return event.kind === 'done' || event.kind === 'cancelled' || event.kind === 'error';
}

/**
 * Whether the screen is redrawn after this event: when a call starts, so its row reads "running",
 * when its result lands, and when the turn ends. A round's words and its totals appear with the row
 * that follows them, so a turn reads the same whether its steps arrive quickly or slowly.
 */
export function redrawsAfter(event: AgentTurnEvent): boolean {
  return event.kind === 'toolCall' || event.kind === 'toolResult' || endsTurn(event);
}
