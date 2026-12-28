import { selectedConceptLine, type SelectedConcept } from '@/shared/lib/agent-request/selected-concept';
import { pictureLines, withPicturesInLine } from '@/shared/lib/agent-chat/chat-pictures';
import { quotedLine } from '@/shared/lib/agent-request/data-block';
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

const FILES_NAMED = 5;

/** What the line about undone files names: as many as one line holds, and how many more there are. */
export function filesInLine(files: readonly string[]): { files: string; more: number } {
  return { files: files.slice(0, FILES_NAMED).map(quotedLine).join(', '), more: Math.max(0, files.length - FILES_NAMED) };
}

/** Nothing, or a `/` that names no command yet: the program would take that for the first one of its own list. */
export const saysNothing = (draft: string): boolean => ['', '/'].includes(draft.trim());

/**
 * What pressing Send does with a draft: nothing for one that says nothing or while the agent cannot take it,
 * otherwise send it, or hold it while the agent is still starting or it `mustWait` for something else.
 * Words the person typed go with the concept selected on the map; a request the app wrote names its
 * own, and an agent's `/command` takes no other text. `undone` tells of files the person undid, in the
 * part of the message that stays in sight.
 */
export function planSubmit({
  draft,
  status,
  connecting,
  mustWait = false,
  request,
  selected = null,
  undone = null,
}: {
  draft: string;
  status: SessionState['status'];
  connecting: boolean;
  mustWait?: boolean;
  request: SeatedRequest | null;
  selected?: SelectedConcept | null;
  undone?: string | null;
}): { lead: string; text: string; hold: boolean; tellsUndone: boolean } | null {
  const lead = draft.trim();
  if (saysNothing(lead) || (status !== 'ready' && !connecting && !mustWait)) return null;
  const ownWords = !request?.detail && !lead.startsWith('/');
  const tellsUndone = undone !== null && ownWords;
  const text = ownWords
    ? [lead, tellsUndone ? undone : null, pictureLines(lead), selected && selectedConceptLine(selected)].filter(Boolean).join('\n\n')
    : withPicturesInLine(seatedRequestText(lead, request));
  return { lead, text, hold: mustWait || status !== 'ready', tellsUndone };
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
