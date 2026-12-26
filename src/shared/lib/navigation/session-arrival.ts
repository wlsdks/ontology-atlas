/**
 * A session pressed in the menu bar, on its way to Work. Its folders and process stand in no address: the
 * page holds them here, in memory, until the session is on show, was not found, or Work was left.
 */
export interface PressedSession extends Omit<ArrivingSession, 'isOfOpenFolder'> {
  /** The folders the person chose that belong to its project, the one that opens it first. */
  folders: readonly [string, ...string[]];
  /** Those of other projects that lie in one of them. */
  others: readonly string[];
}

/** The same session once its project is open and Work is on show. */
export interface ArrivingSession {
  process: number;
  /** When it began, which tells it from a later program of the same number. */
  startedAtMs: number;
  /** The repository it runs in, for Work to read. */
  repository: string;
  /** Whether the open folder is of its project, not one that stayed because the window cannot open that project. */
  isOfOpenFolder: boolean;
}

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

/** What Rust keeps for a pressed session (`keep_session` in `src-tauri/src/app_shell/deep_link.rs`); null for any other text. */
export function pressedSessionOf(text: string): PressedSession | null {
  const [head = '', repository, ...listed] = text.split('\n');
  const [, process, startedAtMs] = /^session:(\d+):(\d+)$/.exec(head) ?? [];
  const end = listed.indexOf('');
  const [opens, ...rest] = listed.slice(0, Math.max(end, 0));
  if (process === undefined || !repository || opens === undefined) return null;
  return { process: Number(process), startedAtMs: Number(startedAtMs), repository, folders: [opens, ...rest], others: listed.slice(end + 1) };
}
