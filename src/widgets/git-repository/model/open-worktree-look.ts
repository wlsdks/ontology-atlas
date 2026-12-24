import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { createJudge, createSwitchedRead } from "@/shared/lib/work-status/late-read";
import type { WorktreeNow } from "@/shared/lib/work-status/read-when-changed";
import { pauseFilePulse, readOpenWorktree, setFilePulseRead } from "@/shared/lib/work-status/tauri-work-status";

/** How often the page asks a watched worktree whether anything changed; Rust answers from stats and memory. */
export const LOOK_MS = 2_000;

/** Nothing told, so the worktree is read at the pace of one nobody watches. */
export const UNTOLD: WorktreeNow = { stamp: undefined, watchedSinceMs: null, lastChangeAtMs: null };

const epochOf = (moment: string | null) => (moment === null ? null : Date.parse(moment));

export interface OpenWorktreeLook {
  /** What the last look told. */
  known: () => WorktreeNow;
  look: () => Promise<WorktreeNow>;
  /** The page is behind another window or gone: the watcher ends, and what it counted stays. */
  rest: () => void;
}

/** The looks at the open folder's worktree. With the pulse off nothing is watched, and the stamp alone tells. */
export function createOpenWorktreeLook(vaultPath: string, isPulseOn: boolean): OpenWorktreeLook {
  const switched = createSwitchedRead(() => setFilePulseRead(true), LOOK_MS);
  const judge = createJudge(LOOK_MS);
  let known = UNTOLD;
  const ask = async (): Promise<WorktreeNow> => {
    const reply = isPulseOn ? await switched.ask(() => readOpenWorktree(vaultPath)) : judge(await readOpenWorktree(vaultPath));
    if (reply.kind !== "ok" || !reply.value) return UNTOLD;
    const { stamp, watchedSinceAt, lastChangeAt } = reply.value;
    return { stamp, watchedSinceMs: epochOf(watchedSinceAt), lastChangeAtMs: epochOf(lastChangeAt) };
  };
  return {
    known: () => known,
    look: async () => {
      known = await ask().catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return UNTOLD;
      });
      return known;
    },
    rest: () => {
      if (isPulseOn) void pauseFilePulse();
    },
  };
}
