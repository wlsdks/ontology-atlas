import { readToolFallbackTarget, type PendingPermission } from '@/features/acp-session';

import { turnRequestOf } from './turn-request';

export type AskAction = 'execute' | 'edit' | 'delete' | 'read' | 'other';

/** An open permission card in the few words a list of waiting agents shows for it. */
export interface AskSummary {
  action: AskAction;
  /** The command, file or concept the card names; null when it names none. */
  target: string | null;
  /** The person's request that started the turn the card stopped. */
  request: string | null;
}

/**
 * Reads what a card asks from the request it holds. A card over the turn's removal budget asks to
 * remove; an Atlas tool's write changes the concept or file it names; any other request goes by its
 * tool kind, and one of no known kind is `other`.
 */
export function askSummaryOf(pending: Pick<PendingPermission, 'request' | 'origin' | 'removals'>, vaultRoot: string | null): AskSummary {
  const request = pending.origin?.turn?.text.trim() || null;
  if (pending.removals) return { action: 'delete', target: pending.removals.slugs.at(-1) ?? null, request };
  const turnRequest = turnRequestOf(pending.request, vaultRoot);
  switch (turnRequest.action) {
    case 'ontology':
      return { action: 'edit', target: namedConcept(pending.request.rawInput) ?? turnRequest.target, request };
    case 'unknown':
      return { action: 'other', target: turnRequest.target, request };
    default:
      return { action: turnRequest.action, target: turnRequest.target, request };
  }
}

/** The concept or file an Atlas tool's write names, rather than the tool's own name. */
function namedConcept(rawInput: Record<string, unknown>): string | null {
  const named = readToolFallbackTarget(rawInput);
  return named && named.kind !== 'query' ? named.value : null;
}
