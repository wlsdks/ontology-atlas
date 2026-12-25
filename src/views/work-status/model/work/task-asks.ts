import type { GivenAnswer, TaskAsk, TaskAsksItem, TaskAsksSnapshot } from '@/shared/contract/task-asks';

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

/** What became of the last request of a task. `elsewhere`: it left without an answer from here, with these words unsent. */
export type Outcome = { ask: TaskAsk; is: Said } | { ask: TaskAsk; is: 'elsewhere'; words: string };

/** `gone`: the request no longer waited, so nothing was sent. `unknown`: nobody can tell. */
export type Sending = 'done' | 'gone' | 'failed' | 'unknown';

export interface TaskAsksState {
  /** The one that came first, first. */
  asks: readonly TaskAsk[];
  /** The answer on its way, or that the last one did not go through. */
  presses: Readonly<Record<string, GivenAnswer['kind'] | 'failed'>>;
  drafts: Readonly<Record<string, Draft>>;
  /** By task, where the person folded the requests or opened them. */
  folded: Readonly<Record<string, boolean>>;
  outcomes: Readonly<Record<string, Outcome>>;
}

export interface TaskAsksParts {
  /** Reads the requests until what it returns is called. */
  read: (reader: { onSnapshot: (snapshot: TaskAsksSnapshot) => void; onItem: (item: TaskAsksItem) => void; onFailed: () => void }) => () => void;
  send: (ask: string, answer: GivenAnswer) => Promise<Sending>;
}

export type TaskAsks = ReturnType<typeof createTaskAsks>;

const without = <Value>(map: Readonly<Record<string, Value>>, key: string): Record<string, Value> => Object.fromEntries(Object.entries(map).filter(([each]) => each !== key));

/** Every word a person wrote for `ask` and nobody was sent. */
export const wordsOf = (draft: Draft): string => [draft.reason, ...Object.values(draft.own)].map((words) => words.trim()).filter(Boolean).join('\n');

const saidOf = (answer: GivenAnswer): Said => (answer.kind === 'allow-once' ? 'allowed' : answer.kind === 'refuse' ? 'denied' : 'sent');

/** The requests of every task's agent, and what the person does with them. One for the page. */
export function createTaskAsks({ read, send }: TaskAsksParts) {
  let state: TaskAsksState = { asks: [], presses: {}, drafts: {}, folded: {}, outcomes: {} };
  const listeners = new Set<() => void>();
  /** Left Rust's list while the answer from here was still under way. */
  const left = new Set<string>();
  let close: (() => void) | null = null;

  const isSending = (id: string) => ![undefined, 'failed'].includes(state.presses[id]);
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
  const leftElsewhere = (ask: TaskAsk) => take(ask, { ask, is: 'elsewhere', words: wordsOf(state.drafts[ask.id] ?? NO_DRAFT) });
  const went = (id: string) => {
    const ask = state.asks.find((one) => one.id === id);
    if (!ask) return;
    // What the press answers says which of the two it was.
    if (isSending(id)) left.add(id);
    else leftElsewhere(ask);
  };
  const came = (ask: TaskAsk) => {
    const isKnown = state.asks.some(({ id }) => id === ask.id);
    const outcome = state.outcomes[ask.task];
    // Words that were not sent stay until the person has them.
    const isKept = outcome?.is === 'elsewhere' && outcome.words !== '';
    if (!isKnown) set({ asks: [...state.asks, ask], outcomes: isKept ? state.outcomes : without(state.outcomes, ask.task) });
  };
  const open = () => read({
    onSnapshot: ({ asks }) => {
      for (const { id } of state.asks) if (!asks.some((ask) => ask.id === id)) went(id);
      asks.forEach(came);
    },
    onItem: (item) => (item.kind === 'came' ? came(item.ask) : went(item.id)),
    onFailed: () => set({ asks: [] }),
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
    fold(task: string, isFolded: boolean) {
      set({ folded: { ...state.folded, [task]: isFolded } });
    },
    /** The person has read what became of the last request. */
    dismiss(task: string) {
      set({ outcomes: without(state.outcomes, task) });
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
      else set({ presses: { ...state.presses, [id]: 'failed' } });
    },
  };
}

/** What a choice sends, or `null` until every question has an answer. */
export function choiceOf(ask: TaskAsk, draft: Draft): GivenAnswer | null {
  if (ask.what.kind !== 'choice') return null;
  const picked = ask.what.questions.map((question, at) => {
    const options = (draft.picks[at] ?? []).toSorted((a, b) => a - b).map((option) => question.options[option]!.label);
    const own = draft.own[at]?.trim();
    return own ? [...options, own] : options;
  });
  return picked.every((each) => each.length > 0) ? { kind: 'choose', picked } : null;
}

/** How many questions of a choice have an answer. */
export const answeredIn = (draft: Draft, questions: number): number => Array.from({ length: questions }, (_, at) => at).filter((at) => draft.picks[at]?.length || draft.own[at]?.trim()).length;

/** The draft after a press on an option: a second one in a single choice takes the place of the first, and of own words. */
export function picking(draft: Draft, at: number, option: number, takesSeveral: boolean): Pick<Draft, 'picks' | 'own'> {
  const now = draft.picks[at] ?? [];
  const picks = takesSeveral ? (now.includes(option) ? now.filter((one) => one !== option) : [...now, option]) : [option];
  return { picks: { ...draft.picks, [at]: picks }, own: takesSeveral ? draft.own : { ...draft.own, [at]: '' } };
}

export function writingOwn(draft: Draft, at: number, words: string, takesSeveral: boolean): Pick<Draft, 'picks' | 'own'> {
  const picks = takesSeveral || !words.trim() ? draft.picks : { ...draft.picks, [at]: [] };
  return { picks, own: { ...draft.own, [at]: words } };
}

/** Longer than Claude Code takes to say in its own list that it asks. */
const LISTED_WITHIN_MS = 10_000;

/**
 * Whether Claude Code went on though the request still waits here: it was answered in a place Atlas does not
 * see, as from another device. `goesOn` is what its list says as of `readAtMs`.
 */
export const isAnsweredUnseen = (ask: TaskAsk, goesOn: boolean, readAtMs: number): boolean => goesOn && ask.askedAt !== null && readAtMs - Date.parse(ask.askedAt) > LISTED_WITHIN_MS;
