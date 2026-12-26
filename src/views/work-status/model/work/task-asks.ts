import type { AgentStanding, GivenAnswer, TaskAsk, TaskAsksItem, TaskAsksSnapshot } from '@/shared/contract/task-asks';

/** What a person has written or picked for one request. It stays through leaving the screen. */
export interface Draft {
  reason: string;
  /** By question, the places of the options picked. */
  picks: Readonly<Record<number, readonly number[]>>;
  /** By question, the person's own words. */
  own: Readonly<Record<number, string>>;
}

export const NO_DRAFT: Draft = { reason: '', picks: {}, own: {} };

/** What a person gave, as the page then says it. */
export type Said = 'allowed' | 'denied' | 'sent';

/** What became of the last request of a task. `elsewhere`: it left without an answer from here. */
export interface Outcome {
  ask: TaskAsk;
  is: Said | 'elsewhere';
}

/** What a person wrote for a request that left before it was sent. */
export interface Unsent {
  ask: TaskAsk;
  words: string;
}

/** `gone`: the request no longer waited, so nothing was sent. `unknown`: nobody can tell. */
export type Sending = 'done' | 'gone' | 'failed' | 'unknown';

export interface TaskAsksState {
  /** The one that came first, first. */
  asks: readonly TaskAsk[];
  /** By terminal, how each agent stands that can be heard. */
  standings: Readonly<Record<string, AgentStanding>>;
  /** The answer on its way, that the last one did not go through, or that nobody can tell. */
  presses: Readonly<Record<string, GivenAnswer['kind'] | 'failed' | 'unknown'>>;
  drafts: Readonly<Record<string, Draft>>;
  /** The tasks whose requests the person folded. */
  folded: Readonly<Record<string, true>>;
  /** By task, the requests the person had shown over the file that was open. */
  shown: Readonly<Record<string, readonly string[]>>;
  outcomes: Readonly<Record<string, Outcome>>;
  /** By task, kept until the person has them. */
  unsent: Readonly<Record<string, Unsent>>;
}

export interface TaskAsksParts {
  /** Reads the requests until what it returns is called. */
  read: (reader: { onSnapshot: (snapshot: TaskAsksSnapshot) => void; onItem: (item: TaskAsksItem) => void; onFailed: () => void }) => () => void;
  send: (ask: string, answer: GivenAnswer) => Promise<Sending>;
}

const without = <Value>(map: Readonly<Record<string, Value>>, key: string): Record<string, Value> => Object.fromEntries(Object.entries(map).filter(([each]) => each !== key));

/** Every word a person wrote for `ask` and nobody was sent. */
export const wordsOf = (draft: Draft): string => [draft.reason, ...Object.values(draft.own)].map((words) => words.trim()).filter(Boolean).join('\n');

const saidOf = (answer: GivenAnswer): Said => (answer.kind === 'allow-once' ? 'allowed' : answer.kind === 'refuse' ? 'denied' : 'sent');

/** The requests of every task's agent, and what the person does with them. One for the page. */
export function createTaskAsks({ read, send }: TaskAsksParts) {
  let state: TaskAsksState = { asks: [], standings: {}, presses: {}, drafts: {}, folded: {}, shown: {}, outcomes: {}, unsent: {} };
  const listeners = new Set<() => void>();
  /** Left Rust's list while the answer from here was still under way. */
  const left = new Set<string>();
  let close: (() => void) | null = null;

  const isSending = (id: string) => ![undefined, 'failed', 'unknown'].includes(state.presses[id]);
  const set = (change: Partial<TaskAsksState>) => {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  };
  const take = (ask: TaskAsk, outcome: Outcome | null) => {
    left.delete(ask.id);
    set({
      asks: state.asks.filter(({ id }) => id !== ask.id),
      presses: without(state.presses, ask.id),
      drafts: without(state.drafts, ask.id),
      outcomes: outcome ? { ...state.outcomes, [ask.task]: outcome } : state.outcomes,
    });
  };
  const leftElsewhere = (ask: TaskAsk) => {
    const words = wordsOf(state.drafts[ask.id] ?? NO_DRAFT);
    if (words) state = { ...state, unsent: { ...state.unsent, [ask.task]: { ask, words } } };
    take(ask, { ask, is: 'elsewhere' });
  };
  const went = (id: string) => {
    const ask = state.asks.find((one) => one.id === id);
    if (!ask) return;
    // What the press answers says which of the two it was.
    if (isSending(id)) left.add(id);
    // The answer from here may be what ended it.
    else if (state.presses[id] === 'unknown') take(ask, null);
    else leftElsewhere(ask);
  };
  const came = (ask: TaskAsk) => {
    if (!state.asks.some(({ id }) => id === ask.id)) set({ asks: [...state.asks, ask], outcomes: without(state.outcomes, ask.task) });
  };
  const open = () => read({
    onSnapshot: ({ asks, standings }) => {
      set({ standings: Object.fromEntries(standings.map((standing) => [standing.terminal, standing])) });
      for (const { id } of state.asks) if (!asks.some((ask) => ask.id === id)) went(id);
      asks.forEach(came);
    },
    onItem: (item) => {
      if (item.kind === 'came') came(item.ask);
      else if (item.kind === 'went') went(item.id);
      else if (item.kind === 'stands') set({ standings: { ...state.standings, [item.standing.terminal]: item.standing } });
      else set({ standings: without(state.standings, item.terminal) });
    },
    onFailed: () => set({ asks: [], standings: {} }),
  });

  return {
    read: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      close ??= open();
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        close?.();
        close = null;
      };
    },
    draft(id: string, change: Partial<Draft>) {
      set({ drafts: { ...state.drafts, [id]: { ...(state.drafts[id] ?? NO_DRAFT), ...change } } });
    },
    fold(task: string) {
      set({ folded: { ...state.folded, [task]: true }, shown: without(state.shown, task) });
    },
    /** Also over an open file, for those that wait now: a later one comes folded there. */
    show(task: string) {
      set({ folded: without(state.folded, task), shown: { ...state.shown, [task]: state.asks.filter((ask) => ask.task === task).map(({ id }) => id) } });
    },
    /** The person opened a file, which the requests make room for. */
    makeRoom(task: string) {
      if (state.shown[task]) set({ shown: without(state.shown, task) });
    },
    /** What became of the last request was said for long enough. */
    dismiss(task: string) {
      set({ outcomes: without(state.outcomes, task) });
    },
    /** The person has read that `ask` left and has the words that were not sent. */
    close(task: string, ask: string) {
      const unseen = state.asks.find(({ id }) => id === ask);
      if (unseen) take(unseen, null);
      set({ outcomes: without(state.outcomes, task), unsent: without(state.unsent, task) });
    },
    /** One answer at a time is under way for one request. */
    async answer(id: string, answer: GivenAnswer) {
      const ask = state.asks.find((one) => one.id === id);
      if (!ask || isSending(id)) return;
      set({ presses: { ...state.presses, [id]: answer.kind } });
      const became = await send(id, answer);
      if (became === 'done') take(ask, { ask, is: saidOf(answer) });
      else if (became === 'gone') leftElsewhere(ask);
      // Nobody can tell whether it arrived, so the page says neither.
      else if (left.has(id)) take(ask, null);
      else set({ presses: { ...state.presses, [id]: became } });
    },
  };
}

/** What a choice sends, or `null` until every question has an answer. */
export function choiceOf(ask: TaskAsk, draft: Draft): GivenAnswer | null {
  if (ask.what.kind !== 'choice') return null;
  const picked = ask.what.questions.map((question, at) => {
    const options = (draft.picks[at] ?? []).toSorted((a, b) => a - b).map((option) => question.options[option]!.label);
    const own = ownIn(draft, at, question.takesSeveral);
    return own ? [...options, own] : options;
  });
  return picked.every((each) => each.length > 0) ? { kind: 'choose', picked } : null;
}

/** The person's own words that count as an answer: beside a picked option of a single choice they only stand there. */
export const ownIn = (draft: Draft, at: number, takesSeveral: boolean): string => (takesSeveral || !draft.picks[at]?.length ? (draft.own[at]?.trim() ?? '') : '');

/** How many questions of a choice have an answer. */
export const answeredIn = (draft: Draft, questions: number): number => Array.from({ length: questions }, (_, at) => at).filter((at) => draft.picks[at]?.length || draft.own[at]?.trim()).length;

/** The draft after a press on an option: a second one in a single choice takes the place of the first. Own words stay written. */
export function picking(draft: Draft, at: number, option: number, takesSeveral: boolean): Pick<Draft, 'picks'> {
  const now = draft.picks[at] ?? [];
  const picks = takesSeveral ? (now.includes(option) ? now.filter((one) => one !== option) : [...now, option]) : [option];
  return { picks: { ...draft.picks, [at]: picks } };
}

export function writingOwn(draft: Draft, at: number, words: string, takesSeveral: boolean): Pick<Draft, 'picks' | 'own'> {
  const picks = takesSeveral || !words.trim() ? draft.picks : { ...draft.picks, [at]: [] };
  return { picks, own: { ...draft.own, [at]: words } };
}

/**
 * Longer than Claude Code's list takes to tell that it asks: Atlas reads the list anew every ten seconds and
 * can tell of an older one meanwhile, and a busy computer adds a few.
 */
const LISTED_WITHIN_MS = 20_000;

/**
 * Whether Claude Code went on though the request still waits here: it was answered in a place Atlas does not
 * see, as from another device. `goesOn` is what its list says as of `readAtMs`.
 */
export const isAnsweredUnseen = (ask: TaskAsk, goesOn: boolean, readAtMs: number): boolean => goesOn && ask.askedAt !== null && readAtMs - Date.parse(ask.askedAt) > LISTED_WITHIN_MS;

/** Whether the requests of a task stand in one row: the person folded them, or a file is open and none was shown over it. */
export const isFoldedNow = (state: TaskAsksState, task: string, asks: readonly TaskAsk[], isFileOpen: boolean): boolean =>
  state.folded[task] === true || (isFileOpen && !asks.some(({ id }) => state.shown[task]?.includes(id)));
