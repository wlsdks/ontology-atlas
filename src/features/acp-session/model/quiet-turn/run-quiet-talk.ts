import type { TalkView } from '@/shared/contract/task-asks';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { afterRest } from '@/shared/lib/scheduling/delays';

import { NOT_BEGUN } from '../trouble/acp-trouble';
import { openFailure, turnBecame, type TurnBecame } from '../talk/standing-of-talk';
import { pageTalkWire } from '../talk/page-talk-wire';
import type { TalkOpened, TalkOpening, TalkWire } from '../talk/talk-contract';
import { createTalkLink } from '../talk/talk-link';
import type { QuietTurnReports, QuietTurnRequest } from './run-quiet-turn';

/** Claude Code reports within seconds of its start, unless it first asks something in a terminal nobody sees. */
export const HEARD_WITHIN_MS = 30_000;
/** The same opening again opens nothing and tells its terminal. */
const OPENING_ASKS = 3;

const openingOf = (folder: string, message: string): TalkOpening => ({
  id: crypto.randomUUID(), folder, message, conversation: { kind: 'new' }, run: { kind: 'without-tools' }, panel: { kind: 'of-the-folder' },
  instructions: '', servers: [], mode: 'the-persons', limit: 'follows', limitOfTalk: 'follows', keepsAsking: false,
});

const usesATool = ({ lines, asks }: TalkView): boolean => asks.length > 0 || lines.some(({ body }) => body.kind === 'step');
const isCutShort = ({ lines }: TalkView): boolean => lines.some(({ body }) => body.kind === 'words' && body.heard.kind === 'not-whole');
const cutShort = (why: string) => ({ kind: 'failed', error: `answer-cut-short:${why}` }) as const;

function becameOf(view: TalkView): TurnBecame {
  if (usesATool(view)) return { kind: 'failed', error: 'quiet-turn-used-a-tool' };
  if (view.sending?.state.kind === 'not-entered') return cutShort('not-entered');
  const became = turnBecame(view, view.turns.at(0) ?? null);
  if (became.kind !== 'over') return became;
  if (became.stopReason !== 'end_turn') return cutShort(became.stopReason);
  return isCutShort(view) ? cutShort('not-heard-whole') : became;
}

/** Hands over each line of the answer once it is whole; blank ones are left out. */
function wholeLinesOf(onLine: (line: string) => void) {
  const handed = new Map<string, number>();
  return ({ lines }: TalkView, isOver: boolean) => {
    for (const { id, body } of lines) {
      if (body.kind !== 'words' || body.heard.kind === 'not-whole') continue;
      const all = body.text.split('\n');
      const whole = isOver || body.heard.kind === 'whole' ? all : all.slice(0, -1);
      whole.slice(handed.get(id) ?? 0).map((line) => line.trim()).filter(Boolean).forEach(onLine);
      handed.set(id, Math.max(handed.get(id) ?? 0, whole.length));
    }
  };
}

/**
 * One prompt to a Claude Code started for it alone in a terminal, with no tool, no settings but Atlas's own and
 * nothing kept, on nobody's list. It ends with its first answer, and at once where it uses a tool all the same.
 * Aborting `signal` ends it at any step. Resolves once it is told to end, however the turn went; it never rejects.
 */
export async function runQuietTalk(
  { folder, prompt }: Pick<QuietTurnRequest, 'folder' | 'prompt'>,
  reports: QuietTurnReports,
  signal: AbortSignal,
  wire: TalkWire = pageTalkWire,
): Promise<void> {
  const hand = wholeLinesOf(reports.onLine);
  const link = createTalkLink(wire, {
    onHeard: (view) => {
      if (!signal.aborted && !usesATool(view)) hand(view, view.turns[0]?.ended?.kind === 'whole');
    },
  });
  let endEarly: (became: TurnBecame) => void = () => {};
  const early = new Promise<TurnBecame>((resolve) => {
    endEarly = resolve;
  });
  const onAbort = () => endEarly({ kind: 'over', stopReason: 'cancelled' });
  signal.addEventListener('abort', onAbort, { once: true });
  let stopsWaiting = () => {};

  const answered = async () => {
    const opening = openingOf(folder, prompt);
    let opened: TalkOpened = { kind: 'unknown' };
    // Waited for even when stopped: a terminal that opens after the stop must still be ended.
    for (let asks = 0; opened.kind === 'unknown' && asks < OPENING_ASKS; asks += 1) opened = await link.open(opening);
    if (opened.kind !== 'opened') return { kind: 'failed', error: openFailure(opened.kind === 'refused' ? opened.why : 'unknown') } as const;
    stopsWaiting = afterRest(() => {
      if ((link.view()?.hears ?? 'not-yet') === 'not-yet') endEarly({ kind: 'not-begun', error: openFailure(`${NOT_BEGUN}not-heard`) });
    }, HEARD_WITHIN_MS);
    reports.onAnswering();
    return Promise.race([early, link.untilOver(becameOf)]);
  };
  try {
    const became = signal.aborted ? null : await answered();
    if (signal.aborted) reports.onEnd({ outcome: 'stopped' });
    else reports.onEnd(became !== null && 'error' in became ? { outcome: 'failed', error: became.error } : { outcome: 'finished' });
  } catch (error) {
    reports.onEnd(signal.aborted ? { outcome: 'stopped' } : { outcome: 'failed', error: error instanceof Error ? error.message : String(error) });
  } finally {
    stopsWaiting();
    signal.removeEventListener('abort', onAbort);
    await link.end().catch((error: unknown) => reportWebviewError('unhandledrejection', error));
  }
}
