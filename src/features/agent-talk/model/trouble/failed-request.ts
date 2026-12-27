import type { TalkEvent } from '../conversation/talk-events';
import { withoutErrorEcho } from './error-echo';

export interface FailedRequest {
  id: string;
  text: string;
  /** Sent in this sitting in the person's own name, so it may go back to their box. */
  fromPerson: boolean;
  /** The agent had answered part of it or used a tool. */
  begun: boolean;
}

/** The last request on screen, as the failure `error` left it. The agent's own words of that failure are no answer. */
export function failedRequest(events: readonly TalkEvent[], error: string): FailedRequest | null {
  const told = withoutErrorEcho(events, error);
  const at = told.findLastIndex((event) => event.kind === 'user');
  const asked = told[at];
  if (asked?.kind !== 'user') return null;
  return {
    id: asked.id,
    text: asked.text,
    fromPerson: asked.fromPerson === true,
    begun: told.slice(at + 1).some((event) => event.kind === 'agent' || event.kind === 'tool'),
  };
}
