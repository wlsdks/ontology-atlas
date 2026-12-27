import { useCallback, useEffect, useRef, useState } from 'react';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import type { TalkEvent } from './talk-events';

/** How long streamed text waits to be drawn with what follows it, on screen and in a panel put away. */
export const TEXT_DRAW_MS = 50;
const AWAY_TEXT_DRAW_MS = 500;

/**
 * The rows of a conversation. Text that joins a row waits to be drawn with what follows it, because each
 * drawing goes over the whole conversation; `eventsRef` always holds what was said.
 */
export function useDrawnEvents(putAway: boolean) {
  const [events, setEvents] = useState<TalkEvent[]>([]);
  const eventsRef = useRef<TalkEvent[]>([]);
  // `prompt` has no timeout, so a turn that ends without a result would hold the composer shut;
  // this tells "still working" from "stopped answering" (`turn-liveness.ts`).
  const [lastTurnUpdateAt, setLastTurnUpdateAt] = useState<number | null>(null);
  /** Text that joined a row and is not drawn yet: when it came, and the timer that draws it. */
  const undrawnTextRef = useRef<{ at: number; cancel: CancelDelay } | null>(null);
  const putAwayRef = useLatestRef(putAway);
  const drawText = useCallback(() => {
    const undrawn = undrawnTextRef.current;
    if (!undrawn) return;
    undrawn.cancel();
    undrawnTextRef.current = null;
    setEvents(eventsRef.current);
    setLastTurnUpdateAt(undrawn.at);
  }, []);
  useEffect(() => () => undrawnTextRef.current?.cancel(), []);
  // A panel the person comes back to shows what arrived, without the wait of a panel put away.
  useEffect(() => {
    if (!putAway) drawText();
  }, [putAway, drawText]);
  // Whatever else the turn says draws the text before it, so a screen never shows them out of order.
  const noteTurnUpdate = useCallback((at: number | null) => {
    drawText();
    setLastTurnUpdateAt(at);
  }, [drawText]);
  const updateEvents = useCallback((update: (previous: TalkEvent[]) => TalkEvent[]) => {
    drawText();
    const next = update(eventsRef.current);
    eventsRef.current = next;
    setEvents(next);
  }, [drawText]);
  /** Text that joins a row: `next` is drawn in a moment, with what comes until then. */
  const joinText = useCallback((next: TalkEvent[]) => {
    eventsRef.current = next;
    const cancel = undrawnTextRef.current?.cancel
      ?? pollAgain(drawText, putAwayRef.current ? AWAY_TEXT_DRAW_MS : TEXT_DRAW_MS);
    undrawnTextRef.current = { at: Date.now(), cancel };
  }, [drawText, putAwayRef]);
  return { events, eventsRef, lastTurnUpdateAt, drawText, noteTurnUpdate, updateEvents, joinText };
}
