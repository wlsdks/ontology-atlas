import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { codedFailure } from '@/shared/lib/failures/failure-code';
import {
  checkHarnessImproveNow,
  chooseHarnessImproveMemoryFolder,
  dismissHarnessImprove,
  harnessImproveAvailable,
  keepHarnessImprove,
  markHarnessImproveNoticeShown,
  readHarnessImproveState,
  restoreHarnessImprove,
  subscribeHarnessImproveChanged,
  undoHarnessImprove,
  type HarnessImproveDismissMode,
  type HarnessImproveKeptRow,
  type HarnessImproveKind,
  type HarnessImproveState,
} from '@/shared/lib/harness-improve/tauri-harness-improve';

/**
 * `unavailable`: no repository, or the web. A re-read keeps the last state on screen as `ready`
 * until the new one arrives; only a first read or another repository shows `loading`.
 */
export type HarnessImproveLoad =
  | { status: 'unavailable' }
  | { status: 'loading' }
  | { status: 'ready'; state: HarnessImproveState }
  | { status: 'failed'; error: unknown };

/** Each action rejects with Rust's error (Keep and Undo: a `HarnessImproveWriteError`), then re-reads. */
export interface HarnessImproveActions {
  keep: (kind: HarnessImproveKind, locale: string) => Promise<HarnessImproveKeptRow>;
  undo: (keepId: string) => Promise<void>;
  dismiss: (kind: HarnessImproveKind, mode: HarnessImproveDismissMode) => Promise<void>;
  restore: (kind: HarnessImproveKind) => Promise<void>;
  chooseMemoryFolder: (folderId: string) => Promise<void>;
  checkNow: () => Promise<void>;
  noticeShown: () => Promise<void>;
  reload: () => void;
}

export interface HarnessImprove {
  load: HarnessImproveLoad;
  actions: HarnessImproveActions;
}

/** Improve's state for one repository, read again on every `harness-improve-changed`. */
export function useHarnessImprove(repoRoot: string | null): HarnessImprove {
  const usable = repoRoot !== null && harnessImproveAvailable();
  const [loaded, setLoaded] = useState<{ root: string; load: HarnessImproveLoad } | null>(null);
  const latestRead = useRef(0);

  const reload = useCallback(() => {
    if (!usable || repoRoot === null) return;
    const read = ++latestRead.current;
    readHarnessImproveState(repoRoot).then(
      (state) => {
        if (read === latestRead.current) setLoaded({ root: repoRoot, load: { status: 'ready', state } });
      },
      (error: unknown) => {
        if (read === latestRead.current) setLoaded({ root: repoRoot, load: { status: 'failed', error } });
      },
    );
  }, [repoRoot, usable]);

  useEffect(() => {
    if (!usable) return undefined;
    reload();
    const stop = subscribeHarnessImproveChanged(() => reload());
    return () => {
      stop();
      latestRead.current += 1;
    };
  }, [reload, usable]);

  const actions = useMemo<HarnessImproveActions>(() => {
    /** Runs one command for this repository, then re-reads whether it succeeded or not. */
    const run = async <T>(command: (root: string) => Promise<T>): Promise<T> => {
      if (repoRoot === null) throw codedFailure('harness-source-missing');
      try {
        return await command(repoRoot);
      } finally {
        reload();
      }
    };
    return {
      keep: (kind, locale) => run((root) => keepHarnessImprove(root, kind, locale)),
      undo: (keepId) => run((root) => undoHarnessImprove(root, keepId)),
      dismiss: (kind, mode) => run((root) => dismissHarnessImprove(root, kind, mode)),
      restore: (kind) => run((root) => restoreHarnessImprove(root, kind)),
      chooseMemoryFolder: (folderId) => run((root) => chooseHarnessImproveMemoryFolder(root, folderId)),
      checkNow: () => run(checkHarnessImproveNow),
      noticeShown: () => run(markHarnessImproveNoticeShown),
      reload,
    };
  }, [repoRoot, reload]);

  let load: HarnessImproveLoad;
  if (!usable) load = { status: 'unavailable' };
  else if (loaded === null || loaded.root !== repoRoot) load = { status: 'loading' };
  else load = loaded.load;
  return { load, actions };
}
