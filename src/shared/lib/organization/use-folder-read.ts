import { useCallback, useEffect, useRef, useState } from 'react';

/** A burst of folder changes (an agent writing several files) is read once, this long after its last change. */
const SETTLE_MS = 300;

/** Today in the person's own calendar, `YYYY-MM-DD`, as the command takes it. */
export function todayStamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** One folder's last answer, and the reason the read after it failed, if it did. */
interface FolderReadState<T> {
  rootPath: string;
  value: T | null;
  failure: string | null;
}

/** What a finished read leaves: an answer replaces everything; a failure keeps the answer before it. */
export function settleFolderRead<T>(
  last: FolderReadState<T> | null,
  rootPath: string,
  outcome: { value: T } | { failure: string },
): FolderReadState<T> {
  if ('value' in outcome) return { rootPath, value: outcome.value, failure: null };
  const kept = last?.rootPath === rootPath ? last.value : null;
  return { rootPath, value: kept, failure: outcome.failure };
}

export interface FolderRead<T> {
  /** The last answer read for this folder; kept while a re-read runs and after one fails. */
  value: T | null;
  /** Nothing has been read for this folder yet, and nothing failed. */
  reading: boolean;
  /** The read failed with nothing read before it: the screen has nothing to show. */
  failed: boolean;
  /** The last read failed after a good one: the screen keeps what it read and says so quietly. */
  staleAfterFailure: boolean;
  failedReason: string | null;
  retry: () => void;
  /** Reads now, as after the app's own write; answers what was read, or `null`. */
  reread: () => Promise<T | null>;
}

/**
 * One answer the crate gives about the organization folder at `rootPath` (`read`), read when the
 * folder opens and once per burst of changes to `folderStamp`, `SETTLE_MS` after the last. The
 * newest read wins. Outside the installed app `read` answers `null` and the folder holds `nothing`.
 * `read` and `nothing` must keep their identity across renders.
 */
export function useFolderRead<T>(
  rootPath: string | null,
  folderStamp: unknown,
  read: (rootPath: string, today: string) => Promise<T | null>,
  nothing: T,
): FolderRead<T> {
  const [state, setRead] = useState<FolderReadState<T> | null>(null);
  const serialRef = useRef(0);
  const readRootRef = useRef<string | null>(null);
  const stampRef = useRef<unknown>(undefined);
  const timerRef = useRef<number | null>(null);

  /** Reads now; answers what was read, or `null` when it failed or a newer read overtook it. */
  const readNow = useCallback((path: string): Promise<T | null> => {
    const serial = ++serialRef.current;
    return read(path, todayStamp()).then(
      (answer) => {
        if (serial !== serialRef.current) return null;
        const value = answer ?? nothing;
        setRead((last) => settleFolderRead(last, path, { value }));
        return value;
      },
      (error: unknown) => {
        const failure = error instanceof Error ? error.message : String(error);
        if (serial === serialRef.current) setRead((last) => settleFolderRead(last, path, { failure }));
        return null;
      },
    );
  }, [nothing, read]);

  useEffect(() => {
    const clear = () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    };
    if (!rootPath) {
      readRootRef.current = null;
      clear();
      return clear;
    }
    if (readRootRef.current !== rootPath) {
      readRootRef.current = rootPath;
      stampRef.current = folderStamp;
      clear();
      void readNow(rootPath);
      return undefined;
    }
    if (stampRef.current === folderStamp) return undefined;
    stampRef.current = folderStamp;
    clear();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void readNow(rootPath);
    }, SETTLE_MS);
    return undefined;
  }, [rootPath, folderStamp, readNow]);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const retry = useCallback(() => {
    if (rootPath) void readNow(rootPath);
  }, [readNow, rootPath]);
  const reread = useCallback(async () => (rootPath ? readNow(rootPath) : null), [readNow, rootPath]);
  const shown = state && state.rootPath === rootPath ? state : null;
  return {
    value: shown?.value ?? null,
    reading: rootPath !== null && shown === null,
    failed: shown !== null && shown.value === null && shown.failure !== null,
    staleAfterFailure: shown !== null && shown.value !== null && shown.failure !== null,
    failedReason: shown?.failure ?? null,
    retry,
    reread,
  };
}
