import { readToolFallbackTarget, type PendingPermission } from '@/features/acp-session';

import { splitAppRequest } from '../ui/request-parts';
import { turnRequestOf } from './turn-request';

export type AskAction = 'execute' | 'edit' | 'delete' | 'read' | 'other';

/** An open permission card in the few words a list of waiting agents shows for it. */
export interface AskSummary {
  action: AskAction;
  /** The command, file or concept the card names; null when it names none. */
  target: string | null;
  /** `title`: the agent's own words for the request, which name no file it may be read by. */
  targetIs: 'file' | 'title';
  /** The folder the agent says a command runs in; null when it does not say, or the card asks for no command. */
  cwd: string | null;
  /** What started the turn the card stopped, in the words its conversation shows for it. */
  request: string | null;
}

/**
 * Reads what a card asks from the request it holds. A card over the turn's removal budget asks to
 * remove; an Atlas tool's write changes the concept or file it names; any other request goes by its
 * tool kind, and one of no known kind is `other`. `shown` is the line the conversation shows for a
 * request the app wrote.
 */
export function askSummaryOf(pending: Pick<PendingPermission, 'request' | 'origin' | 'removals'>, vaultRoot: string | null, shown?: string): AskSummary {
  const request = shown ?? (splitAppRequest(pending.origin?.turn?.text.trim() ?? '').lead || null);
  if (pending.removals) return { action: 'delete', target: pending.removals.slugs.at(-1) ?? null, targetIs: 'file', cwd: null, request };
  const turnRequest = turnRequestOf(pending.request, vaultRoot);
  switch (turnRequest.action) {
    case 'ontology': {
      const concept = namedConcept(pending.request.rawInput);
      return { action: 'edit', target: concept ?? turnRequest.target, targetIs: concept ? 'file' : 'title', cwd: null, request };
    }
    case 'unknown':
      return { action: 'other', target: turnRequest.target, targetIs: 'title', cwd: null, request };
    case 'execute': {
      const { cwd } = pending.request.rawInput;
      return { action: 'execute', target: turnRequest.target, targetIs: 'title', cwd: typeof cwd === 'string' && cwd ? cwd : null, request };
    }
    default:
      return { action: turnRequest.action, target: turnRequest.target, targetIs: turnRequest.namesFile ? 'file' : 'title', cwd: null, request };
  }
}

/** The concept or file an Atlas tool's write names, rather than the tool's own name. */
function namedConcept(rawInput: Record<string, unknown>): string | null {
  const named = readToolFallbackTarget(rawInput);
  return named && named.kind !== 'query' ? named.value : null;
}
