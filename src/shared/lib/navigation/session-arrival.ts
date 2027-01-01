type WorktreePressed = { worktree: string } | { worktreePath: string };

/**
 * What was pressed: a session, by its program; a task started here, by its id; or the agents in a worktree, by the id
 * Work's reads give it, or by its path where the screen knows no id.
 */
type Pressed =
  | {
      process: number;
      /** When it began, which tells it from a later program of the same number. */
      startedAtMs: number;
    }
  | { task: string }
  | WorktreePressed;

/**
 * A session or a task pressed in the menu bar, or a worktree's agents pressed on another screen, on its way to Work.
 * Its folders and process stand in no address: the page holds them here, in memory, until it is on show, was not
 * found, or Work was left.
 */
export type PressedSession = Pressed & {
  /** The repository it runs in, for Work to read. */
  repository: string;
  /** The folders the person chose that belong to its project, the one that opens it first. */
  folders: readonly [string, ...string[]];
  /** Those of other projects that lie in one of them. */
  others: readonly string[];
};

/** The same once its project is open and Work is on show. */
export type ArrivingSession = Pressed & {
  repository: string;
  /** Whether the open folder is of its project, not one that stayed because the window cannot open that project. */
  isOfOpenFolder: boolean;
};

/** One value, and who follows it. */
function heldForNow<T>() {
  let held: T | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => held,
    write(next: T | null) {
      if (held === next) return;
      held = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    isFollowed: () => listeners.size > 0,
  };
}

/** The last one pressed, until it arrived, was turned down, or something else was pressed. */
export const pressedSession = heldForNow<PressedSession>();
export const arrivingSession = heldForNow<ArrivingSession>();

/** Opens Work on the session in a worktree of the open folder's project, the one that waits first. */
export function openWorktreeInWork(at: WorktreePressed, { repository, openFolder }: { repository: string; openFolder: string }): void {
  pressedSession.write({ ...at, repository, folders: [openFolder], others: [] });
}

/** Opens Work on a task that was started here. */
export function openTaskInWork(task: string, { repository, openFolder }: { repository: string; openFolder: string }): void {
  pressedSession.write({ task, repository, folders: [openFolder], others: [] });
}

/** The conversation pressed in the hand's control on the screen, by its id, until the shell has gone there. */
export const pressedHandTalk = heldForNow<string>();

function pressedOf(head: string): Pressed | null {
  const [, process, startedAtMs] = /^session:(\d+):(\d+)$/.exec(head) ?? [];
  if (process !== undefined) return { process: Number(process), startedAtMs: Number(startedAtMs) };
  const [, task] = /^task:([\da-f-]+)$/.exec(head) ?? [];
  return task === undefined ? null : { task };
}

/** What Rust keeps for one (`keep_session` and `keep_task` in `src-tauri/src/app_shell/deep_link.rs`); null for any other text. */
export function pressedSessionOf(text: string): PressedSession | null {
  const [head = '', repository, ...listed] = text.split('\n');
  const pressed = pressedOf(head);
  const end = listed.indexOf('');
  const [opens, ...rest] = listed.slice(0, Math.max(end, 0));
  if (pressed === null || !repository || opens === undefined) return null;
  return { ...pressed, repository, folders: [opens, ...rest], others: listed.slice(end + 1) };
}
