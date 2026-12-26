import type { Card, ConversationShown } from '@/shared/contract/conversations';
import { holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';

import type { AcpEvent } from '../conversation/acp-events';
import type { PendingPermission } from '../permissions/ask-permission';
import type { AcpPermissionRequest } from '../permissions/permission-request';
import { hasVaultMcpServer, VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import type { StartWishes } from './start-input';
import { answerRequest } from './conversation-calls';
import { shownRequest } from './shown-card';
import { STILL_OPEN } from './shown-rows';
import type { HeldTurn } from './held-turn';
import type { WriteReceipts } from './write-receipts';

/** What an answer is given in, as it stands when it is asked. */
interface AskedIn {
  conversation: string;
  present: ConversationShown;
  turn: HeldTurn | null;
  /** Of the page's hold on the conversation: an answer from before another one goes nowhere. */
  generation: number;
  wishes: Pick<StartWishes, 'mcpServers' | 'runtimeId'> & { approvalSettleMs: number };
}

/**
 * The questions a person answers on this screen, one at a time. The app keeps which are open; here is
 * which of them this screen already answered, so a card goes at the press and comes back only when the
 * app refused the answer and still has it open.
 */
export function createCardAnswers(now: () => AskedIn | null, receipts: WriteReceipts, changed: () => void) {
  const answered = new Set<number>();
  /** How often an answer of a card did not reach the app. */
  const lost = new Map<number, number>();
  let shown: { card: Card; pending: PendingPermission } | null = null;
  let approvedWrite: AcpPermissionRequest | null = null;
  let settling: CancelDelay | null = null;

  const answer = (card: Card, asked: Pick<PendingPermission, 'request' | 'origin'>, option: string | null, allowsLaterRemovals: boolean) => {
    const at = now();
    if (at === null || answered.has(card.id)) return;
    answered.add(card.id);
    const { conversation, generation, wishes: { approvalSettleMs, runtimeId } } = at;
    const isStale = () => now()?.generation !== generation;
    const isWrite = asked.request.reviewKind === 'ontology-write';
    const isAllowed = option !== null && card.allowing.includes(option);
    const send = async () => {
      settling = null;
      if (isStale()) return;
      const sent = await answerRequest({ conversation, card: card.id, option, allowsLaterRemovals });
      const isTaken = sent.kind === 'done' || (sent.code === null && isAllowed);
      if (isWrite && isTaken) receipts.decided(asked, isAllowed ? 'allowed' : 'rejected', runtimeId, isStale());
      if (sent.kind !== 'done' && !isStale()) {
        answered.delete(card.id);
        lost.set(card.id, (lost.get(card.id) ?? 0) + 1);
        shown = null;
        approvedWrite = null;
        changed();
      }
    };
    approvedWrite = isWrite && isAllowed ? asked.request : null;
    changed();
    if (approvedWrite !== null && approvalSettleMs > 0) settling = holdFor(() => void send(), approvalSettleMs);
    else void send();
  };

  const askedOf = (card: Card, { turn, generation, wishes }: AskedIn): Pick<PendingPermission, 'request' | 'origin'> => {
    const request = shownRequest(card, hasVaultMcpServer(wishes.mcpServers) ? VAULT_MCP_SERVER_NAME : null);
    const { sessionId, vaultRoot, userEventId, text } = turn?.start ?? {};
    const origin: PendingPermission['origin'] = {
      sessionGeneration: generation,
      turn: sessionId === undefined ? null : { sessionId, vaultRoot: vaultRoot ?? null, userEventId: userEventId ?? '', text: text ?? '' },
      task: text === undefined ? null : { outcome: text, nonGoals: null, structure: 'unstructured' },
      taskBaseline: turn?.taskBaseline ?? null,
    };
    return { request, origin };
  };

  const pendingOf = (card: Card, at: AskedIn): PendingPermission => {
    const { request, origin } = askedOf(card, at);
    const given = (option: string | null, allowsLaterRemovals = false) => answer(card, { request, origin }, option, allowsLaterRemovals);
    const once = request.options.find(({ kind, optionId }) => kind === 'allow_once' && card.allowing.includes(optionId))?.optionId ?? null;
    return {
      request, origin,
      lostAnswers: lost.get(card.id) ?? 0,
      ...(card.because.kind === 'removals' && once !== null ? { removals: { slugs: card.because.concepts, allowRest: () => given(once, true) } } : {}),
      resolve: (option) => given(option),
    };
  };

  /** An answer that has not left yet stays unsent. */
  const hold = () => {
    settling?.();
    settling = null;
  };

  return {
    hold,
    /** The first question still open to this person. */
    pending(): PendingPermission | null {
      const at = now();
      const card = at?.present.view.cards.find(({ id }) => !answered.has(id));
      if (!at || !card || at.turn?.isStopping) return null;
      if (shown?.card !== card) shown = { card, pending: pendingOf(card, at) };
      return shown.pending;
    },
    /** The app let it go with no card. */
    appliedUnasked(question: Card) {
      const at = now();
      if (at === null) return;
      const asked = askedOf(question, at);
      if (asked.request.reviewKind !== 'ontology-write') return;
      receipts.applied(asked, at.wishes.runtimeId);
      approvedWrite = asked.request;
    },
    /** The write to the map that was let go last, until its turn or its own call is over. */
    approvedWrite(events: readonly AcpEvent[]): AcpPermissionRequest | null {
      const call = approvedWrite?.toolCallId;
      const isOver = !now()?.turn
        || (call && events.some((event) => event.kind === 'tool' && event.id === call && !STILL_OPEN.has(event.status)));
      if (isOver) approvedWrite = null;
      return approvedWrite;
    },
    /** The conversation is another one from here on. */
    forget() {
      hold();
      answered.clear();
      lost.clear();
      shown = null;
      approvedWrite = null;
    },
  };
}
