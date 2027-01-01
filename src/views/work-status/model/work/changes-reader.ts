import type { AskedMap, StartedWorkChangesOutput, TaskRead, Unread } from '@/shared/contract/work-changes';
import type { Reply } from '@/shared/lib/atlas-client/call';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

export interface ChangesQuestion {
  /** One question of Rust is about the tasks of one repository. */
  repositories: readonly string[];
  map: AskedMap | null;
}

/** By repository; `failed` only where no answer stands. */
export type ChangesState = ReadonlyMap<string, StartedWorkChangesOutput | { kind: 'failed' }>;

/** What is known of one task's changes. Git was asked for it at `askedAtMs`. */
export type TaskChangesRead = (TaskRead & { askedAtMs?: number }) | { kind: 'unread'; why: Unread | 'failed' };

/** `null` until an answer names the task, and while the last one is from before its folder came back. */
export function changesOf(state: ChangesState, { id, repository, place }: Pick<StartedTask, 'id' | 'repository' | 'place'>, root: string): TaskChangesRead | null {
  const answers = [...new Set([repository, root])].flatMap((at) => state.get(at) ?? []);
  for (const answer of answers) {
    const told = answer.kind === 'read' ? answer.tasks.find(({ task }) => task === id) : undefined;
    if (told) return told.read.kind === 'not-read' && told.read.why === 'gone' && place?.is === 'there' ? null : told.read;
  }
  const [own] = answers;
  if (!own || own.kind === 'read') return null;
  return { kind: 'unread', why: own.kind === 'failed' ? 'failed' : own.why };
}

const askedAt = (answer: StartedWorkChangesOutput, askedAtMs: number): StartedWorkChangesOutput =>
  answer.kind === 'read' ? { ...answer, tasks: answer.tasks.map((task) => ({ ...task, read: { ...task.read, askedAtMs } })) } : answer;

/** While files are written, the least time between an answer and the next question about them. */
export const WRITING_REST_MS = 5000;

/** Asks one question at a time; of those that come meanwhile only the newest is asked. */
export function createChangesReader(ask: (repository: string, map: AskedMap | null) => Promise<Reply<StartedWorkChangesOutput>>, now: () => number) {
  let state: ChangesState = new Map();
  let wanted: ChangesQuestion | null = null;
  let isAsking = false;
  let answeredAtMs = -Infinity;
  let cancelRest: CancelDelay | null = null;
  const listeners = new Set<() => void>();

  const take = (repository: string, reply: Reply<StartedWorkChangesOutput>, askedAtMs: number) => {
    const held = state.get(repository);
    if (reply.kind === 'failed' && held?.kind === 'read') return;
    // Files whose folder has moved on stand under folders alone; the question about its newest state is already waiting.
    if (reply.kind === 'ok' && reply.value.kind === 'read' && reply.value.map === 'unread' && wanted && held) return;
    state = new Map(state).set(repository, reply.kind === 'ok' ? askedAt(reply.value, askedAtMs) : { kind: 'failed' });
    for (const listener of listeners) listener();
  };

  async function run() {
    cancelRest?.();
    cancelRest = null;
    if (isAsking) return;
    isAsking = true;
    while (wanted) {
      const { repositories, map }: ChangesQuestion = wanted;
      wanted = null;
      for (const repository of repositories) {
        const askedAtMs = now();
        take(repository, await ask(repository, map), askedAtMs);
        if (wanted) break;
      }
    }
    isAsking = false;
    answeredAtMs = now();
  }

  return {
    read: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** `restMs`: how long after the last answer this question may be asked at the soonest. */
    want(question: ChangesQuestion, restMs = 0) {
      wanted = question;
      const left = answeredAtMs + restMs - now();
      if (left <= 0 || isAsking) return void run();
      cancelRest ??= pollAgain(() => void run(), left);
    },
    /** Work is not shown: what waits is not asked. */
    stop() {
      wanted = null;
      cancelRest?.();
      cancelRest = null;
    },
  };
}
