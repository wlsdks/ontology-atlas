/**
 * When an agent task reaches a moment the person should hear about while the window is in the
 * background. Each call compares this reading with the last one, so a moment is a transition seen
 * while Atlas runs, never a task that was already over when it was first read.
 */

export type AttentionMoment = 'waiting' | 'finished' | 'failed';

export type AgentTaskState = 'running' | 'waiting' | 'finished' | 'failed' | 'quiet';

export type AgentTaskSource = 'hosted' | 'chat' | 'log';

export interface AgentTaskObservation {
  /** One task: a run this app session holds, a conversation's open request, or a session of the open folder's activity log. */
  key: string;
  /** The request inside the task a wait belongs to: one waiting moment per request. */
  turn: string;
  state: AgentTaskState;
  agent: string | null;
  folderName: string | null;
  /**
   * `hosted` is a run inside Atlas; `chat` a conversation panel's open permission request;
   * `log` any agent's work read from the folder's activity log, which ends after a quiet spell.
   */
  source: AgentTaskSource;
  startedAt: number;
  endedAt: number | null;
}

export interface AttentionAlert {
  id: string;
  moment: AttentionMoment;
  agent: string | null;
  folderName: string | null;
  source: AgentTaskSource;
}

interface SeenTask {
  state: AgentTaskState;
  turn: string;
  /** How many waits the task has entered while observed: a second ask in one turn is its own moment. */
  waits: number;
}

interface HostedSpan {
  startedAt: number;
  endedAt: number | null;
}

export interface AttentionLedger {
  tasks: ReadonlyMap<string, SeenTask>;
  /** Per task key, the moments already raised or consumed. */
  fired: ReadonlyMap<string, ReadonlySet<string>>;
  /** Recent hosted runs: their writes reach the activity log too and must not be announced twice. */
  hosted: ReadonlyMap<string, HostedSpan>;
}

export const EMPTY_ATTENTION_LEDGER: AttentionLedger = { tasks: new Map(), fired: new Map(), hosted: new Map() };

/** The log names a write's time to the second and its session ends after a quiet spell. */
const HOSTED_OVERLAP_SLACK_MS = 60_000;
/** Hosted spans kept to judge the log against; a launch rarely starts more. */
const HOSTED_SPANS_KEPT = 64;

export interface AttentionContext {
  /** The window has the person's focus: every moment is consumed and none is raised. */
  focused: boolean;
  moments: ReadonlySet<AttentionMoment>;
  /** Work that finished sooner is not told of; a wait and a failure are, whatever their length. */
  finishedAfterMs: number;
}

function momentOf(task: AgentTaskObservation, seen: SeenTask | undefined): AttentionMoment | null {
  if (task.state === 'waiting') {
    return seen?.state === 'waiting' && seen.turn === task.turn ? null : 'waiting';
  }
  if (task.state !== 'finished' && task.state !== 'failed') return null;
  return seen?.state === 'running' || seen?.state === 'waiting' ? task.state : null;
}

function isTooShort(task: AgentTaskObservation, moment: AttentionMoment, finishedAfterMs: number): boolean {
  return moment === 'finished' && task.endedAt !== null && task.endedAt - task.startedAt < finishedAfterMs;
}

function waitsOf(task: AgentTaskObservation, seen: SeenTask | undefined): number {
  const waits = seen?.waits ?? 0;
  if (task.state !== 'waiting') return waits;
  return seen?.state === 'waiting' && seen.turn === task.turn ? waits : waits + 1;
}

function momentId(task: AgentTaskObservation, moment: AttentionMoment, waits: number): string {
  return moment === 'waiting' ? `${task.key}:${task.turn}:${waits}:waiting` : `${task.key}:${moment}`;
}

/** Two waits that would read the same (one agent, one folder) are one thing to tell the person. */
function waitSignature(task: Pick<AgentTaskObservation, 'agent' | 'folderName'>): string {
  return `${task.agent ?? ''}\u0000${task.folderName ?? ''}`;
}

/** The waits already told, or already seen with the window in focus, that still stand. */
function standingWaits(ledger: AttentionLedger, tasks: readonly AgentTaskObservation[]): Set<string> {
  const standing = new Set<string>();
  for (const task of tasks) {
    const seen = ledger.tasks.get(task.key);
    if (task.state === 'waiting' && seen?.state === 'waiting' && seen.turn === task.turn) standing.add(waitSignature(task));
  }
  return standing;
}

function overlapsHosted(task: AgentTaskObservation, hosted: ReadonlyMap<string, HostedSpan>): boolean {
  const end = task.endedAt ?? Number.POSITIVE_INFINITY;
  for (const span of hosted.values()) {
    const spanEnd = (span.endedAt ?? Number.POSITIVE_INFINITY) + HOSTED_OVERLAP_SLACK_MS;
    if (span.startedAt - HOSTED_OVERLAP_SLACK_MS <= end && task.startedAt <= spanEnd) return true;
  }
  return false;
}

function rememberHosted(
  previous: ReadonlyMap<string, HostedSpan>,
  tasks: readonly AgentTaskObservation[],
): ReadonlyMap<string, HostedSpan> {
  const next = new Map(previous);
  for (const task of tasks) {
    if (task.source !== 'hosted') continue;
    next.delete(task.key);
    next.set(task.key, { startedAt: task.startedAt, endedAt: task.endedAt });
  }
  for (const key of next.keys()) {
    if (next.size <= HOSTED_SPANS_KEPT) break;
    next.delete(key);
  }
  return next;
}

/**
 * O(tasks × hosted spans). A task no longer observed is forgotten with its fired moments; a run's
 * or log session's key never returns, and a conversation's request key returns only as a new request.
 */
export function nextAttention(
  ledger: AttentionLedger,
  tasks: readonly AgentTaskObservation[],
  context: AttentionContext,
): { ledger: AttentionLedger; alerts: AttentionAlert[] } {
  const hosted = rememberHosted(ledger.hosted, tasks);
  const waitsTold = standingWaits(ledger, tasks);
  const seenTasks = new Map<string, SeenTask>();
  const fired = new Map<string, ReadonlySet<string>>();
  const alerts: AttentionAlert[] = [];
  for (const task of tasks) {
    const seen = ledger.tasks.get(task.key);
    const waits = waitsOf(task, seen);
    seenTasks.set(task.key, { state: task.state, turn: task.turn, waits });
    const before = ledger.fired.get(task.key) ?? new Set<string>();
    fired.set(task.key, before);
    const moment = momentOf(task, seen);
    if (!moment) continue;
    const id = momentId(task, moment, waits);
    if (before.has(id)) continue;
    fired.set(task.key, new Set([...before, id]));
    if (context.focused || !context.moments.has(moment) || isTooShort(task, moment, context.finishedAfterMs)) continue;
    if (task.source === 'log' && overlapsHosted(task, hosted)) continue;
    if (moment === 'waiting') {
      const signature = waitSignature(task);
      if (waitsTold.has(signature)) continue;
      waitsTold.add(signature);
    }
    alerts.push({ id, moment, agent: task.agent, folderName: task.folderName, source: task.source });
  }
  return { ledger: { tasks: seenTasks, fired, hosted }, alerts };
}
