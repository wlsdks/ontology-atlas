import type { TalkView } from '@/shared/contract/task-asks';

import { pageTalkWire } from '../talk/page-talk-wire';
import { asksUnseen, firstTurnIsWhole, runUnseenTalk } from '../talk/run-unseen-talk';
import type { TalkOpening, TalkWire } from '../talk/talk-contract';

export interface QuietTurnRequest {
  runtimeId: string;
  /** Absolute path of the open folder. */
  folder: string;
  prompt: string;
}

export interface QuietTurnReports {
  /** The program's first start downloads it: megabytes so far, null before the first figure or once done. */
  onDownload: (megabytes: number | null) => void;
  /** The program holds the prompt. */
  onAnswering: () => void;
  onLine: (line: string) => void;
  /** The program's own lines, for a details view. */
  onDiagnostic: (line: string) => void;
  /** Once, before the program is ended: a person need not wait for that. */
  onEnd: (end: QuietTurnEnd) => void;
}

export type QuietTurnEnd =
  | { outcome: 'finished' }
  | { outcome: 'stopped' }
  | { outcome: 'failed'; error: string };

const openingOf = (folder: string, message: string): TalkOpening => ({
  id: crypto.randomUUID(), folder, program: 'claude-code', message, conversation: { kind: 'new' }, run: { kind: 'without-tools' }, panel: { kind: 'of-the-folder' },
  instructions: '', servers: [], mode: 'the-persons', model: null, effort: null, limit: 'follows', limitOfTalk: 'follows', keepsAsking: false, mayHaveHand: false, handFor: null,
});

const usesATool = ({ lines, asks }: TalkView): boolean => asks.length > 0 || lines.some(({ body }) => body.kind === 'step');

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
 * One prompt to a Claude Code with no tool, no settings but Atlas's own and nothing kept, on nobody's list. It ends
 * at once where it uses a tool all the same, or asks something that only its terminal shows.
 */
export async function runQuietTalk(
  { folder, prompt }: Pick<QuietTurnRequest, 'folder' | 'prompt'>,
  reports: QuietTurnReports,
  signal: AbortSignal,
  wire: TalkWire = pageTalkWire,
): Promise<void> {
  if (signal.aborted) return reports.onEnd({ outcome: 'stopped' });
  const hand = wholeLinesOf(reports.onLine);
  await runUnseenTalk({
    opening: openingOf(folder, prompt),
    onOpened: () => reports.onAnswering(),
    onView: (view) => {
      if (!usesATool(view)) hand(view, firstTurnIsWhole(view));
    },
    endsBy: (view) => (usesATool(view) ? 'quiet-turn-used-a-tool' : asksUnseen(view) ? 'quiet-turn-asks-in-the-terminal' : null),
    onOver: (became) => reports.onEnd(became.kind === 'failed' ? { outcome: 'failed', error: became.error } : { outcome: became.kind }),
  }, signal, wire);
}
