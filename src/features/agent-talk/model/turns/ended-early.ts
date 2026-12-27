import { isWorkRow, nextEventId, type TalkEvent } from '../conversation/talk-events';

/**
 * Why an answer is not whole: the person or the app stopped its turn, the turn failed, the agent
 * ended it over a refusal, as Codex does with every one, or the agent was gone before its end was told.
 */
export type EndedEarly = 'stopped' | 'failed' | 'refused' | 'cut-off';

/** A request by its words and which of its repeats it is: a conversation told again gives its rows new ids. */
interface EndedRequest {
  text: string;
  repeat: number;
  how: EndedEarly;
  /** Whether the agent had done anything for it, which a history may leave out: a call that was allowed and never ended is in none. */
  hasBegun: boolean;
}

const endedIn = new Map<string, EndedRequest[]>();

const MARKS: ReadonlySet<string> = new Set(['turn-stopped', 'turn-stopped-before-answer', 'turn-failed', 'turn-ended-on-refusal', 'turn-cut-off']);

const isMark = (event: TalkEvent | undefined) => event?.kind === 'notice' && MARKS.has(event.text);

export const earlyEnds = {
  /** Remembers that the turn of `requestId` ended before its answer did, for as long as the app runs. */
  note(sessionId: string, events: readonly TalkEvent[], requestId: string, how: EndedEarly): void {
    const at = events.findIndex((event) => event.id === requestId);
    const asked = events[at];
    if (asked?.kind !== 'user') return;
    const repeat = events.slice(0, at).filter((event) => event.kind === 'user' && event.text === asked.text).length;
    const next = events.findIndex((event, index) => index > at && event.kind === 'user');
    const hasBegun = events.slice(at + 1, next < 0 ? undefined : next).some(isWorkRow);
    const others = (endedIn.get(sessionId) ?? []).filter((request) => request.text !== asked.text || request.repeat !== repeat);
    endedIn.set(sessionId, [...others, { text: asked.text, repeat, how, hasBegun }]);
  },
  /** For tests, whose cases give the same session id again. */
  reset: () => endedIn.clear(),
};

/** How the turn of the last request in `events` ended before its answer did; null when it did not. */
export function howLastTurnEnded(sessionId: string | null, events: readonly TalkEvent[]): EndedEarly | null {
  const asked = events.findLast((event) => event.kind === 'user');
  if (sessionId === null || !asked) return null;
  const repeat = events.filter((event) => event.kind === 'user' && event.text === asked.text).length - 1;
  return (endedIn.get(sessionId) ?? []).find((request) => request.text === asked.text && request.repeat === repeat)?.how ?? null;
}

export const lastTurnEndedEarly = (sessionId: string | null, events: readonly TalkEvent[]): boolean => howLastTurnEnded(sessionId, events) !== null;

function markOf(how: EndedEarly, answered: boolean): TalkEvent {
  const text = how === 'failed' ? 'turn-failed' : how === 'refused' ? 'turn-ended-on-refusal' : how === 'cut-off' ? 'turn-cut-off' : answered ? 'turn-stopped' : 'turn-stopped-before-answer';
  return { kind: 'notice', id: nextEventId(), text };
}

/** `events` with a line under each answer that ended early; one already marked is left as it is. */
export function withEndedEarlyMarks(sessionId: string, events: readonly TalkEvent[]): TalkEvent[] {
  const ended = endedIn.get(sessionId);
  if (!ended) return [...events];
  const marked: TalkEvent[] = [];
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

/** Which request the events are on: the last thing the person sent. Null when nothing was sent. */
export function turnIdOf(events: readonly TalkEvent[]): string | null {
  return events.findLast((event) => event.kind === 'user')?.id ?? null;
}
