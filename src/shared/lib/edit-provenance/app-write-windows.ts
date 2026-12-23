/**
 * When this app itself had files of a folder written: an agent's turn it ran, an undo, a Git act.
 * A file's own mtime then tells such a write from one made outside, however late the watcher
 * reports it.
 */
interface AppWriteWindow {
  rootPath: string;
  startMs: number;
  /** Null while the writing goes on. */
  endMs: number | null;
}

/** Far more acts than one read of a folder can fall behind. */
const KEPT_WINDOWS = 64;

const windows: AppWriteWindow[] = [];

/** Opens a window for the folder and returns what closes it. */
export function openAppWriteWindow(rootPath: string): () => void {
  const opened: AppWriteWindow = { rootPath, startMs: Date.now(), endMs: null };
  windows.push(opened);
  if (windows.length > KEPT_WINDOWS) {
    const oldestEnded = windows.findIndex((window) => window.endMs !== null);
    if (oldestEnded >= 0) windows.splice(oldestEnded, 1);
  }
  return () => {
    opened.endMs ??= Date.now();
  };
}

export async function withinAppWriteWindow<Answer>(rootPath: string, write: () => Promise<Answer>): Promise<Answer> {
  const close = openAppWriteWindow(rootPath);
  try {
    return await write();
  } finally {
    close();
  }
}

/** Whether the app was writing in this folder at that moment. A moment nobody knows was not. */
export function wroteInApp(rootPath: string, atMs: number | null | undefined): boolean {
  if (typeof atMs !== 'number') return false;
  const wholeMs = Math.floor(atMs);
  return windows.some((window) =>
    window.rootPath === rootPath && wholeMs >= window.startMs && (window.endMs === null || wholeMs <= window.endMs));
}
