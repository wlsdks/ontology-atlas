import { gitRepositoryChanges } from "@/shared/lib/git/repository/changes";
import { gitStopped } from "@/shared/lib/git/repository/merge";

import type { RepositoryRead } from "./read-changes";

/** Reads what Git was stopped in with the files every time, so nothing remembers a merge as ready. */
export async function readRepository(vaultPath: string): Promise<RepositoryRead | null> {
  const files = await gitRepositoryChanges(vaultPath);
  return files && { ...files, stopped: files.operation === null ? null : await gitStopped(vaultPath) };
}
