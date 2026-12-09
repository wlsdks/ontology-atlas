/**
 * When an agent task reaches a moment the person should hear about while the window is in the
 * background. Each call compares this reading with the last one, so a moment is a transition seen
 * while Atlas runs, never a task that was already over when it was first read.
 */

export type AttentionMoment = 'waiting' | 'finished' | 'failed';

export type AgentTaskState = 'running' | 'waiting' | 'finished' | 'failed' | 'quiet';

export interface AgentTaskObservation {
  /** One task: a run this app session holds, or a session of the open folder's activity log. */
  key: string;
  /** The request inside the task a wait belongs to: one waiting moment per request. */
  turn: string;
  state: AgentTaskState;
  agent: string | null;
  folderName: string | null;
  /** `hosted` runs inside Atlas; `log` is any agent's work read from the folder's activity log. */
  source: 'hosted' | 'log';
  startedAt: number;
  endedAt: number | null;
}

export interface AttentionAlert {
  id: string;
  moment: AttentionMoment;
  agent: string | null;
  folderName: string | null;
}

interface SeenTask {
  state: AgentTaskState;
  turn: string;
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
}

function momentOf(task: AgentTaskObservation, seen: SeenTask | undefined): AttentionMoment | null {
  if (task.state === 'waiting') {
    return seen?.state === 'waiting' && seen.turn === task.turn ? null : 'waiting';
  }
  if (task.state !== 'finished' && task.state !== 'failed') return null;
  return seen?.state === 'running' || seen?.state === 'waiting' ? task.state : null;
}

function momentId(task: AgentTaskObservation, moment: AttentionMoment): string {
  return moment === 'waiting' ? `${task.key}:${task.turn}:waiting` : `${task.key}:${moment}`;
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
 * O(tasks × hosted spans). A task no longer observed is forgotten with its fired moments; its
 * key never returns, since runs and log sessions are keyed by when they started.
 */
export function nextAttention(
  ledger: AttentionLedger,
  tasks: readonly AgentTaskObservation[],
  context: AttentionContext,
): { ledger: AttentionLedger; alerts: AttentionAlert[] } {
  const hosted = rememberHosted(ledger.hosted, tasks);
  const seenTasks = new Map<string, SeenTask>();
  const fired = new Map<string, ReadonlySet<string>>();
  const alerts: AttentionAlert[] = [];
  for (const task of tasks) {
    seenTasks.set(task.key, { state: task.state, turn: task.turn });
    const before = ledger.fired.get(task.key) ?? new Set<string>();
    fired.set(task.key, before);
    const moment = momentOf(task, ledger.tasks.get(task.key));
    if (!moment) continue;
    const id = momentId(task, moment);
    if (before.has(id)) continue;
    fired.set(task.key, new Set([...before, id]));
    if (context.focused || !context.moments.has(moment)) continue;
    if (task.source === 'log' && overlapsHosted(task, hosted)) continue;
    alerts.push({ id, moment, agent: task.agent, folderName: task.folderName });
  }
  return { ledger: { tasks: seenTasks, fired, hosted }, alerts };
}
