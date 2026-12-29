import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { createJudge, createSwitchedRead } from "@/shared/lib/work-status/late-read";
import type { WorktreeNow } from "@/shared/lib/work-status/read-when-changed";
import { pauseFilePulse, readOpenWorktree, setFilePulseRead } from "@/shared/lib/work-status/tauri-work-status";

import { folderMemory } from "./folder-memory";

/** How often the page asks a watched worktree whether anything changed; Rust answers from stats and memory. */
export const LOOK_MS = 2_000;

/** The worktrees of the folder's repository where files change now, by id, as the last look told it. */
const changing = folderMemory<{ ids: readonly string[] }>("git-changing-worktrees", { ids: [] });
export const useChangingWorktrees = (vaultPath: string): readonly string[] => changing.use(vaultPath)[0].ids;
function tellChanging(vaultPath: string, ids: readonly string[]) {
  const before = changing.of(vaultPath).ids;
  if (before.length !== ids.length || before.some((id, at) => id !== ids[at])) changing.change(vaultPath, { ids });
}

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
  let isResting = false;
  const ask = async (): Promise<WorktreeNow> => {
    const reply = isPulseOn ? await switched.ask(() => readOpenWorktree(vaultPath)) : judge(await readOpenWorktree(vaultPath));
    if (reply.kind !== "ok" || !reply.value) {
      tellChanging(vaultPath, []);
      return UNTOLD;
    }
    const { stamp, watchedSinceAt, lastChangeAt, changingWorktreeIds } = reply.value;
    // An answer that comes after the page went to rest would leave a mark that nobody takes away.
    if (!isResting) tellChanging(vaultPath, changingWorktreeIds);
    return { stamp, watchedSinceMs: epochOf(watchedSinceAt), lastChangeAtMs: epochOf(lastChangeAt) };
  };
  return {
    known: () => known,
    look: async () => {
      isResting = false;
      known = await ask().catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return UNTOLD;
      });
      return known;
    },
    rest: () => {
      isResting = true;
      // Nothing is watched from here on, so nothing may go on moving.
      tellChanging(vaultPath, []);
      if (isPulseOn) void pauseFilePulse();
    },
  };
}
