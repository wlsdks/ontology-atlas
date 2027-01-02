import type { AgentChangesOutput, AlsoWritten, ChangedByRequest } from '@/shared/contract/agent-changes';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

export type WhoseChanges = Pick<StartedTask, 'id' | 'folder' | 'startedAt'>;

/** What of a task's agent can be undone, and what of it was. */
export interface TaskUndo {
  /** Those with something left to undo. */
  requests: string[];
  /** Each once, however many requests changed it. */
  files: string[];
  /** Those no undo takes: another agent or task left the same text in them. */
  alsoWritten: AlsoWritten[];
  /** Those no undo takes, as the person may have written them. */
  unsure: string[];
  /** The last undo that still stands. */
  undone: { id: string; files: number } | null;
}

/**
 * Whether a request went to this task's agent. A restart of Atlas gives a task the id of its first conversation, and
 * what was asked before it stays under the old one, which no listed task has then. Its worktree is its own, so what
 * was asked there since the task began is its too.
 */
const isOf = ({ id, folder, startedAt }: WhoseChanges, request: ChangedByRequest): boolean =>
  request.folder !== null && (request.task === id || (request.taskTitle === null && request.folder === folder && request.askedAt !== null && Date.parse(request.askedAt) >= startedAt));

/** A request whose worktree is gone counts for nothing: its undo would go to the repository's own folder. */
export function undoOf(task: WhoseChanges, { requests, takenBack }: AgentChangesOutput): TaskUndo {
  const own = requests.filter((request) => isOf(task, request));
  const left = own.map(({ id, files }) => ({ id, paths: files.filter((file) => file.isKept && !file.isTakenBack).map(({ path }) => path) })).filter(({ paths }) => paths.length > 0);
  const ids = new Set(own.map(({ id }) => id));
  const last = takenBack.find((one) => !one.bringsBack && !one.isTakenBack && one.requests.length > 0 && one.requests.every((id) => ids.has(id)));
  const files = [...new Set(left.flatMap(({ paths }) => paths))];
  const alsoWritten = new Map(own.flatMap(({ notToldApart }) => notToldApart.alsoWritten).filter(({ path }) => !files.includes(path)).map((file) => [file.path, file]));
  const unsure = new Set(own.flatMap(({ notToldApart }) => notToldApart.unsure).filter((path) => !files.includes(path)));
  return { requests: left.map(({ id }) => id), files, alsoWritten: [...alsoWritten.values()], unsure: [...unsure], undone: last ? { id: last.id, files: last.files.length } : null };
}
