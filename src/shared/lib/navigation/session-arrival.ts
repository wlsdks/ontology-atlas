/**
 * A session pressed in the menu bar, on its way to Work. Its folder and process stand in no address: the
 * page holds them here, in memory, until the session is on show or was not found.
 */
export interface PressedSession {
  /** The folder the person chose that opens its project. */
  folder: string;
  process: number;
}

/** The same session once its project is open and Work is on show. */
export interface ArrivingSession {
  process: number;
  /** The repository Work has to read, where the folder open in the window is not the session's project. */
  repository: string | null;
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
  const [, process, folder] = /^session:(\d+):(.+)$/s.exec(text) ?? [];
  return folder === undefined ? null : { folder, process: Number(process) };
}
