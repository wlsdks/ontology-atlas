import type { AnswerBecame, SendBecame, TalkOpened, TalkOpening, TalkReader, TalkWire } from '@/features/agent-talk/model/talk/talk-contract';
import type { AnsweringAccount, EarlierLines, Ended, GivenAnswer, KeptDetail, LeftRunning, LineBody, ListedTalk, OpenAsk, TalkChange, TalkHeld, TalkLine, TalkCommand, TalkModelsOffered, TalkView, TurnLimit, TurnUndo, Wanted, Written, WrittenBy } from '@/shared/contract/task-asks';
import { askOf, lineOf, momentAt, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

const listedAs = (id: string, words: string): ListedTalk =>
  ({ id, program: 'claude-code', terminal: null, runs: false, words, panel: { kind: 'of-the-folder' }, keepsAsking: false, startedAt: momentAt(0), lastAt: momentAt(1), goesOn: 'may-go-on', plans: null, isKept: true });

/** An agent's program in a terminal, as far as a conversation hears of it: what it is told, and what a test has it do. */
export function standinTalk() {
  const did = {
    opened: [] as TalkOpening[],
    sent: [] as { terminal: string; id: string; text: string; limit: TurnLimit; handFor: WrittenBy | null }[],
    held: [] as { terminal: string; limitOfTalk: TurnLimit; keepsAsking: boolean }[],
    stopped: [] as string[],
    shown: [] as string[],
    ended: [] as string[],
    answers: [] as { ask: string; answer: GivenAnswer }[],
    /** Everything in the order it came, for what must come before what. */
    order: [] as string[],
  };
  const next = {
    open: null as TalkOpened | Promise<TalkOpened> | null, answer: 'done' as AnswerBecame | Promise<AnswerBecame>, isLostAtOnce: false, isListWhole: true, before: new Map<string, EarlierLines>(), isHeld: { kind: 'now' } as TalkHeld | 'not-held' | Promise<TalkHeld | 'not-held'>, limit: 'follows' as TurnLimit, send: { kind: 'entered' } as SendBecame | Promise<SendBecame>, step: new Map<string, KeptDetail>(),
    leftRunning: { kind: 'nothing' } as LeftRunning,
    models: 'not-told' as TalkModelsOffered | 'not-told',
    /** The person's own, as Claude Code wrote them down. */
    commands: [] as TalkCommand[],
    /** What Rust finds for what is typed behind an `@`. */
    files: (_typed: string): string[] | Promise<string[]> => [],
    /** Who answers in the conversation, or in one that would begin now. */
    account: (_opened: string | null): AnsweringAccount | null => null,
    /** Holds back what a conversation of before says until it is let go. */
    show: null as Promise<void> | null,
    /** What the next terminal begins with. */
    begins: {} as Partial<TalkView>,
  };
  /** The conversations of the folder, as Atlas lists them. */
  const kept = new Map<string, ListedTalk & { shows: Partial<TalkView> }>();
  let reader: TalkReader | null = null;
  let turns = 0;
  const wire: TalkWire = {
    open: async (opening) => {
      did.opened.push(opening);
      did.order.push('open');
      const answer = next.open ?? { kind: 'opened', terminal: `terminal-${did.opened.length}`, fixCommands: null, hand: { kind: 'none' }, standsIn: null } as const;
      next.open = null;
      const opened = await answer;
      if (opened.kind === 'opened' && opening.conversation.kind === 'new') {
        kept.set(opening.id, { ...listedAs(opening.id, opening.message ?? ''), program: opening.program, terminal: opened.terminal, panel: opening.panel, keepsAsking: opening.keepsAsking, shows: next.begins });
      }
      return opened;
    },
    read: (terminal, reads) => {
      reader = reads;
      const shown = [...kept.values()].find((talk) => talk.terminal === terminal);
      if (next.isLostAtOnce) reads.onFailed();
      else reads.onSnapshot(talkOf({ hears: 'not-yet', ...(shown?.shows ?? next.begins) }));
      return () => {
        if (reader === reads) reader = null;
      };
    },
    send: async ({ terminal, id, text, limit, handFor }) => {
      did.sent.push({ terminal, id, text, limit, handFor });
      return next.send;
    },
    hold: async (terminal, limitOfTalk, keepsAsking) => {
      did.held.push({ terminal, limitOfTalk, keepsAsking });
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
    models: async () => next.models,
    commands: async () => next.commands,
    files: async (_of, typed) => next.files(typed),
    account: async (_of, opened) => next.account(opened),
    leftRunning: async () => next.leftRunning,
    step: async (_terminal, step) => next.step.get(step) ?? 'unread',
    end: async (terminal) => {
      did.ended.push(terminal);
      did.order.push('end');
      for (const [id, talk] of kept) if (talk.terminal === terminal) kept.set(id, { ...talk, shows: { ...talk.shows, stands: 'ended' } });
    },
    // One in which nobody said a word is on no list.
    list: async () => ({ talks: [...kept.values()].filter(({ words }) => words !== '').map(({ shows, ...talk }) => ({ ...talk, runs: talk.terminal !== null && shows.stands !== 'ended' })), isWhole: next.isListWhole }),
    show: async (_of, _panel, id) => {
      did.shown.push(id);
      await next.show;
      const talk = kept.get(id);
      if (!talk) return 'lost';
      const terminal = talk.terminal ?? `earlier-${id}`;
      kept.set(id, { ...talk, terminal });
      return { terminal, limit: next.limit };
    },
    before: async (_terminal, line) => next.before.get(line) ?? 'lost',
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
    const line = lineOf(`person-${said}`, { kind: 'person', text, added: null, written }, of);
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
    /** A conversation of before, of which `shows` is what is told once somebody looks. */
    keep: (id: string, shows: Partial<TalkView>, listed: Partial<ListedTalk> = {}) =>
      void kept.set(id, { ...listedAs(id, 'Earlier words'), ...listed, shows: { hears: 'yes', stands: 'ended', ...shows } }),
    /** What Atlas lists of one it already has. */
    relist: (id: string, listed: Partial<ListedTalk>) => void kept.set(id, { ...kept.get(id)!, ...listed }),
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
