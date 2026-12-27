import type { TalkEvent } from '@/features/agent-talk';

import { thoughtHeading } from '../transcript-pane/transcript-thoughts';

export type TurnTailState =
  /** The agent works with nothing else on screen saying so; `heading` is its thought's first line, when it has one. */
  | { kind: 'live'; heading: string | null }
  | { kind: 'stopped'; how: 'beforeAnswer' | 'midway' }
  /** A reopened conversation ends on a request nothing answered, as when the app closed on it. */
  | { kind: 'unanswered' }
  | { kind: 'took'; elapsed: string }
  /** Something else is the live line (an open call, arriving text, a card, the silence notice), or there is nothing to say. */
  | { kind: 'blank' };

/** What the conversation's last line says. Only one thing on screen says what is happening now. */
export function turnTailOf({ busy, stillWanted, awaitingAnswer, silent, callOpen, answering, last, stopped, isWatched, took }: {
  busy: boolean;
  /** The person has not pressed Stop and no error ended the turn. */
  stillWanted: boolean;
  awaitingAnswer: boolean;
  silent: boolean;
  callOpen: boolean;
  /** Answer text is arriving. */
  answering: boolean;
  last: TalkEvent | undefined;
  stopped: 'beforeAnswer' | 'midway' | null;
  /** This panel saw the last turn run. */
  isWatched: boolean;
  /** How long the finished turn ran, when this panel watched it. */
  took: string | null;
}): TurnTailState {
  if (busy) {
    if (!stillWanted || awaitingAnswer || silent || callOpen || answering) return { kind: 'blank' };
    return { kind: 'live', heading: (last?.kind === 'thought' && thoughtHeading(last.text)) || null };
  }
  if (stopped) return { kind: 'stopped', how: stopped };
  if (last?.kind === 'user' && stillWanted && !isWatched) return { kind: 'unanswered' };
  return took === null ? { kind: 'blank' } : { kind: 'took', elapsed: took };
}
