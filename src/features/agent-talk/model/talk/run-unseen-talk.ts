import type { TalkView } from '@/shared/contract/task-asks';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { afterRest } from '@/shared/lib/scheduling/delays';

import { NOT_BEGUN } from '../trouble/talk-trouble';
import { openFailure, turnBecame, type TurnBecame } from './standing-of-talk';
import type { TalkOpened, TalkOpening, TalkWire } from './talk-contract';
import { createTalkLink } from './talk-link';

/** Claude Code reports within seconds of its start, unless it first asks something in a terminal nobody sees. */
export const HEARD_WITHIN_MS = 30_000;
/** The same opening again opens nothing and tells its terminal. */
const OPENING_ASKS = 3;

export type UnseenBecame = { kind: 'finished' } | { kind: 'stopped' } | { kind: 'failed'; error: string };

export interface UnseenTalk {
  opening: TalkOpening;
  onOpened?: (terminal: string) => void;
  onView: (view: TalkView) => void;
  /** Why the turn ends here whatever it still does, or `null`. */
  endsBy?: (view: TalkView) => string | null;
  /** Once, while its terminal still tells what it did. */
  onOver: (became: UnseenBecame, terminal: string | null) => void | Promise<void>;
}

export const cutShort = (why: string): string => `answer-cut-short:${why}`;
/** Its question is drawn in a terminal nobody sees, and nothing answers it from here. */
export const asksUnseen = ({ asks, stands }: TalkView): boolean => stands === 'asks-elsewhere' || asks.some(({ answerable }) => answerable === 'elsewhere');
export const firstTurnIsWhole = ({ turns }: TalkView): boolean => turns.at(0)?.ended?.kind === 'whole';
const isHeardWhole = ({ lines }: TalkView): boolean => lines.every(({ body }) => body.kind !== 'words' || body.heard.kind !== 'not-whole');

function finishedWith(view: TalkView | null, became: Exclude<TurnBecame, { kind: 'goes-on' }>): UnseenBecame {
  if (became.kind !== 'over') return { kind: 'failed', error: became.error };
  if (became.stopReason !== 'end_turn') return { kind: 'failed', error: cutShort(became.stopReason) };
  return view === null || isHeardWhole(view) ? { kind: 'finished' } : { kind: 'failed', error: cutShort('not-heard-whole') };
}

/**
 * One message to a Claude Code started for it alone in a terminal that no screen shows. It ends with its first answer.
 * Aborting `signal` ends it at any step. Resolves once the terminal is told to end, however the turn went; it never rejects.
 */
export async function runUnseenTalk({ opening, onOpened, onView, endsBy, onOver }: UnseenTalk, signal: AbortSignal, wire: TalkWire): Promise<void> {
  const link = createTalkLink(wire, {
    onHeard: (view) => {
      if (!signal.aborted) onView(view);
    },
  });
  let endEarly: (became: UnseenBecame) => void = () => {};
  const early = new Promise<UnseenBecame>((resolve) => {
    endEarly = resolve;
  });
  const onAbort = () => endEarly({ kind: 'stopped' });
  signal.addEventListener('abort', onAbort, { once: true });
  let stopsWaiting = () => {};

  const becameOf = (view: TalkView): TurnBecame => {
    const why = endsBy?.(view) ?? (view.sending?.state.kind === 'not-entered' ? cutShort('not-entered') : null);
    return why === null ? turnBecame(view, view.turns.at(0) ?? null) : { kind: 'failed', error: why };
  };
  const answered = async (): Promise<UnseenBecame> => {
    let opened: TalkOpened = { kind: 'unknown' };
    // Waited for even when stopped: a terminal that opens after the stop must still be ended.
    for (let asks = 0; opened.kind === 'unknown' && asks < OPENING_ASKS; asks += 1) opened = await link.open(opening);
    if (opened.kind !== 'opened') return { kind: 'failed', error: openFailure(opened.kind === 'refused' ? opened.why : 'unknown') };
    stopsWaiting = afterRest(() => {
      if ((link.view()?.hears ?? 'not-yet') === 'not-yet') endEarly({ kind: 'failed', error: openFailure(`${NOT_BEGUN}not-heard`) });
    }, HEARD_WITHIN_MS);
    onOpened?.(opened.terminal);
    const over = link.untilOver(becameOf).then((became): UnseenBecame => (became.kind === 'not-entered' ? { kind: 'failed', error: cutShort('not-entered') } : finishedWith(link.view(), became)));
    return Promise.race([early, over]);
  };
  try {
    const became = await answered().catch((error: unknown): UnseenBecame => ({ kind: 'failed', error: error instanceof Error ? error.message : String(error) }));
    await onOver(signal.aborted ? { kind: 'stopped' } : became, link.terminal());
  } catch (error) {
    reportWebviewError('unhandledrejection', error);
  } finally {
    stopsWaiting();
    signal.removeEventListener('abort', onAbort);
    await link.end().catch((error: unknown) => reportWebviewError('unhandledrejection', error));
  }
}
