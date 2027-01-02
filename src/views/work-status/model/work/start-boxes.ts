import type { AccountId } from '@/shared/lib/agent-accounts/agent-accounts-link';
import type { ChosenStart } from '@/shared/contract/new-tasks';
import { sleep } from '@/shared/lib/scheduling/sleep';
import type { ChosenRules, PlannedStart, StartedTask, StartedWorkLink, StartedWorkRefusal, StartPreview, StartRequest, TicketOfStart } from '@/shared/lib/started-work/started-work-link';

import { agentOf, nextAgentPreference, type TaskAgent, taskAgentOf, USUAL_AGENT } from '@/shared/lib/started-work/task-agents';

import { startMessage } from './start-message';
import type { StartPlace } from './start-place';
import { SIZE_BEFORE_SHOWN } from './task-terminals';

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
  /** Who works on it. Its account, model and rules are Claude Code's alone. */
  agent: TaskAgent;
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

/** What of the desk a box reads and changes. */
export interface BoxesState {
  /** The box for a new task by `NEW_TASK`, and by its task each failed row the person changed. */
  boxes: Readonly<Record<string, StartBox>>;
  open: string | null;
  refusal: { task: string; why: StartedWorkRefusal } | null;
}

export interface BoxesParts {
  link: Pick<StartedWorkLink, 'preview' | 'start'>;
  read: () => BoxesState;
  set: (next: Partial<BoxesState>) => void;
  taskOf: (id: string) => StartedTask | undefined;
  refresh: () => Promise<unknown>;
  newId: () => string;
  /** Whether the box asks each new task for a report, as the person last chose. */
  asksReport: () => boolean;
  /** Whether a task gets its ticket as it starts, as the person last chose. */
  writesTicket: () => boolean;
  /** A start was answered, so what tasks use may be another. */
  onAnswered?: () => void;
}

/** `open` when the box for a new task is shown. */
export const NEW_TASK = 'new';

/** A row appears as soon as Rust has the start; the whole answer comes after the repository's own set-up. */
const ROW_POLL_MS = 150;

/** What an answer about the box was asked for: once one of them is another, it says nothing of the box. */
const ASKED_PARTS = ['id', 'text', 'branch', 'startsFrom', 'project', 'goesOnWith', 'opensTerminalOnly', 'agent', 'account', 'place'] as const;

/** What a failed task was started with. One with a model and no version had the folder's rules, whatever is usual by now. */
const rulesOf = ({ model, rules }: StartedTask): ChosenRules | null => {
  if (rules) return { kind: 'version', number: rules.version };
  return model === null ? null : { kind: 'folder' };
};

/** The box of a new task, or of a failed one with the sentence it was started with. */
export function boxOf(boxes: BoxesState['boxes'], key: string, task?: StartedTask): StartBox {
  return boxes[key] ?? { id: key, text: task?.unsent ?? '', takes: null, project: null, branch: null, startsFrom: null, goesOnWith: null, opensTerminalOnly: false, agent: (task && taskAgentOf(task.program)) ?? nextAgentPreference.read(), account: task?.account?.id ?? null, place: null, model: task?.model ?? null, rules: task ? rulesOf(task) : null, preview: null, newBranch: null, isStarting: false, refusal: null };
}

/** The ticket of a task that starts: the one its sentence names, else one with that sentence where the person wants tickets. */
export function ticketOf({ text, takes }: Pick<StartBox, 'text' | 'takes'>, repositoryPath: string, writesTicket: boolean): TicketOfStart | undefined {
  if (takes?.project === repositoryPath && new RegExp(`(?<![\\w-])${takes.ticket}(?!\\d)`).test(text)) return { is: 'taken', number: takes.ticket, repository: takes.repository };
  return writesTicket && text.trim() !== '' ? { is: 'written', asked: text } : undefined;
}

/** The box meant for another project: what was chosen in the one before says nothing there. */
export const meantFor = (project: string): Partial<StartBox> => ({ project, branch: null, startsFrom: null, goesOnWith: null, account: null, place: null, model: null, rules: null, preview: null, newBranch: null, refusal: null });

export const emptyStartBox = (id: string): StartBox => ({ ...boxOf({}, ''), id });

/** What a person writes to start a task, what Atlas would make of it, and the start itself. */
export function createStartBoxes({ link, read, set, taskOf, refresh, newId, asksReport, writesTicket, onAnswered }: BoxesParts) {
  function editBox(key: string, patch: Partial<StartBox>) {
    set({ boxes: { ...read().boxes, [key]: { ...boxOf(read().boxes, key, taskOf(key)), ...patch } } });
  }

  /** The row holds the sentence from here on, so the box is ready for the next one. */
  function emptyBox(key: string) {
    if (key === NEW_TASK) return editBox(key, emptyStartBox(newId()));
    const { [key]: _started, ...boxes } = read().boxes;
    set({ boxes });
  }

  /** The box that is being started makes way for an empty one, so the next words are never taken for its own. */
  function setStartAside() {
    const { [NEW_TASK]: starting, ...boxes } = read().boxes;
    if (starting?.isStarting) set({ boxes: { ...boxes, [starting.id]: starting, [NEW_TASK]: emptyStartBox(newId()) } });
  }

  /** What was refused goes back to the box over the words written since; a row that holds its sentence keeps it. */
  function takeBack({ id, text, takes, project, goesOnWith, opensTerminalOnly, agent, account, place, model, rules }: StartBox, refusal: Refusal | null) {
    emptyBox(id);
    if (taskOf(id)) return;
    const written = boxOf(read().boxes, NEW_TASK).text;
    editBox(NEW_TASK, { id, takes, project, goesOnWith, opensTerminalOnly, agent, account, place, model, rules, text: written.trim() === '' ? text : `${text}\n\n${written}`, refusal });
  }

  const requestOf = ({ text, branch, startsFrom, goesOnWith, opensTerminalOnly, agent, account, place, model, rules }: StartBox, repositoryPath: string): StartRequest => ({
    repositoryPath,
    message: startMessage(text, opensTerminalOnly ? null : place),
    branch: goesOnWith === null ? branch : null,
    asksReport: asksReport() && !opensTerminalOnly,
    startsFrom: startsFrom ?? undefined,
    goesOnWith: goesOnWith ?? undefined,
    opensTerminalOnly: opensTerminalOnly || undefined,
    ...(opensTerminalOnly || agent === USUAL_AGENT.command ? null : agentOf(agent) ? { agent: agentOf(agent)!.command } : { otherAgent: agent }),
    ...(opensTerminalOnly || !agentOf(agent)?.taskPicksAccount ? null : { account: account ?? undefined, model: model ?? undefined, rules: rules ?? undefined }),
  });

  /** The repository each box was last asked about: an answer about another one is not for what the box says now. */
  const askedAbout = new Map<string, string>();

  async function previewBox(key: string, repositoryPath: string): Promise<StartPreview> {
    askedAbout.set(key, repositoryPath);
    const asked = boxOf(read().boxes, key, taskOf(key));
    const request = requestOf(asked, repositoryPath);
    const preview = await link.preview(request);
    const isPlaceAtFault = preview.is === 'refused' && preview.why.is === 'placeUnusable';
    const ofNew = asked.goesOnWith !== null || isPlaceAtFault ? await link.preview({ ...request, goesOnWith: undefined, place: isPlaceAtFault ? { kind: 'beside' } : undefined }) : preview;
    const box = boxOf(read().boxes, key, taskOf(key));
    if (askedAbout.get(key) === repositoryPath && box.id === asked.id && ASKED_PARTS.every((part) => box[part] === asked[part])) editBox(key, { preview, newBranch: ofNew.is === 'would' ? { branch: ofNew.branch, from: ofNew.from } : null });
    return preview;
  }

  /**
   * Starts what the box says and answers with the task to go on to, or `null` where nothing was started.
   * The branch is asked for once more, so the one that is made is the one the text on screen gives. `onListed` hears
   * of the task as its row comes, long before a large worktree is made.
   */
  async function startBox(key: string, repositoryPath: string, onListed?: (task: string) => void): Promise<string | null> {
    const box = boxOf(read().boxes, key, taskOf(key));
    if (box.isStarting) return null;
    editBox(key, { isStarting: true, refusal: null });
    const stay = (refusal: Refusal | null) => {
      if (isAside()) takeBack(box, refusal);
      else editBox(key, { isStarting: false, refusal });
      return null;
    };
    // A new box the person asked for meanwhile took the place of this one.
    const isAside = () => key === NEW_TASK && boxOf(read().boxes, NEW_TASK).id !== box.id;
    const at = () => (isAside() ? box.id : key);
    let isShown = false;
    const show = () => {
      if (isShown) return;
      isShown = true;
      const isInView = read().open === at() || read().open === box.id;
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
      if (answer.task.phase.is === 'failed') set({ boxes: { ...read().boxes, [box.id]: { ...box, preview: null, isStarting: false, refusal: null } } });
      if (answer.is === 'withoutAgent' && answer.why.is !== 'ended') set({ refusal: { task: answer.task.id, why: answer.why } });
      return answer.task.id;
    } catch (error) {
      stay({ is: 'callFailed' });
      throw error;
    }
  }

  return { editBox, previewBox, startBox, emptyBox, setStartAside };
}
