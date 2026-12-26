import type { AnswerBecame, SendBecame, TalkOpened, TalkOpening, TalkReader, TalkWire } from '@/features/acp-session/model/talk/talk-contract';
import type { Ended, GivenAnswer, KeptDetail, LineBody, OpenAsk, SaidToAnswer, TalkChange, TalkView, Wanted } from '@/shared/contract/task-asks';
import { askOf, lineOf, momentAt, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

/** Claude Code in a terminal, as far as a conversation hears of it: what it is told, and what a test has it do. */
export function standinTalk() {
  const did = {
    opened: [] as TalkOpening[],
    sent: [] as { terminal: string; id: string; text: string }[],
    stopped: [] as string[],
    ended: [] as string[],
    answers: [] as { ask: string; answer: GivenAnswer; by: SaidToAnswer }[],
    /** Everything in the order it came, for what must come before what. */
    order: [] as string[],
  };
  const next = {
    open: null as TalkOpened | null, answer: 'done' as AnswerBecame, send: { kind: 'entered' } as SendBecame, step: new Map<string, KeptDetail>(),
    /** What the next terminal begins with. */
    begins: {} as Partial<TalkView>,
  };
  let reader: TalkReader | null = null;
  let turns = 0;
  const wire: TalkWire = {
    open: async (opening) => {
      did.opened.push(opening);
      did.order.push('open');
      const answer = next.open ?? { kind: 'opened', terminal: `terminal-${did.opened.length}` };
      next.open = null;
      return answer;
    },
    read: (_terminal, reads) => {
      reader = reads;
      reads.onSnapshot(talkOf({ hears: 'not-yet', ...next.begins }));
      return () => {
        if (reader === reads) reader = null;
      };
    },
    send: async ({ terminal, id, text }) => {
      did.sent.push({ terminal, id, text });
      return next.send;
    },
    stop: async (terminal) => {
      did.stopped.push(terminal);
      did.order.push('stop');
      return { kind: 'done' };
    },
    answer: async (ask, answer, by) => {
      did.answers.push({ ask, answer, by });
      did.order.push(`answer:${answer.kind}`);
      return next.answer;
    },
    step: async (_terminal, step) => next.step.get(step) ?? 'unread',
    end: async (terminal) => {
      did.ended.push(terminal);
      did.order.push('end');
    },
  };
  const tell = (...changes: TalkChange[]) => changes.forEach((change) => reader?.onChange(change));
  const add = (id: string, body: LineBody) => tell({ kind: 'added', before: null, line: lineOf(id, body) });
  const turn = (ended: Ended | null) => turnOf(`turn-${turns}`, { startedAt: momentAt(turns * 60), ended });
  return {
    wire, did, next, tell, add,
    lose: () => reader?.onFailed(),
    snapshot: (talk: Partial<TalkView>) => reader?.onSnapshot(talkOf(talk)),
    /** The message is heard, and its turn begins. */
    begin(text: string, written: 'here' | 'at-the-start' | 'elsewhere' = 'here') {
      turns += 1;
      tell({ kind: 'heard', hears: 'yes', lastHeardAt: null }, { kind: 'turned', turn: turn(null) }, { kind: 'stands', stands: 'works' });
      add(`person-${turns}`, { kind: 'person', text, written });
    },
    finish(ended: Ended = { kind: 'whole' }) {
      tell({ kind: 'turned', turn: turn(ended) }, { kind: 'stands', stands: ended.kind === 'failed' ? 'failed' : ended.kind === 'stopped' ? 'stopped' : 'answered' });
    },
    ask: (id: string, what: Wanted, patch: Partial<OpenAsk> = {}) => tell({ kind: 'asked', ask: askOf(id, what, patch) }, { kind: 'stands', stands: 'asks' }),
    answersTo: (id: string) => did.answers.filter(({ ask }) => ask === id).map(({ answer, by }) => ({ kind: answer.kind, by })),
  };
}

export type StandinTalk = ReturnType<typeof standinTalk>;
