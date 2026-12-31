import type { AccountId } from '@/shared/lib/agent-accounts/agent-accounts-link';
import type { ChosenStart } from '@/shared/contract/new-tasks';
import { sleep } from '@/shared/lib/scheduling/sleep';
import { agentTerminalOf, hasEnded, runsAgent, type AgentDoing } from '@/widgets/work-monitor';
import type { ChosenRules, LostLine, StartedTask, StartedWorkLink, StartedWorkRefusal, StartPreview, PlannedStart, StartRequest, TaskTerminal, TerminalSize, TicketOfStart, Told } from '@/shared/lib/started-work/started-work-link';

import type { StartPlace } from '../../ui/work/start-place';
import { startMessage } from './start-message';
import type { TaskFolders } from './task-folders';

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

export interface DeskParts<Shown extends DeskTerminal> {
  link: StartedWorkLink;
  open: (terminal: string) => Shown;
  /** Ends the terminal's programs. */
  end: (terminal: string) => Promise<void>;
  /** Whether a program runs in the terminal beside the shell itself; `null` where the system does not say. */
  runsProgram: (terminal: string) => Promise<boolean | null>;
  now: () => number;
  newId: () => string;
  /** Whether the box asks each new task for a report, as the person last chose. */
  asksReport: () => boolean;
  /** Whether a task gets its ticket as it starts, as the person last chose. */
  writesTicket: () => boolean;
  /** What stands of a removed task between its press and its end. */
  folders: Pick<TaskFolders, 'tidy' | 'bringBack' | 'letGo'>;
  /** The task is off the list for good, and what else was kept for it can go. */
  onForgotten?: (task: string) => void;
  /** A start was answered, so what tasks use may be another. */
  onAnswered?: () => void;
}

/** The list's order, and the repository it was read for. */
export interface ListLook {
  order: readonly string[];
  root: string;
}

/** `callFailed`: the app itself gave no answer, so it can only be tried again. */
export type Refusal = StartedWorkRefusal | { is: 'callFailed' };

/** What a person writes to start a task. It stays through leaving the screen, and until a row holds the sentence. */
export interface StartBox {
  /** The task it starts: one id for every press in it, and a failed row's own when that row is started again. */
  id: string;
  text: string;
  /** The ticket it was filled from, and whose `repository` holds it. It is taken as long as `text` names it and the task is of `project`. */
  takes: { ticket: string; repository: string; project: string } | null;
  /** The project the person chose for it, by its folder; `null` before they did. */
  project: string | null;
  /** The branch the person typed; `null` takes the one shown. */
  branch: string | null;
  /** Where this task alone begins; `null` takes what the project keeps. */
  startsFrom: ChosenStart | null;
  /** The full name of the branch that is there to go on with; `null` makes a new one. */
  goesOnWith: string | null;
  /** No agent: the text names the branch and is given to nobody. */
  opensTerminalOnly: boolean;
  /** The account of Claude Code for this task alone; `null` takes the one new tasks of the project open on. */
  account: AccountId | null;
  /** The concept of the map it is to change. */
  place: StartPlace | null;
  /** The model for this task alone; `null` leaves it to the person's own settings. */
  model: string | null;
  /** Which rules it reads; `null` takes the usual ones of the model. */
  rules: ChosenRules | null;
  /** What Start would do with `text` and `branch`; the last answer while a newer one is asked for. */
  preview: StartPreview | null;
  /** What a new branch would be called and begin at, also while `preview` is about one that is there or was refused for its folder. */
  newBranch: Pick<PlannedStart, 'branch' | 'from'> | null;
  /** Pressed, and no row shows it yet. */
  isStarting: boolean;
  /** Why the last press started nothing; it goes when the person writes on. */
  refusal: Refusal | null;
}

export interface DeskState {
  /** `null` until the first answer. */
  tasks: readonly StartedTask[] | null;
  /** The task whose terminals are shown, the box for a new one, or `null` before anything was opened. */
  open: string | null;
  /** Whether something was opened since the person came to the screen. */
  isPlaced: boolean;
  /** The plain terminal whose tab is chosen, by task; without one the tab of the agent is. */
  shown: Readonly<Record<string, string>>;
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
  /** The box for a new task by `NEW_TASK`, and by its task each failed row the person changed. */
  boxes: Readonly<Record<string, StartBox>>;
  /** Tasks the person ended while they were being started, until the list says they are over. */
  stopping: ReadonlySet<string>;
  /** When a task was taken off the list, by task. Its kept line went then; Rust forgets the task once it can no longer be put back. */
  takenOffAtMs: Readonly<Record<string, number>>;
  /** Of those, the tasks removed with their worktree: whether the branch goes too once they can no longer be put back. */
  removed: Readonly<Record<string, RemovedTask>>;
  /** Of those off the list, the tasks that nothing puts back any more. */
  going: ReadonlySet<string>;
  /** Tasks that stand on the list again, as the last step of deleting them was refused. */
  notDeleted: ReadonlySet<string>;
  /** Tasks on their way out, whose agent is being ended or whose folder is being cleared. */
  removing: ReadonlySet<string>;
  /** Programs that outlived their task's End, by task. */
  stillRun: Readonly<Record<string, number>>;
  /** Why the last press on a task did nothing. */
  refusal: { task: string; why: StartedWorkRefusal } | null;
  /** Kept tasks of an earlier run that could not be read, so the list lacks them. */
  lost: readonly LostLine[];
  /** The person pressed to clear the damaged ones, and at least one stayed. */
  isLostKeptOn: boolean;
}

/** How a task was deleted: the newest commit of its branch as the person was told of it, or `null` where the branch is not deleted. */
export interface RemovedTask {
  branchTip: string | null;
  leavesBranch: boolean;
}

/** `changed`: more would go by now than the person was told of, so nothing went. */
export type Removal = 'gone' | 'stays' | 'changed';

/** Long enough to read the line that stands in a removed task's place and to change one's mind. */
export const PUT_BACK_WITHIN_MS = 10_000;

/** `open` when the box for a new task is shown. */
export const NEW_TASK = 'new';

const isSame = (one: Readonly<Record<string, number>>, other: Readonly<Record<string, number>>) =>
  Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([key, value]) => other[key] === value);

/** A row appears as soon as Rust has the start; the whole answer comes after the repository's own set-up. */
const ROW_POLL_MS = 150;
export const SIZE_BEFORE_SHOWN: TerminalSize = { cols: 100, rows: 30 };

/**
 * The terminals beside the agent: those the person opened for commands, after any that Claude Code left and
 * a program may still run in.
 */
export function plainTerminalsOf(task: StartedTask): TaskTerminal[] {
  const stage = stageTerminalOf(task);
  const beside = task.terminals.filter((terminal) => terminal !== stage);
  return [...beside.filter(({ kind }) => kind === 'claude'), ...beside.filter(({ kind }) => kind === 'shell')];
}

/** The one of them whose tab is chosen; `null` while the agent's is. */
export const shownPlainOf = (task: StartedTask, shown: DeskState['shown']): TaskTerminal | null => plainTerminalsOf(task).find(({ id }) => id === shown[task.id]) ?? null;

/** The one that stands large beside the list: the agent's, or the person's own first where they asked for a terminal alone. */
export const stageTerminalOf = (task: StartedTask): TaskTerminal | null => agentTerminalOf(task) ?? (task.isWithoutAgent ? (task.terminals[0] ?? null) : null);

/** What an answer about the box was asked for: once one of them is another, it says nothing of the box. */
const ASKED_PARTS = ['id', 'text', 'branch', 'startsFrom', 'project', 'goesOnWith', 'opensTerminalOnly', 'account', 'place'] as const;

/** What a failed task was started with. One with a model and no version had the folder's rules, whatever is usual by now. */
const rulesOf = ({ model, rules }: StartedTask): ChosenRules | null => {
  if (rules) return { kind: 'version', number: rules.version };
  return model === null ? null : { kind: 'folder' };
};

/** The box of a new task, or of a failed one with the sentence it was started with. */
export function boxOf(boxes: DeskState['boxes'], key: string, task?: StartedTask): StartBox {
  return boxes[key] ?? { id: key, text: task?.unsent ?? '', takes: null, project: null, branch: null, startsFrom: null, goesOnWith: null, opensTerminalOnly: false, account: task?.account?.id ?? null, place: null, model: task?.model ?? null, rules: task ? rulesOf(task) : null, preview: null, newBranch: null, isStarting: false, refusal: null };
}

/** The ticket of a task that starts: the one its sentence names, else one with that sentence where the person wants tickets. */
export function ticketOf({ text, takes }: Pick<StartBox, 'text' | 'takes'>, repositoryPath: string, writesTicket: boolean): TicketOfStart | undefined {
  if (takes?.project === repositoryPath && new RegExp(`(?<![\\w-])${takes.ticket}(?!\\d)`).test(text)) return { is: 'taken', number: takes.ticket, repository: takes.repository };
  return writesTicket && text.trim() !== '' ? { is: 'written', asked: text } : undefined;
}

/** Whether something of the task would end with it, so that End has something to do: also the question whose account opens. */
export const isOpen = (task: StartedTask): boolean => task.phase.is === 'making' || task.account?.check?.is === 'running' || task.terminals.some(({ isRunning }) => isRunning);

/** Rust could write no note of the task, so the next run of Atlas does not list it. Where its folder is lost, that says more. */
export const isLeftOut = ({ phase, place, isKept }: StartedTask): boolean => phase.is === 'ready' && !isKept && (place === null || place.is === 'there');

/** What would go with the app: every terminal, every sentence that no agent was given, and every task it could not keep. */
export function endsWithAtlas({ tasks, boxes, takenOffAtMs }: DeskState): { terminals: number; agents: number; holdsWords: boolean; notKept: number } {
  const listed = tasks ?? [];
  const terminals = listed.flatMap((task) => task.terminals);
  return {
    terminals: terminals.filter(({ isRunning }) => isRunning).length,
    agents: terminals.filter(runsAgent).length,
    notKept: listed.filter((task) => isLeftOut(task) && takenOffAtMs[task.id] === undefined).length,
    holdsWords: Object.values(boxes).some(({ text }) => text.trim() !== '') || listed.some((task) => task.unsent !== null || task.holdsMessage || task.phase.is === 'making'),
  };
}

/** Whether a press goes on with its agent. Where the person asked for a terminal alone there is none to go on with. */
export const canGoOn = (task: StartedTask): boolean => hasEnded(task) && task.canContinue && !task.isWithoutAgent;

/**
 * The started tasks and their terminals as this page holds them. It lives beside the page, so leaving the
 * screen ends and forgets nothing: every listed terminal stays open and read, shown or not.
 */
export function createWorkDesk<Shown extends DeskTerminal>({ link, open, end, runsProgram, now, newId, asksReport, writesTicket, folders, onForgotten, onAnswered }: DeskParts<Shown>) {
  let state: DeskState = { tasks: null, open: null, isPlaced: false, shown: {}, answered: new Set(), enterAtMs: {}, seenEnds: new Set(), begun: new Set(), answeredBack: new Set(), reopened: new Set(), continued: new Set(), endedAtMs: {}, startingSinceMs: {}, boxes: { [NEW_TASK]: { ...boxOf({}, ''), id: newId() } }, stopping: new Set(), takenOffAtMs: {}, removed: {}, going: new Set(), notDeleted: new Set(), removing: new Set(), stillRun: {}, refusal: null, lost: [], isLostKeptOn: false };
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
    const isOpenGone = state.open !== NEW_TASK && !tasks.some(({ id }) => id === state.open);
    const isMaking = (id: string) => tasks.some((task) => task.id === id && task.phase.is === 'making');
    const isListed = ([id]: [string, unknown]) => tasks.some((task) => task.id === id);
    set({
      tasks,
      endedAtMs,
      stopping: new Set([...state.stopping].filter(isMaking)),
      takenOffAtMs: Object.fromEntries(Object.entries(state.takenOffAtMs).filter(isListed)),
      removed: Object.fromEntries(Object.entries(state.removed).filter(([id]) => tasks.some((task) => task.id === id))),
      stillRun: Object.fromEntries(Object.entries(state.stillRun).filter(isListed)),
      ...(isOpenGone ? { open: null } : null),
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

  /** One press after another, so a task put back at once does not lose its line to the press before. */
  let moving: Promise<unknown> = Promise.resolve();
  async function move(id: string, ask: (task: string) => Promise<Told<null>>): Promise<Told<null>> {
    const press = () => ask(id);
    // One that failed holds up none after it; its own caller hears of it.
    const turn = moving.then(press, press);
    moving = turn;
    const told = await turn;
    if (told.is === 'refused') {
      const { [id]: _back, ...takenOffAtMs } = state.takenOffAtMs;
      set({ takenOffAtMs, refusal: { task: id, why: told.why } });
    }
    await refresh();
    return told;
  }
  /** A removed task that could not go stands on the list again, and its card says why. */
  async function forgotten(id: string): Promise<boolean> {
    const removed = state.removed[id];
    if (!removed) return (await move(id, link.takeOff)).is === 'done';
    const isGone = await folders.letGo(id, removed.branchTip);
    if (!isGone) set({ ...stands(id), notDeleted: new Set(state.notDeleted).add(id) });
    return isGone;
  }
  /** The task under `id` in the list, or the one over it: where the eye is once its row is gone. */
  function besideInList(id: string): string {
    const order = seenRows.includes(id) ? seenRows : (lastLook?.order ?? []);
    const at = order.indexOf(id);
    const listed = new Set(state.tasks?.map((task) => task.id).filter((task) => task !== id && state.takenOffAtMs[task] === undefined));
    return [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()].find((key) => listed.has(key)) ?? NEW_TASK;
  }
  /** Takes the row off for as long as the way back is open, whichever screen is shown by then. */
  async function takeRowOff(id: string, removed?: RemovedTask) {
    const atMs = now();
    set({ takenOffAtMs: { ...state.takenOffAtMs, [id]: atMs }, ...(removed ? { removed: { ...state.removed, [id]: removed } } : null), ...(state.open === id ? { open: besideInList(id) } : null) });
    await sleep(PUT_BACK_WITHIN_MS);
    if (state.takenOffAtMs[id] === atMs) await forget(id);
  }
  /** The state in which a task that was off the list is on it again. */
  function stands(id: string): Pick<DeskState, 'takenOffAtMs' | 'removed'> {
    const { [id]: _at, ...takenOffAtMs } = state.takenOffAtMs;
    const { [id]: _how, ...removed } = state.removed;
    return { takenOffAtMs, removed };
  }
  /** Rust forgets the task; from here on nothing puts it back. It may refuse, and the task is listed again. */
  async function forget(id: string) {
    if (state.going.has(id)) return;
    set({ going: new Set(state.going).add(id) });
    const isGone = await forgotten(id).finally(() => set({ going: without(state.going, id) }));
    if (!isGone) return;
    emptyBox(id);
    onForgotten?.(id);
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
    continuing.set(id, Infinity);
    const ask = async (task: string, size: TerminalSize) => {
      try {
        return await link.continueTask(task, message, size, withTheFoldersRules);
      } finally {
        continuing.set(id, asked);
      }
    };
    const task = taskOf(id);
    // One that still holds the first message goes to work on it by itself, and one never begun is not opened again.
    const isReopened = message.trim() === '' && task?.holdsMessage === false && task.fromEarlierRun !== 'noAgentOpened';
    const terminal = await openAnother(id, task && agentTerminalOf(task), ask, (opened) => ({ shown: showing(id, null), continued: new Set(state.continued).add(opened) }));
    if (terminal !== null && isReopened) set({ reopened: new Set(state.reopened).add(terminal) });
    return terminal;
  }

  const without = (from: ReadonlySet<string>, gone: string): ReadonlySet<string> => (from.has(gone) ? new Set([...from].filter((id) => id !== gone)) : from);

  const showing = (task: string, id: string | null): DeskState['shown'] => {
    const { [task]: _before, ...others } = state.shown;
    return id === null ? others : { ...others, [task]: id };
  };
  /** `null` for the tab of the agent. */
  function showTerminal(task: string, id: string | null) {
    set({ shown: showing(task, id) });
  }

  const taskOf = (id: string) => state.tasks?.find((task) => task.id === id);

  function editBox(key: string, patch: Partial<StartBox>) {
    set({ boxes: { ...state.boxes, [key]: { ...boxOf(state.boxes, key, taskOf(key)), ...patch } } });
  }

  /** The row holds the sentence from here on, so the box is ready for the next one. */
  function emptyBox(key: string) {
    if (key === NEW_TASK) return editBox(key, { ...boxOf({}, ''), id: newId() });
    const { [key]: _started, ...boxes } = state.boxes;
    set({ boxes });
  }

  /** The box that is being started makes way for an empty one, so the next words are never taken for its own. */
  function setStartAside() {
    const { [NEW_TASK]: starting, ...boxes } = state.boxes;
    if (starting?.isStarting) set({ boxes: { ...boxes, [starting.id]: starting, [NEW_TASK]: { ...boxOf({}, ''), id: newId() } } });
  }

  /** What was refused goes back to the box over the words written since; a row that holds its sentence keeps it. */
  function takeBack({ id, text, takes, project, goesOnWith, opensTerminalOnly, account, place, model, rules }: StartBox, refusal: Refusal | null) {
    emptyBox(id);
    if (taskOf(id)) return;
    const written = boxOf(state.boxes, NEW_TASK).text;
    editBox(NEW_TASK, { id, takes, project, goesOnWith, opensTerminalOnly, account, place, model, rules, text: written.trim() === '' ? text : `${text}\n\n${written}`, refusal });
  }

  const requestOf = ({ text, branch, startsFrom, goesOnWith, opensTerminalOnly, account, place, model, rules }: StartBox, repositoryPath: string): StartRequest => ({
    repositoryPath,
    message: startMessage(text, opensTerminalOnly ? null : place),
    branch: goesOnWith === null ? branch : null,
    asksReport: asksReport() && !opensTerminalOnly,
    startsFrom: startsFrom ?? undefined,
    goesOnWith: goesOnWith ?? undefined,
    opensTerminalOnly: opensTerminalOnly || undefined,
    account: (opensTerminalOnly ? null : account) ?? undefined,
    model: (opensTerminalOnly ? null : model) ?? undefined,
    rules: (opensTerminalOnly ? null : rules) ?? undefined,
  });

  /** The repository each box was last asked about: an answer about another one is not for what the box says now. */
  const askedAbout = new Map<string, string>();

  async function previewBox(key: string, repositoryPath: string): Promise<StartPreview> {
    askedAbout.set(key, repositoryPath);
    const asked = boxOf(state.boxes, key, taskOf(key));
    const request = requestOf(asked, repositoryPath);
    const preview = await link.preview(request);
    const isPlaceAtFault = preview.is === 'refused' && preview.why.is === 'placeUnusable';
    const ofNew = asked.goesOnWith !== null || isPlaceAtFault ? await link.preview({ ...request, goesOnWith: undefined, place: isPlaceAtFault ? { kind: 'beside' } : undefined }) : preview;
    const box = boxOf(state.boxes, key, taskOf(key));
    if (askedAbout.get(key) === repositoryPath && box.id === asked.id && ASKED_PARTS.every((part) => box[part] === asked[part])) editBox(key, { preview, newBranch: ofNew.is === 'would' ? { branch: ofNew.branch, from: ofNew.from } : null });
    return preview;
  }

  /**
   * Starts what the box says and answers with the task to go on to, or `null` where nothing was started.
   * The branch is asked for once more, so the one that is made is the one the text on screen gives. `onListed` hears
   * of the task as its row comes, long before a large worktree is made.
   */
  async function startBox(key: string, repositoryPath: string, onListed?: (task: string) => void): Promise<string | null> {
    const box = boxOf(state.boxes, key, taskOf(key));
    if (box.isStarting) return null;
    editBox(key, { isStarting: true, refusal: null });
    const stay = (refusal: Refusal | null) => {
      if (isAside()) takeBack(box, refusal);
      else editBox(key, { isStarting: false, refusal });
      return null;
    };
    // A new box the person asked for meanwhile took the place of this one.
    const isAside = () => key === NEW_TASK && boxOf(state.boxes, NEW_TASK).id !== box.id;
    const at = () => (isAside() ? box.id : key);
    let isShown = false;
    const show = () => {
      if (isShown) return;
      isShown = true;
      const isInView = state.open === at() || state.open === box.id;
      emptyBox(at());
      if (isInView) set({ open: box.id, refusal: null });
      onListed?.(box.id);
    };
    try {
      const preview = await previewBox(at(), repositoryPath);
      if (preview.is === 'refused') return stay(preview.why);
      if (preview.problem) return stay(null);
      const request = requestOf(box, repositoryPath);
      // Only a sentence that stands in the box is sent.
      const answering = link.start(box.id, { ...request, branch: box.goesOnWith === null ? preview.branch : null, asksReport: request.asksReport && preview.reportRequest !== null, ticket: ticketOf(box, repositoryPath, writesTicket()) }, SIZE_BEFORE_SHOWN);
      let isAnswered = false;
      const settle = () => void (isAnswered = true);
      answering.then(settle, settle);
      while (!isAnswered && !isShown) {
        await refresh();
        const row = taskOf(box.id);
        if (row && row.phase.is !== 'failed') show();
        else await sleep(ROW_POLL_MS);
      }
      const answer = await answering;
      onAnswered?.();
      await refresh();
      if (answer.is === 'refused') {
        // What was on offer may be what was refused, such as a name taken meanwhile.
        const refused = stay(answer.why);
        void previewBox(key, repositoryPath);
        return refused;
      }
      show();
      // What was chosen is asked for again with the next press, not only the sentence Rust kept.
      if (answer.task.phase.is === 'failed') set({ boxes: { ...state.boxes, [box.id]: { ...box, preview: null, isStarting: false, refusal: null } } });
      if (answer.is === 'withoutAgent' && answer.why.is !== 'ended') set({ refusal: { task: answer.task.id, why: answer.why } });
      return answer.task.id;
    } catch (error) {
      stay({ is: 'callFailed' });
      throw error;
    }
  }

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
    /** The row makes room for the way back; `forget` follows once that is gone. However Atlas ends before, the task is off the list. */
    async takeOff(id: string) {
      void takeRowOff(id);
      await move(id, link.setAside);
    },
    async putBack(id: string) {
      // Too late: a press now would show the task as saved while it goes.
      if (state.going.has(id)) return;
      const wasRemoved = state.removed[id] !== undefined;
      set({ ...stands(id), open: id });
      await (wasRemoved ? folders.bringBack(id) : move(id, link.putBack));
    },
    /**
     * Ends what runs, clears the folder away and takes the row off. Until `forget` all of it can be put back; a
     * task whose folder stays keeps its row. `isAsTold` is asked once nothing runs in it any more.
     */
    async removeTask(id: string, removed: RemovedTask, isAsTold: () => Promise<boolean>): Promise<Removal> {
      if (state.removing.has(id)) return 'stays';
      set({ removing: new Set(state.removing).add(id), notDeleted: without(state.notDeleted, id), refusal: null });
      try {
        const task = taskOf(id);
        if (task && isOpen(task)) await endTask(id);
        const ended = taskOf(id);
        if (!ended || isOpen(ended)) return 'stays';
        if (!(await isAsTold())) return 'changed';
        const isCleared = ended.tidied !== null || (await folders.tidy(id));
        if (!isCleared) return 'stays';
        void takeRowOff(id, removed);
        return 'gone';
      } finally {
        set({ removing: without(state.removing, id) });
      }
    },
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
    read: () => state,
    refresh,
    terminal,
    openTask(open: string) {
      if (open === NEW_TASK) setStartAside();
      // Why this very task could not be changed is what the person opens it to read.
      if (open !== state.open) set({ open, isPlaced: true, refusal: state.refusal?.task === open ? state.refusal : null });
      else if (!state.isPlaced) set({ isPlaced: true });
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
      return openAnother(task, listed && (shownPlainOf(listed, state.shown) ?? stageTerminalOf(listed)), link.openTerminal, (id) => ({ shown: showing(task, id) }));
    },
    continueTask,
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
