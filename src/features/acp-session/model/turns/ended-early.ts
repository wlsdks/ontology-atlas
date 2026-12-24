import { nextEventId, type AcpEvent } from '../conversation/acp-events';

/** Why an answer is not whole: the person or the app stopped its turn, or the turn failed. */
type EndedEarly = 'stopped' | 'failed';

/** A request by its words and which of its repeats it is: a conversation told again gives its rows new ids. */
interface EndedRequest {
  text: string;
  repeat: number;
  how: EndedEarly;
}

const endedIn = new Map<string, EndedRequest[]>();

const MARKS: ReadonlySet<string> = new Set(['turn-stopped', 'turn-stopped-before-answer', 'turn-failed']);

const isMark = (event: AcpEvent | undefined) => event?.kind === 'notice' && MARKS.has(event.text);

/** Remembers that the turn of `requestId` ended before its answer did, for as long as the app runs. */
export function noteEndedEarly(sessionId: string, events: readonly AcpEvent[], requestId: string, how: EndedEarly): void {
  const at = events.findIndex((event) => event.id === requestId);
  const asked = events[at];
  if (asked?.kind !== 'user') return;
  const repeat = events.slice(0, at).filter((event) => event.kind === 'user' && event.text === asked.text).length;
  endedIn.set(sessionId, [...(endedIn.get(sessionId) ?? []), { text: asked.text, repeat, how }]);
}

function markOf(how: EndedEarly, answered: boolean): AcpEvent {
  const text = how === 'failed' ? 'turn-failed' : answered ? 'turn-stopped' : 'turn-stopped-before-answer';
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
      how = ended.find((request) => request.text === event.text && request.repeat === repeat)?.how ?? null;
      answered = false;
    } else if (event.kind === 'agent' || event.kind === 'tool') {
      answered = true;
    }
    marked.push(event);
  }
  closeTurn();
  return marked;
}
