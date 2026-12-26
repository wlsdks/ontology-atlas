import type { AnswerBecame, SendBecame, TalkOpened, TalkOpening, TalkReader, TalkWire } from '@/features/acp-session/model/talk/talk-contract';
import type { Ended, GivenAnswer, KeptDetail, LineBody, OpenAsk, TalkChange, TalkLine, TalkView, TurnLimit, TurnUndo, Wanted, Written } from '@/shared/contract/task-asks';
import { askOf, lineOf, momentAt, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

/** Claude Code in a terminal, as far as a conversation hears of it: what it is told, and what a test has it do. */
export function standinTalk() {
  const did = {
    opened: [] as TalkOpening[],
    sent: [] as { terminal: string; id: string; text: string; limit: TurnLimit }[],
    held: [] as { terminal: string; limitOfTalk: TurnLimit }[],
    stopped: [] as string[],
    ended: [] as string[],
    answers: [] as { ask: string; answer: GivenAnswer }[],
    /** Everything in the order it came, for what must come before what. */
    order: [] as string[],
  };
  const next = {
    open: null as TalkOpened | Promise<TalkOpened> | null, answer: 'done' as AnswerBecame | Promise<AnswerBecame>, isLostAtOnce: false, isHeld: true, send: { kind: 'entered' } as SendBecame, step: new Map<string, KeptDetail>(),
    /** What the next terminal begins with. */
    begins: {} as Partial<TalkView>,
  };
  let reader: TalkReader | null = null;
  let turns = 0;
  const wire: TalkWire = {
    open: async (opening) => {
      did.opened.push(opening);
      did.order.push('open');
      const answer = next.open ?? { kind: 'opened', terminal: `terminal-${did.opened.length}` } as const;
      next.open = null;
      return answer;
    },
    read: (_terminal, reads) => {
      reader = reads;
      if (next.isLostAtOnce) reads.onFailed();
      else reads.onSnapshot(talkOf({ hears: 'not-yet', ...next.begins }));
      return () => {
        if (reader === reads) reader = null;
      };
    },
    send: async ({ terminal, id, text, limit }) => {
      did.sent.push({ terminal, id, text, limit });
      return next.send;
    },
    hold: async (terminal, limitOfTalk) => {
      did.held.push({ terminal, limitOfTalk });
      return next.isHeld;
    },
    stop: async (terminal) => {
      did.stopped.push(terminal);
      did.order.push('stop');
      return { kind: 'done' };
    },
    answer: async (ask, answer) => {
      did.answers.push({ ask, answer });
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
  let waits: TalkLine[] = [];
  let said = 0;
  const now = () => `turn-${turns}`;
  const turn = (ended: Ended | null) => turnOf(now(), { startedAt: momentAt(turns * 60), ended });
  const add = (id: string, body: LineBody, of: string | null = now()) => tell({ kind: 'added', before: null, line: lineOf(id, body, of) });
  const works = () => {
    turns += 1;
    tell({ kind: 'heard', hears: 'yes', lastHeardAt: null }, { kind: 'turned', turn: turn(null) }, { kind: 'stands', stands: 'works' });
  };
  const person = (text: string, written: Written, of: string | null) => {
    said += 1;
    const line = lineOf(`person-${said}`, { kind: 'person', text, written }, of);
    tell({ kind: 'added', before: null, line });
    return line;
  };
  /** Everything that waits is of the turn that runs now, as Rust says it: line by line, after that turn began. */
  const takeUp = () => {
    const taken = waits;
    waits = [];
    for (const line of taken) tell({ kind: 'became', line: { ...line, turn: now() } });
  };
  return {
    wire, did, next, tell, add,
    lose: () => reader?.onFailed(),
    snapshot: (talk: Partial<TalkView>) => reader?.onSnapshot(talkOf(talk)),
    /** What Atlas says of the undo of the turn that runs. */
    undo: (undo: TurnUndo) => tell({ kind: 'turned', turn: { ...turn(null), undo } }),
    /** A message at rest: its turn begins, and then its line comes, which is of that turn. */
    begin(text: string, written: Written = 'here') {
      works();
      person(text, written, now());
    },
    /** A message while a turn runs: its line comes at once and is of none. */
    waits(text: string, written: Written = 'here') {
      waits.push(person(text, written, null));
    },
    /** The turn that runs takes up what waits. */
    takeUp,
    /** A turn that nobody asked for now, or one that begins with what waits. */
    goOn() {
      works();
      takeUp();
    },
    finish(ended: Ended = { kind: 'whole' }) {
      tell({ kind: 'turned', turn: turn(ended) }, { kind: 'stands', stands: ended.kind === 'failed' ? 'failed' : ended.kind === 'stopped' ? 'stopped' : 'answered' });
    },
    ask: (id: string, what: Wanted, patch: Partial<OpenAsk> = {}) => tell({ kind: 'asked', ask: askOf(id, what, patch) }, { kind: 'stands', stands: 'asks' }),
    answersTo: (id: string) => did.answers.filter(({ ask }) => ask === id).map(({ answer }) => answer.kind),
  };
}

export type StandinTalk = ReturnType<typeof standinTalk>;
