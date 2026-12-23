/**
 * When this app itself had files of a folder written: an agent's turn it ran, an undo, a Git act.
 * A file's own mtime then tells such a write from one made outside, however late the watcher
 * reports it.
 */
interface AppWriteWindow {
  rootPath: string;
  /** The one document written; null when the act may write any file of the folder. */
  slug: string | null;
  startMs: number;
  /** Null while the writing goes on. */
  endMs: number | null;
}

/** Far more acts than one read of a folder can fall behind. */
const KEPT_WINDOWS = 64;

const windows: AppWriteWindow[] = [];

/** Opens a window for the folder, or for the one document named, and returns what closes it. */
export function openAppWriteWindow(rootPath: string, slug: string | null = null): () => void {
  const opened: AppWriteWindow = { rootPath, slug, startMs: Date.now(), endMs: null };
  windows.push(opened);
  if (windows.length > KEPT_WINDOWS) {
    const oldestEnded = windows.findIndex((window) => window.endMs !== null);
    if (oldestEnded >= 0) windows.splice(oldestEnded, 1);
  }
  return () => {
    opened.endMs ??= Date.now();
  };
}

export async function withinAppWriteWindow<Answer>(
  rootPath: string,
  write: () => Promise<Answer>,
  slug: string | null = null,
): Promise<Answer> {
  const close = openAppWriteWindow(rootPath, slug);
  try {
    return await write();
  } finally {
    close();
  }
}

/**
 * Whether the app was writing this document at that moment or, with no document named, anything in
 * the folder. A moment nobody knows was not.
 */
export function wroteInApp(rootPath: string, atMs: number | null | undefined, slug: string | null = null): boolean {
  if (typeof atMs !== 'number') return false;
  const wholeMs = Math.floor(atMs);
  return windows.some((window) =>
    window.rootPath === rootPath && (window.slug === null || window.slug === slug) &&
    wholeMs >= window.startMs && (window.endMs === null || wholeMs <= window.endMs));
}

/** Whether the app may have written or removed this document at some moment from `sinceMs` on. */
export function wroteInAppSince(rootPath: string, sinceMs: number, slug: string): boolean {
  return windows.some((window) =>
    window.rootPath === rootPath && (window.slug === null || window.slug === slug) &&
    (window.endMs === null || window.endMs >= sinceMs));
}
