import { isWorkRow, nextEventId, type AcpEvent } from '../conversation/acp-events';

/**
 * Why an answer is not whole: the person or the app stopped its turn, the turn failed, or the agent
 * ended it over a refusal, as Codex does with every one.
 */
type EndedEarly = 'stopped' | 'failed' | 'refused';

/** A request by its words and which of its repeats it is: a conversation told again gives its rows new ids. */
interface EndedRequest {
  text: string;
  repeat: number;
  how: EndedEarly;
  /** Whether the agent had done anything for it, which a history may leave out: a call that was allowed and never ended is in none. */
  hasBegun: boolean;
}

const endedIn = new Map<string, EndedRequest[]>();

const MARKS: ReadonlySet<string> = new Set(['turn-stopped', 'turn-stopped-before-answer', 'turn-failed', 'turn-ended-on-refusal']);

const isMark = (event: AcpEvent | undefined) => event?.kind === 'notice' && MARKS.has(event.text);

/** Remembers that the turn of `requestId` ended before its answer did, for as long as the app runs. */
export function noteEndedEarly(sessionId: string, events: readonly AcpEvent[], requestId: string, how: EndedEarly): void {
  const at = events.findIndex((event) => event.id === requestId);
  const asked = events[at];
  if (asked?.kind !== 'user') return;
  const repeat = events.slice(0, at).filter((event) => event.kind === 'user' && event.text === asked.text).length;
  const next = events.findIndex((event, index) => index > at && event.kind === 'user');
  const hasBegun = events.slice(at + 1, next < 0 ? undefined : next).some(isWorkRow);
  keepEndedEarly(sessionId, { text: asked.text, repeat, how, hasBegun });
}

/** The same, told by the app, which holds the conversation. What was known of that request before is replaced. */
export function keepEndedEarly(sessionId: string, ended: EndedRequest): void {
  const others = (endedIn.get(sessionId) ?? []).filter(({ text, repeat }) => text !== ended.text || repeat !== ended.repeat);
  endedIn.set(sessionId, [...others, ended]);
}

/** Every request of which it is remembered, with its conversation. */
export const endedEarlyRequests = (): Array<EndedRequest & { session: string }> =>
  [...endedIn].flatMap(([session, requests]) => requests.map((request) => ({ ...request, session })));

/** Whether the turn of the last request in `events` ended before its answer did. */
export function lastTurnEndedEarly(sessionId: string | null, events: readonly AcpEvent[]): boolean {
  const asked = events.findLast((event) => event.kind === 'user');
  if (sessionId === null || !asked) return false;
  const repeat = events.filter((event) => event.kind === 'user' && event.text === asked.text).length - 1;
  return (endedIn.get(sessionId) ?? []).some((request) => request.text === asked.text && request.repeat === repeat);
}

function markOf(how: EndedEarly, answered: boolean): AcpEvent {
  const text = how === 'failed' ? 'turn-failed' : how === 'refused' ? 'turn-ended-on-refusal' : answered ? 'turn-stopped' : 'turn-stopped-before-answer';
  return { kind: 'notice', id: nextEventId(), text };
}

/** `events` with a line under each answer that ended early; one already marked is left as it is. */
export function withEndedEarlyMarks(sessionId: string, events: readonly AcpEvent[]): AcpEvent[] {
  const ended = endedIn.get(sessionId);
  if (!ended) return [...events];
  const marked: AcpEvent[] = [];
  const repeats = new Map<string, number>();
  let how: EndedEarly | null = null;
  let answered = false;
  const closeTurn = () => {
    if (how !== null && !isMark(marked.at(-1))) marked.push(markOf(how, answered));
  };
  for (const event of events) {
    if (event.kind === 'user') {
      closeTurn();
      const repeat = repeats.get(event.text) ?? 0;
      repeats.set(event.text, repeat + 1);
      const request = ended.find((one) => one.text === event.text && one.repeat === repeat);
      how = request?.how ?? null;
      answered = request?.hasBegun ?? false;
    } else if (isWorkRow(event)) {
      answered = true;
    }
    marked.push(event);
  }
  closeTurn();
  return marked;
}
