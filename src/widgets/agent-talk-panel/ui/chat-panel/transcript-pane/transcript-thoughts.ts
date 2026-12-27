import type { TalkEvent } from '@/features/agent-talk';

import type { TranscriptItem } from '../../group-events';

type ThoughtEvent = Extract<TalkEvent, { kind: 'thought' }>;

export interface TranscriptThoughts {
  /** An earlier turn's thoughts, keyed by the index of its last item, behind one button there. */
  byTurnEnd: ReadonlyMap<number, readonly ThoughtEvent[]>;
  /** The last turn's, once it is over; the conversation's last line holds their button. */
  lastTurn: readonly ThoughtEvent[];
}

/**
 * Thoughts stay out of the flow, so a long turn reads as its calls and answer; a finished turn
 * keeps them in one place. Linear in the item count.
 */
export function transcriptThoughts(items: readonly TranscriptItem[], busy: boolean): TranscriptThoughts {
  const byTurnEnd = new Map<number, ThoughtEvent[]>();
  let turn: ThoughtEvent[] = [];
  const closeTurn = (lastIndex: number) => {
    if (turn.length > 0 && lastIndex >= 0) byTurnEnd.set(lastIndex, turn);
    turn = [];
  };
  items.forEach((item, index) => {
    if (item.kind === 'event' && item.event.kind === 'user') closeTurn(index - 1);
    else if (item.kind === 'workGroup') turn.push(...item.events);
  });
  return { byTurnEnd, lastTurn: busy ? [] : turn };
}

const MARKDOWN_EMPHASIS = /^[#>\s*_`-]+|[*_`]+$/g;

/** The line a thought leads with, without its markdown emphasis; agents send a bold heading first. */
export function thoughtHeading(text: string): string {
  const line = text.split('\n').find((candidate) => candidate.trim().length > 0) ?? '';
  return line.trim().replace(MARKDOWN_EMPHASIS, '').trim();
}
