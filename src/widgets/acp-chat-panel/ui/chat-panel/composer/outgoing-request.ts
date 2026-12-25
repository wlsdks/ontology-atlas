import { selectedConceptLine, type SelectedConcept } from '@/shared/lib/agent-request/selected-concept';
import type { SeatedRequest } from '@/shared/lib/agent-chat/message-box';
import type { HeldRequest, SessionState } from '../chat-panel-props';

/**
 * What a draft sends: the lead the person sees, or, while the seated lead is untouched, the whole
 * request it stands for, and otherwise the edited lead followed by the seated detail.
 */
export function seatedRequestText(lead: string, request: SeatedRequest | null): string {
  if (!request?.detail) return lead;
  return lead === request.lead ? request.full : `${lead}\n\n${request.detail}`;
}

/**
 * What pressing Send does with a draft: nothing for a blank one or while the agent cannot take it,
 * otherwise send it, or hold it while the agent is still starting or it `mustWait` for something else.
 * Words the person typed go with the concept selected on the map; a request the app wrote names its
 * own, and an agent's `/command` takes no other text.
 */
export function planSubmit({
  draft,
  status,
  connecting,
  mustWait = false,
  request,
  selected = null,
}: {
  draft: string;
  status: SessionState['status'];
  connecting: boolean;
  mustWait?: boolean;
  request: SeatedRequest | null;
  selected?: SelectedConcept | null;
}): { lead: string; text: string; hold: boolean } | null {
  const lead = draft.trim();
  if (!lead || (status !== 'ready' && !connecting && !mustWait)) return null;
  const text = selected && !request?.detail && !lead.startsWith('/')
    ? `${lead}\n\n${selectedConceptLine(selected)}`
    : seatedRequestText(lead, request);
  return { lead, text, hold: mustWait || status !== 'ready' };
}

/** A held request is sent only to the agent and folder it was written for, and only while that agent is on its way. */
export function heldRequestStillMeant(
  held: HeldRequest | null,
  current: {
    runtimeId: string;
    vaultRoot: string | null;
    connectStopped: boolean;
    status: SessionState['status'];
  },
): boolean {
  return held !== null
    && held.runtimeId === current.runtimeId
    && held.vaultRoot === current.vaultRoot
    && !current.connectStopped
    && (current.status === 'starting' || current.status === 'idle' || current.status === 'ready');
}
