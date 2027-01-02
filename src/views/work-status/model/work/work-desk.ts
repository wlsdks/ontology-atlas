import { agentTerminalOf, hasEnded, runsAgent, type AgentDoing } from '@/widgets/work-monitor';
import type { LostLine, StartedTask, StartedWorkLink, StartedWorkRefusal, TaskTerminal, TerminalSize, Told } from '@/shared/lib/started-work/started-work-link';

import { cross, onlyOpen, openTask, putOn, settled, showing, showTab, swap, without as withoutTask, type Side, type SideItem, type Sides } from './side-by-side';
import { createOffTheList, type OffListParts, type OffListState } from './off-the-list';
import { without } from './set-without';
import type { KeptStart } from './kept-start';
import { boxOf, createStartBoxes, emptyStartBox, NEW_TASK, type BoxesParts, type BoxesState } from './start-boxes';
import { plainTerminalsOf, shownPlainOf, SIZE_BEFORE_SHOWN, stageTerminalOf } from './task-terminals';

/** What the desk needs of a terminal's page side; the widget's own is one. */
export interface DeskTerminal {
  readonly library: { readonly cols: number; readonly rows: number };
  focus(): void;
  close(): void;
  /** Hears of each Enter in the event that sends it to the program. */
  onEnter(listener: () => void): unknown;
  readonly status: () => { readonly hasEnded: boolean };
  onStatus(listener: () => void): unknown;
}

export interface DeskParts<Shown extends DeskTerminal> extends Pick<BoxesParts, 'newId' | 'asksReport' | 'writesTicket' | 'onAnswered'>, Pick<OffListParts, 'folders' | 'now'> {
  link: StartedWorkLink;
  open: (terminal: string) => Shown;
  /** Ends the terminal's programs. */
  end: (terminal: string) => Promise<void>;
  /** Whether a program runs in the terminal beside the shell itself; `null` where the system does not say. */
  runsProgram: (terminal: string) => Promise<boolean | null>;
  /** The task is off the list for good, and what else was kept for it can go. */
  onForgotten?: (task: string) => void;
  /** What was written for a new task before the app ended. */
  written?: KeptStart | null;
}

/** The list's order, and the repository it was read for. */
export interface ListLook {
  order: readonly string[];
  root: string;
}

export interface DeskState extends BoxesState, OffListState, Sides {
  /** `null` until the first answer. */
  tasks: readonly StartedTask[] | null;
  /** The task whose terminals are shown, the box for a new one, or `null` before anything was opened. */
  open: string | null;
  /** Whether something was opened since the person came to the screen. */
  isPlaced: boolean;
  /** Terminals in which the person pressed Enter, so the first question there was answered. */
  answered: ReadonlySet<string>;
  /** When Enter last went to the program, by terminal: from then on what was known of its agent is old. */
  enterAtMs: Readonly<Record<string, number>>;
  /** Agent terminals whose session Claude Code's own list has named. */
  begun: ReadonlySet<string>;
  /** Terminals whose end the person has had in sight. */
  seenEnds: ReadonlySet<string>;
  /** Agent terminals in whose conversation an answer was seen. */
  answeredBack: ReadonlySet<string>;
  /**
   * Agent terminals Continue opened that were given nothing to do yet. The answer before may have been cut
   * short, which nothing says, so such an agent is not said to have finished.
   */
  reopened: ReadonlySet<string>;
  /** Agent terminals that Continue opened, each going on with the conversation before it. */
  continued: ReadonlySet<string>;
  /** When this page first saw a task's agent gone, by task. */
  endedAtMs: Readonly<Record<string, number>>;
  /** Since when a task's agent is seen starting, by task. */
  startingSinceMs: Readonly<Record<string, number>>;
  /** Tasks the person ended while they were being started, until the list says they are over. */
  stopping: ReadonlySet<string>;
  /** Programs that outlived their task's End, by task. */
  stillRun: Readonly<Record<string, number>>;
  /** Why the last press on a task did nothing. */
  refusal: { task: string; why: StartedWorkRefusal } | null;
  /** Kept tasks of an earlier run that could not be read, so the list lacks them. */
  lost: readonly LostLine[];
  /** The person pressed to clear the damaged ones, and at least one stayed. */
  isLostKeptOn: boolean;
}

const isSame = (one: Readonly<Record<string, number>>, other: Readonly<Record<string, number>>) =>
  Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([key, value]) => other[key] === value);

/** Rust could write no note of the task, so the next run of Atlas does not list it. Where its folder is lost, that says more. */
export const isLeftOut = ({ phase, place, isKept }: StartedTask): boolean => phase.is === 'ready' && !isKept && (place === null || place.is === 'there');

/** What would go with the app: every terminal, every sentence of a listed task that no agent was given, and every task it could not keep. What is written for a new one is kept (`kept-start.ts`), and told as well while it starts: it may be a task's by then. */
export function endsWithAtlas({ tasks, boxes, takenOffAtMs }: DeskState): { terminals: number; agents: number; holdsWords: boolean; notKept: number } {
  const listed = tasks ?? [];
  const terminals = listed.flatMap((task) => task.terminals);
  return {
    terminals: terminals.filter(({ isRunning }) => isRunning).length,
    agents: terminals.filter(runsAgent).length,
    notKept: listed.filter((task) => isLeftOut(task) && takenOffAtMs[task.id] === undefined).length,
    holdsWords: Object.entries(boxes).some(([key, { text, isStarting }]) => (key !== NEW_TASK || isStarting) && text.trim() !== '') || listed.some((task) => task.unsent !== null || task.holdsMessage || task.phase.is === 'making'),
  };
}

/**
 * The started tasks and their terminals as this page holds them. It lives beside the page, so leaving the
 * screen ends and forgets nothing: every listed terminal stays open and read, shown or not.
 */
export function createWorkDesk<Shown extends DeskTerminal>({ link, open, end, runsProgram, now, newId, asksReport, writesTicket, folders, onForgotten, onAnswered, written }: DeskParts<Shown>) {
  let state: DeskState = { tasks: null, open: null, isPlaced: false, shown: {}, slot: 0, beside: null, answered: new Set(), enterAtMs: {}, seenEnds: new Set(), begun: new Set(), answeredBack: new Set(), reopened: new Set(), continued: new Set(), endedAtMs: {}, startingSinceMs: {}, boxes: { [NEW_TASK]: { ...emptyStartBox(newId()), ...written } }, stopping: new Set(), takenOffAtMs: {}, removed: {}, going: new Set(), notDeleted: new Set(), removing: new Set(), stillRun: {}, refusal: null, lost: [], isLostKeptOn: false };
  const listeners = new Set<() => void>();
  const terminals = new Map<string, Shown>();
  let lastLook: ListLook | null = null;
  /** The rows as the person sees them: under their projects, in the order they chose. */
  let seenRows: readonly string[] = [];
  /** The terminal the person last typed in, until something else on the screen has the focus. */
  let focused: string | null = null;
  /** Terminals Claude Code left that were closed; Rust lists them on, with what they last showed. */
  const closed = new Set<string>();
  const tidied = new Set<string>();
  const numbers = new Map<string, number>();
  let asked = 0;
  /**
   * Tasks whose Continue was pressed, until a list asked after its answer (this number) is taken: the button
   * stands that long, and a second press on it would be refused for the agent the first one opened.
   */
  const continuing = new Map<string, number>();

  const sidesOf = ({ open, shown, slot, beside }: DeskState): Sides => ({ open, shown, slot, beside });
  /** One of the desk's parts names only the task that opens; where it opens follows what stands in the middle. */
  const opening = <Next extends { open?: string | null }>(next: Next): Partial<DeskState> => (next.open ? { ...next, ...openTask(sidesOf(state), next.open) } : next);

  function set(next: Partial<DeskState>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  function terminal(id: string): Shown {
    const held = terminals.get(id);
    if (held) return held;
    const opened = open(id);
    terminals.set(id, opened);
    opened.onEnter(() => enterPressed(id));
    // Nobody may be looking at the list when a program ends, and what still runs keeps the page.
    opened.onStatus(() => {
      if (opened.status().hasEnded) void refresh();
    });
    return opened;
  }

  function enterPressed(id: string) {
    const answered = state.answered.has(id) ? state.answered : new Set(state.answered).add(id);
    set({ answered, reopened: without(state.reopened, id), enterAtMs: { ...state.enterAtMs, [id]: now() } });
  }

  function take(told: readonly StartedTask[]) {
    const isClosed = ({ id }: TaskTerminal) => closed.has(id);
    const tasks = closed.size === 0 ? told : told.map((task) => (task.terminals.some(isClosed) ? { ...task, terminals: task.terminals.filter((terminal) => !isClosed(terminal)) } : task));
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
    const isMaking = (id: string) => tasks.some((task) => task.id === id && task.phase.is === 'making');
    const isListed = ([id]: [string, unknown]) => tasks.some((task) => task.id === id);
    set({
      tasks,
      endedAtMs,
      stopping: new Set([...state.stopping].filter(isMaking)),
      takenOffAtMs: Object.fromEntries(Object.entries(state.takenOffAtMs).filter(isListed)),
      removed: Object.fromEntries(Object.entries(state.removed).filter(([id]) => tasks.some((task) => task.id === id))),
      stillRun: Object.fromEntries(Object.entries(state.stillRun).filter(isListed)),
      ...settled(sidesOf(state), tasks),
    });
  }

  /** Whether its answer was taken: one that a later question overtook says what was, not what is. */
  async function refresh(): Promise<boolean> {
    const turn = (asked += 1);
    const told = await link.list();
    if (turn !== asked) return false;
    for (const [id, answeredAt] of continuing) if (turn > answeredAt) continuing.delete(id);
    if (told.is === 'done') take(told.value);
    // Another system has no task, which is known, and not still being asked.
    else if (told.why.is === 'notSupportedHere' && state.tasks === null) take([]);
    return true;
  }

  async function readLost() {
    const told = await link.lost();
    if (told.is === 'done' && (told.value.length > 0 || state.lost.length > 0)) set({ lost: told.value });
  }

  /** The task under `id` in the list, or the one over it: where the eye is once its row is gone. */
  function besideInList(id: string): string {
    const order = seenRows.includes(id) ? seenRows : (lastLook?.order ?? []);
    const at = order.indexOf(id);
    const listed = new Set(state.tasks?.map((task) => task.id).filter((task) => task !== id && state.takenOffAtMs[task] === undefined));
    return [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()].find((key) => listed.has(key)) ?? NEW_TASK;
  }

  async function closeTerminal(id: string) {
    const terminal = state.tasks?.flatMap((task) => task.terminals).find((listed) => listed.id === id);
    // Read before it ends: once Rust has heard the exit it lists the terminal no more, and its place is lost.
    const beside = besideOf(id);
    if (terminal?.isRunning !== false) await end(id).catch(async (problem: unknown) => { await refresh(); throw problem; });
    if (terminal?.kind === 'claude') closed.add(id);
    const task = state.tasks?.find((listed) => state.shown[listed.id] === id);
    if (task) showTerminal(task.id, beside);
    await refresh();
  }

  /** The tab before this one, else the one after it; `null` is the agent's, once there is no other terminal. */
  function besideOf(id: string): string | null {
    const task = state.tasks?.find((listed) => listed.terminals.some((terminal) => terminal.id === id));
    const plain = task ? plainTerminalsOf(task) : [];
    const at = plain.findIndex((terminal) => terminal.id === id);
    return (plain[at - 1] ?? plain[at + 1])?.id ?? null;
  }

  /**
   * Continue opens Claude Code in a terminal of its own, so what it left before is closed once an answer
   * stands in the conversation: before that Atlas may not know yet that it was not found. One in whose shell the
   * person went on stays, and so does the last one where the conversation was not found: it shows what was said.
   */
  async function tidy(task: StartedTask) {
    const now = agentTerminalOf(task);
    if (!now || !runsAgent(now) || !state.answeredBack.has(now.id)) return;
    const left = task.terminals.filter((terminal) => terminal.kind === 'claude' && terminal !== now && !runsAgent(terminal));
    for (const { id } of task.conversationNotFound ? left.slice(0, -1) : left) {
      if (tidied.has(id) || state.shown[task.id] === id) continue;
      tidied.add(id);
      if (await runsNothing([id])) await closeTerminal(id);
    }
  }

  const sizeOf = (stoodThere: TaskTerminal | null | undefined): TerminalSize => {
    if (!stoodThere) return SIZE_BEFORE_SHOWN;
    const { cols, rows } = terminal(stoodThere.id).library;
    return { cols, rows };
  };

  /** Presses Continue of a task. A second press before the list tells of the agent is for the same one. */
  async function pressContinue(id: string, message: string, size: TerminalSize, withTheFoldersRules?: true): Promise<Told<string>> {
    continuing.set(id, Infinity);
    try {
      return await link.continueTask(id, message, size, withTheFoldersRules);
    } finally {
      continuing.set(id, asked);
    }
  }

  /** What is held of an agent that Continue just opened in `terminal`. */
  const wentOn = (task: StartedTask | undefined, message: string, terminal: string): Partial<DeskState> => {
    // One that still holds the first message goes to work on it by itself, and one never begun is not opened again.
    const isReopened = message.trim() === '' && task?.holdsMessage === false && task.fromEarlierRun !== 'noAgentOpened';
    return { continued: new Set(state.continued).add(terminal), ...(isReopened ? { reopened: new Set(state.reopened).add(terminal) } : null) };
  };

  /** Opens one more terminal of a task and gives it the typing focus: the person pressed for it. */
  async function openAnother(task: string, stoodThere: TaskTerminal | null | undefined, ask: (task: string, size: TerminalSize) => Promise<Told<string>>, shows: (id: string) => Partial<DeskState> = () => ({})): Promise<string | null> {
    const told = await ask(task, sizeOf(stoodThere));
    if (told.is === 'refused') {
      // The person ended it themselves.
      set({ refusal: told.why.is === 'ended' ? null : { task, why: told.why } });
    } else {
      set({ refusal: null, ...shows(told.value) });
      if (state.open === task) terminal(told.value).focus();
    }
    await refresh();
    return told.is === 'done' ? told.value : null;
  }

  /** With what the person says next, where they say something. The terminal its agent opened in, `null` where none did. */
  async function continueTask(id: string, message = '', withTheFoldersRules?: true): Promise<string | null> {
    if (continuing.has(id)) return null;
    const task = taskOf(id);
    const ask = (task: string, size: TerminalSize) => pressContinue(task, message, size, withTheFoldersRules);
    return openAnother(id, task && agentTerminalOf(task), ask, (opened) => ({ ...showTab(sidesOf(state), { task: id, tab: null }), ...wentOn(task, message, opened) }));
  }

  /**
   * Goes on with a task as one of several. The person is elsewhere, so it takes no focus and shows nothing by
   * itself: why it did not open is in the answer. `null` while its own Continue is under way.
   */
  async function continueAmongOthers(id: string, message: string): Promise<Told<string> | null> {
    if (continuing.has(id)) return null;
    const task = taskOf(id);
    const told = await pressContinue(id, message, sizeOf(task && agentTerminalOf(task)));
    if (told.is === 'done') set(wentOn(task, message, told.value));
    await refresh();
    return told;
  }

  /** `null` for the tab of the agent. */
  function showTerminal(task: string, id: string | null) {
    set(showTab(sidesOf(state), { task, tab: id }));
  }

  const taskOf = (id: string) => state.tasks?.find((task) => task.id === id);
  const read = () => state;
  const { editBox, previewBox, startBox, emptyBox, setStartAside } = createStartBoxes({ link, read, set: (next) => set(opening(next)), taskOf, refresh, newId, asksReport, writesTicket, onAnswered });
  const { takeOff, putBack, removeTask, forget } = createOffTheList({
    link,
    folders,
    now,
    read,
    set,
    taskOf,
    refresh,
    endTask,
    opens: (id) => openTask(sidesOf(state), id),
    leaves: (id) => withoutTask(sidesOf(state), id, besideInList(id)),
    onForgotten(id) {
      emptyBox(id);
      onForgotten?.(id);
    },
  });

  async function endTask(id: string) {
    const told = await link.end(id);
    if (told.is === 'refused') set({ refusal: { task: id, why: told.why } });
    else if (told.value.is === 'stopping') set({ stopping: new Set(state.stopping).add(id), refusal: null });
    else set({ refusal: null, stillRun: { ...state.stillRun, [id]: told.value.stillRun ?? 0 } });
    // What follows an end needs the list as it is now, also where Monitor's clock asked again meanwhile.
    while (!(await refresh()));
  }

  /** What End would cut off; `null` where nothing runs, so nothing needs to be asked. */
  async function stoppedByEnding(task: StartedTask): Promise<'agent' | 'programs' | 'both' | null> {
    const others = task.terminals.filter((terminal) => terminal.isRunning && !runsAgent(terminal)).map(({ id }) => id);
    const endsPrograms = others.length > 0 && !(await runsNothing(others));
    if (task.terminals.some(runsAgent)) return endsPrograms ? 'both' : 'agent';
    return endsPrograms ? 'programs' : null;
  }

  /** Whether the terminals can end without a question: nothing but their shells is known to run in them. */
  async function runsNothing(ids: readonly string[]): Promise<boolean> {
    try {
      return (await Promise.all(ids.map(runsProgram))).every((runs) => runs === false);
    } catch {
      return false;
    }
  }

  return {
    editBox,
    previewBox,
    startBox,
    runsNothing,
    stoppedByEnding,
    endTask,
    takeOff,
    putBack,
    removeTask,
    forget,
    /** Answers with why the name was not taken. The list says it as Rust kept it, without its secrets. */
    async rename(id: string, name: string): Promise<StartedWorkRefusal | null> {
      const told = await link.rename(id, name);
      await refresh();
      return told.is === 'refused' ? told.why : null;
    },
    readLost,
    /** Removes the notes that cannot be read. One a newer Atlas wrote is that Atlas's to read. */
    async clearLost() {
      const damaged = state.lost.flatMap(({ id, why }) => (why === 'damaged' && id !== null ? [id] : []));
      const told = await Promise.all(damaged.map((id) => link.takeOff(id)));
      set({ isLostKeptOn: told.some(({ is }) => is === 'refused') });
      await readLost();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read,
    refresh,
    terminal,
    openTask(open: string) {
      if (open === NEW_TASK) setStartAside();
      // Why this very task could not be changed is what the person opens it to read.
      if (open !== state.open) set({ ...openTask(sidesOf(state), open), isPlaced: true, refusal: state.refusal?.task === open ? state.refusal : null });
      else if (!state.isPlaced) set({ isPlaced: true });
    },
    /** Goes over to the other side with the keyboard. */
    cross: () => set(cross(sidesOf(state))),
    swap: () => set(swap(sidesOf(state))),
    /** The side with the keyboard fills the middle; the other goes on in its row. */
    standAlone: () => set(onlyOpen(sidesOf(state))),
    putOn: (side: Side, item: SideItem) => set(putOn(sidesOf(state), side, item)),
    /** Opens one more terminal of a task on `side`, which gets no focus there. */
    async openTerminalOn(side: Side, task: string): Promise<void> {
      const listed = taskOf(task);
      const stood = state;
      const told = await link.openTerminal(task, sizeOf(listed && stageTerminalOf(listed)));
      if (told.is === 'refused') set({ refusal: { task, why: told.why } });
      await refresh();
      // Where the person went on to other work meanwhile, it waits among the tabs of its task.
      if (told.is === 'done' && state.open === stood.open && state.beside?.task === stood.beside?.task) set(putOn(sidesOf(state), side, { task, tab: told.value }));
    },
    /** The screen is left; coming back settles anew what opens. */
    leave: () => set({ isPlaced: false }),
    showTerminal,
    keepFocus(terminal: string | null) {
      focused = terminal;
    },
    focused: () => focused,
    openTerminal(task: string) {
      const listed = taskOf(task);
      return openAnother(task, listed && (shownPlainOf(listed, state.shown) ?? stageTerminalOf(listed)), link.openTerminal, (id) => ({ shown: showing(state.shown, { task, tab: id }) }));
    },
    continueTask,
    continueAmongOthers,
    closeTerminal,
    async tidyTabs() {
      for (const task of state.tasks ?? []) await tidy(task);
    },
    /** An answer was seen in the conversation of `terminal`, so it has gone on. */
    sawAnswer(terminal: string) {
      if (!state.answeredBack.has(terminal)) set({ answeredBack: new Set(state.answeredBack).add(terminal) });
    },
    /** What each task's agent does at one look of Monitor. */
    sawAgents(doing: ReadonlyMap<string, AgentDoing>) {
      const atMs = now();
      const startingSinceMs: Record<string, number> = {};
      const begun = new Set(state.begun);
      let { reopened } = state;
      for (const [id, does] of doing) {
        const task = state.tasks?.find((listed) => listed.id === id);
        const terminal = task && agentTerminalOf(task);
        if (terminal && (does === 'works' || does === 'rests')) begun.add(terminal.id);
        if (terminal && does === 'works') reopened = without(reopened, terminal.id);
        if (does === 'starts') startingSinceMs[id] = state.startingSinceMs[id] ?? atMs;
      }
      if (isSame(startingSinceMs, state.startingSinceMs) && begun.size === state.begun.size && reopened === state.reopened) return;
      set({ startingSinceMs, begun, reopened });
    },
    /** Something of these terminals was heard, so their first question was answered, whatever Monitor reads. */
    sawBegin(terminals: readonly string[]) {
      if (terminals.some((id) => !state.begun.has(id))) set({ begun: new Set([...state.begun, ...terminals]) });
    },
    sawEnd(id: string) {
      if (!state.seenEnds.has(id)) set({ seenEnds: new Set(state.seenEnds).add(id) });
    },
    /** Which of its task's terminals of one kind it is. */
    numberOf: (terminal: string): number => numbers.get(terminal) ?? 1,
    /** How the list last stood, for coming back before Monitor has read who waits. */
    lastLook: () => lastLook,
    sawRows(order: readonly string[]) {
      seenRows = order;
    },
    keepLook(look: ListLook) {
      const { branch, goesOnWith, model, rules, place } = boxOf(state.boxes, NEW_TASK);
      // A branch was named or chosen for one project, where another may need or have a different one.
      if (lastLook && lastLook.root !== look.root && [branch, goesOnWith, model, rules, place].some((chosen) => chosen !== null)) editBox(NEW_TASK, { branch: null, goesOnWith: null, model: null, rules: null, place: null });
      lastLook = look;
    },
  };
}

export type WorkDesk<Shown extends DeskTerminal> = ReturnType<typeof createWorkDesk<Shown>>;
