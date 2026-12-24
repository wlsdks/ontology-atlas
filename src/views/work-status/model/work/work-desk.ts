import type { StartedTask, StartedWorkLink, StartedWorkRefusal, TaskTerminal, TerminalSize, Told } from '@/shared/lib/started-work/started-work-link';

import type { SessionHue } from '../monitor-view';

/** What the desk needs of a terminal's page side; the widget's own is one. */
export interface DeskTerminal {
  readonly library: { readonly cols: number; readonly rows: number };
  focus(): void;
  close(): void;
}

export interface DeskParts<Shown extends DeskTerminal> {
  link: StartedWorkLink;
  open: (terminal: string) => Shown;
  /** Ends the terminal's programs. */
  end: (terminal: string) => Promise<void>;
  now: () => number;
}

export interface DeskState {
  /** `null` until the first answer. */
  tasks: readonly StartedTask[] | null;
  /** The task whose terminals are shown, the box for a new one, or `null` before anything was opened. */
  open: string | null;
  /** The terminal last shown of each task, by task. */
  shown: Readonly<Record<string, string>>;
  /** Terminals in which the person pressed Enter, so the first question there was answered. */
  answered: ReadonlySet<string>;
  /** When this page first saw a task's agent gone, by task. */
  endedAtMs: Readonly<Record<string, number>>;
  /** Why the last press on a task did nothing. */
  refusal: { task: string; why: StartedWorkRefusal } | null;
}

/** `open` when the box for a new task is shown. */
export const NEW_TASK = 'new';

const SIZE_BEFORE_SHOWN: TerminalSize = { cols: 100, rows: 30 };

export const runsAgent = (terminal: TaskTerminal): boolean =>
  terminal.isRunning && terminal.agent !== null && terminal.agent.is !== 'ended' && terminal.agent.is !== 'notFound';

/** The terminal a task shows: the one last shown while it is listed, else Claude Code's, else the last. */
export function shownTerminalOf(task: StartedTask, shown: DeskState['shown']): TaskTerminal | null {
  const { terminals } = task;
  return terminals.find(({ id }) => id === shown[task.id]) ?? agentTerminalOf(task) ?? terminals.at(-1) ?? null;
}

/** Where the task's agent is answered: the terminal it runs in, else the last it ran in. */
export const agentTerminalOf = ({ terminals }: StartedTask): TaskTerminal | null =>
  terminals.findLast(runsAgent) ?? terminals.findLast(({ kind }) => kind === 'claude') ?? null;

/** The agent was started and none runs any more. */
export const hasEnded = ({ phase, terminals }: StartedTask): boolean => phase.is === 'ready' && !terminals.some(runsAgent);

/**
 * The started tasks and their terminals as this page holds them. It lives beside the page, so leaving the
 * screen ends and forgets nothing: every listed terminal stays open and read, shown or not.
 */
export function createWorkDesk<Shown extends DeskTerminal>({ link, open, end, now }: DeskParts<Shown>) {
  let state: DeskState = { tasks: null, open: null, shown: {}, answered: new Set(), endedAtMs: {}, refusal: null };
  const listeners = new Set<() => void>();
  const terminals = new Map<string, Shown>();
  const hues = new Map<string, SessionHue>();
  const numbers = new Map<string, number>();
  let asked = 0;

  function set(next: Partial<DeskState>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  function terminal(id: string): Shown {
    const held = terminals.get(id);
    if (held) return held;
    const opened = open(id);
    terminals.set(id, opened);
    return opened;
  }

  function take(tasks: readonly StartedTask[]) {
    const listed = new Set(tasks.flatMap((task) => task.terminals.map(({ id }) => id)));
    for (const [id, held] of terminals) {
      if (listed.has(id)) continue;
      held.close();
      terminals.delete(id);
    }
    listed.forEach(terminal);
    // Closing one renames none of the others: a number is given once, past the highest of its kind that is open.
    for (const id of numbers.keys()) if (!listed.has(id)) numbers.delete(id);
    for (const task of tasks) {
      for (const { id, kind } of task.terminals) {
        if (numbers.has(id)) continue;
        const highest = Math.max(0, ...task.terminals.filter((other) => other.kind === kind).map((other) => numbers.get(other.id) ?? 0));
        numbers.set(id, highest + 1);
      }
    }
    const endedAtMs = Object.fromEntries(
      tasks.filter(hasEnded).flatMap(({ id }) => {
        // A task that had already ended at the first answer ended at a time nobody saw.
        const atMs = state.endedAtMs[id] ?? (state.tasks?.some((before) => before.id === id && !hasEnded(before)) ? now() : null);
        return atMs === null ? [] : [[id, atMs]];
      }),
    );
    const isOpenGone = state.open !== NEW_TASK && !tasks.some(({ id }) => id === state.open);
    set({ tasks, endedAtMs, ...(isOpenGone ? { open: null } : null) });
  }

  async function refresh() {
    const turn = (asked += 1);
    const told = await link.list();
    // An answer that a later question overtook says what was, not what is.
    if (turn === asked && told.is === 'done') take(told.value);
  }

  const sizeOf = (task: string): TerminalSize => {
    const listed = state.tasks?.find(({ id }) => id === task);
    const shown = listed && shownTerminalOf(listed, state.shown);
    if (!shown) return SIZE_BEFORE_SHOWN;
    const { cols, rows } = terminal(shown.id).library;
    return { cols, rows };
  };

  /** Opens one more terminal of a task and gives it the typing focus: the person pressed for it. */
  async function openAnother(task: string, ask: (task: string, size: TerminalSize) => Promise<Told<string>>) {
    const told = await ask(task, sizeOf(task));
    if (told.is === 'refused') {
      set({ refusal: { task, why: told.why } });
    } else {
      set({ refusal: null, shown: { ...state.shown, [task]: told.value } });
      if (state.open === task) terminal(told.value).focus();
    }
    await refresh();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => state,
    refresh,
    terminal,
    openTask(open: string) {
      if (open !== state.open) set({ open, refusal: null });
    },
    showTerminal(task: string, id: string) {
      set({ shown: { ...state.shown, [task]: id } });
    },
    openTerminal: (task: string) => openAnother(task, link.openTerminal),
    continueTask: (task: string) => openAnother(task, link.continueTask),
    async closeTerminal(id: string) {
      await end(id).finally(refresh);
    },
    enterPressed(id: string) {
      if (!state.answered.has(id)) set({ answered: new Set(state.answered).add(id) });
    },
    /** Which of its task's terminals of one kind it is. */
    numberOf: (terminal: string): number => numbers.get(terminal) ?? 1,
    /** A task keeps its colour after its session has left Monitor's list. */
    hueOf: (task: string): SessionHue => hues.get(task) ?? null,
    keepHue(task: string, hue: SessionHue) {
      hues.set(task, hue);
    },
  };
}

export type WorkDesk<Shown extends DeskTerminal> = ReturnType<typeof createWorkDesk<Shown>>;
