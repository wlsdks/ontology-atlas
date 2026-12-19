import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import type { ListedFolder } from '@/shared/lib/open-vault/tree-facts-protocol';
import type { RecordedFolderContents } from '@/shared/lib/vault-folder/folder-contents';
import { readVaultMapSummary } from '@/shared/lib/vault-folder/map-summary';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

export interface ListedFolderPictureRun {
  /** The listed folders as they are now: a removal or a picture written meanwhile is seen. */
  listed: () => readonly LocalFsHandleRecord[];
  /** Whether the app may read this folder now: its row answered as present and granted. */
  readable: (record: LocalFsHandleRecord) => boolean;
  /** The path of the folder the door is showing, read first when it still lacks a picture. */
  first: () => string | null;
  /** Paths read or refused this app session; neither is tried again until the app restarts. */
  settled: Set<string>;
  stopped: () => boolean;
  waitForIdle: () => Promise<void>;
  readFolder: (rootPath: string) => Promise<ListedFolder>;
  record: (record: LocalFsHandleRecord, contents: RecordedFolderContents) => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * The next listed folder to read: one with a path, no picture, a readable row and no earlier
 * attempt this session. The folder on the stage goes first, then the most recently used.
 */
export function nextFolderToPicture(
  listed: readonly LocalFsHandleRecord[],
  { readable, first, settled }: Pick<ListedFolderPictureRun, 'readable' | 'settled'> & { first: string | null },
): LocalFsHandleRecord | null {
  const waiting = listed.filter(
    (record) =>
      typeof record.desktopRootPath === 'string' &&
      !settled.has(record.desktopRootPath) &&
      readVaultMapSummary(record.mapSummary) === null &&
      readable(record),
  );
  return (
    waiting.find((record) => record.desktopRootPath === first) ??
    waiting.toSorted((a, b) => b.lastAccessedAt - a.lastAccessedAt)[0] ??
    null
  );
}

/**
 * Reads the listed folders that lack a picture, one at a time and each after the page is idle,
 * writing each folder's counts and picture as its read finishes. Returns as soon as `stopped()`
 * holds; a read that ended after it writes nothing and stays unsettled, so a later visit to the door tries it.
 */
export async function readListedFolderPictures(run: ListedFolderPictureRun): Promise<void> {
  for (;;) {
    await run.waitForIdle();
    if (run.stopped()) return;
    const next = nextFolderToPicture(run.listed(), { readable: run.readable, first: run.first(), settled: run.settled });
    const rootPath = next?.desktopRootPath;
    if (!next || !rootPath) return;
    // Failed or over the cap, the row keeps its placeholder; the folder's next open pictures it.
    const read = await run.readFolder(rootPath).catch((error: unknown) => {
      reportWebviewError('unhandledrejection', error);
      return null;
    });
    if (run.stopped()) return;
    run.settled.add(rootPath);
    if (read?.outcome !== 'read') continue;
    try {
      await run.record(next, { ...read.contents, mapSummary: read.mapSummary });
      if (run.stopped()) return;
      await run.refresh();
    } catch (error) {
      // The row keeps its placeholder; the folder's next open writes its picture.
      reportWebviewError('unhandledrejection', error);
    }
  }
}

/** Resolves once the page is visible and the browser reports an idle period, or at once when `signal` aborts. */
export function waitForPageIdle(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    let idle: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const done = () => {
      signal.removeEventListener('abort', done);
      document.removeEventListener('visibilitychange', onVisibility);
      if (idle !== null) cancelIdleCallback(idle);
      if (timer !== null) clearTimeout(timer);
      resolve();
    };
    const askIdle = () => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(done, { timeout: 2000 });
      else timer = setTimeout(done, 0);
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', onVisibility);
      askIdle();
    };
    signal.addEventListener('abort', done, { once: true });
    if (document.visibilityState === 'hidden') document.addEventListener('visibilitychange', onVisibility);
    else askIdle();
  });
}
