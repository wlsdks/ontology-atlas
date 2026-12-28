import type { Step, StepState, TalkRun, TalkView } from '@/shared/contract/task-asks';

import { hasVaultMcpServer } from '../runtime-wiring/vault-mcp-server';
import { sessionSystemPrompt } from '../runtime-wiring/vault-handoff-prompt';
import { askedToolOf } from './ask-of-talk';
import { pageTalkWire } from './page-talk-wire';
import { OPEN_FAILED } from '../trouble/talk-trouble';
import { asksUnseen, runUnseenTalk } from './run-unseen-talk';
import type { TalkOpening, TalkWire } from './talk-contract';
import { pageToolName } from './talk-tools';

export type RoundChanges = Extract<TalkRun, { kind: 'of-a-round' }>['mayChange'];

export interface RoundTalkRequest {
  folder: string;
  brief: string;
  locale: string;
  /** Atlas's own, and the connectors the person allowed for this round: every other is refused. */
  servers: readonly unknown[];
  /** Held in Rust: a call beyond it is refused, and nobody is asked. */
  mayChange: RoundChanges;
}

/** A call that is over. A file in the folder is named from there. */
export interface RoundCall {
  does: Step['does'];
  /** As the page names it, with the server it came with. */
  tool: string;
  files: readonly string[];
  /** `unsure`: nobody can tell how far it came. */
  became: 'done' | 'refused' | 'failed' | 'unsure';
}

export interface RoundTalkEnd {
  isWhole: boolean;
  /** Why it is not whole, where nobody stopped it: a code of `failures.json`, or the failure's own words. */
  error: string | null;
  /** The last thing it said. */
  answer: string | null;
  /** What each call named in `reads` was given. */
  given: readonly Record<string, unknown>[];
}

const BECAME: Readonly<Record<StepState, RoundCall['became'] | null>> = { runs: null, done: 'done', refused: 'refused', failed: 'failed', stopped: 'unsure', 'not-told': 'unsure' };

const lastWordsOf = ({ lines }: TalkView): string | null =>
  lines.flatMap(({ body }) => (body.kind === 'words' ? [body.text] : [])).at(-1) ?? null;

/**
 * The work of one round in a Claude Code that no screen shows and no list has. What it may do is held in Rust; a question
 * it asks all the same is answered with no. `reads` names the tools whose arguments the round wants told.
 */
export async function runRoundTalk(
  { folder, brief, locale, servers, mayChange }: RoundTalkRequest,
  { reads, onCall }: { reads: readonly string[]; onCall: (call: RoundCall) => void },
  signal: AbortSignal,
  wire: TalkWire = pageTalkWire,
): Promise<RoundTalkEnd> {
  const opening: TalkOpening = {
    id: crypto.randomUUID(), folder, program: 'claude-code', message: brief, conversation: { kind: 'new' }, run: { kind: 'of-a-round', mayChange }, panel: { kind: 'of-the-folder' },
    instructions: sessionSystemPrompt(hasVaultMcpServer(servers), locale, null, 'by-owner'), servers, mode: 'the-persons', model: null, effort: null, limit: 'follows', limitOfTalk: 'follows', keepsAsking: false, mayHaveHand: false, handFor: null,
  };
  const told = new Set<string>();
  const wanted: string[] = [];
  const answered = new Set<string>();
  let last: TalkView | null = null;
  const tell = ({ lines }: TalkView, isOver: boolean) => {
    for (const { id, body } of lines) {
      if (body.kind !== 'step' || told.has(id)) continue;
      const became = BECAME[body.state] ?? (isOver ? 'unsure' : null);
      if (became === null) continue;
      told.add(id);
      const tool = pageToolName(body.step.tool, body.step.isAtlas);
      if (became === 'done' && reads.includes(tool)) wanted.push(id);
      onCall({ does: body.step.does, tool, files: body.step.files, became });
    }
  };
  const end: { isWhole: boolean; error: string | null; given: Record<string, unknown>[] } = { isWhole: false, error: null, given: [] };
  if (signal.aborted) return { ...end, answer: null };
  await runUnseenTalk({
    opening,
    onView: (view) => {
      last = view;
      tell(view, false);
      for (const { id } of view.asks) {
        if (answered.has(id)) continue;
        answered.add(id);
        void wire.answer(id, { kind: 'refuse', reason: '' });
      }
    },
    endsBy: (view) => (asksUnseen(view) ? 'round-asks-in-the-terminal' : null),
    onOver: async (became, terminal) => {
      end.isWhole = became.kind === 'finished';
      if (became.kind === 'failed') end.error = became.error.startsWith(OPEN_FAILED) ? became.error.slice(OPEN_FAILED.length) : became.error;
      if (last !== null) tell(last, true);
      if (terminal === null) return;
      const details = await Promise.all(wanted.map((id) => wire.step(terminal, id)));
      end.given = details.flatMap((detail) => (detail === 'unread' || detail.given === null || detail.given.kind === 'choice' ? [] : [askedToolOf(detail.given, folder).input]));
    },
  }, signal, wire);
  return { ...end, answer: last === null ? null : lastWordsOf(last) };
}
