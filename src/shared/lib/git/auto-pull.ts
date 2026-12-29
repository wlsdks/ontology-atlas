import type { AutoPullMove, AutoPullNeed, AutoPullNewsNow, AutoPullNow, AutoPullState, AutoPullStopped, MainPlace, UnfinishedAct } from '@/shared/contract/git-auto-pull';
import { offer, press } from '@/shared/lib/atlas-client/act';
import { call } from '@/shared/lib/atlas-client/call';
import { openStream } from '@/shared/lib/atlas-client/open-stream';

export type { AutoPullMove, AutoPullNeed, AutoPullNewsNow, AutoPullNow, AutoPullState, AutoPullStopped, MainPlace, UnfinishedAct };

/**
 * Whether `main` of this repository is brought up to date by itself, what that waits for, and its last
 * moves. Read it as a repository opens, after each notice of `followAutoPull`, and after a Fetch, Pull or
 * Push of the person, which may end a refused sign-in.
 */
export const readAutoPull = (vaultPath: string) => call('auto_pull_read', { vaultPath });

/** The button says it all, so the offer is pressed at once. The first check follows by itself. */
export async function setAutoPull(vaultPath: string, isOn: boolean) {
  const offered = await offer('auto_pull_set', { vaultPath, isOn });
  return offered.kind === 'ok' ? press(offered.value) : offered;
}

/** The person saw the newest move: `brought` becomes `current`. */
export const markAutoPullSeen = (vaultPath: string) => call('auto_pull_seen', { vaultPath });

/**
 * Tells at once, and whenever the state of some repository changed, until the function it returns is
 * called. `needsPerson` holds the rows for Needs you.
 */
export function followAutoPull(onNews: (now: AutoPullNewsNow) => void, onFailed: () => void): () => void {
  return openStream('auto_pull_news', {}, { onSnapshot: onNews, onItem: onNews, onFailed });
}

/**
 * The person's own ask: it ends the pause after a refused sign-in or a failed fetch, and asks origin now,
 * whatever branch is open. It answers at once; what came of it is told by `followAutoPull`.
 */
export const askAutoPull = (vaultPath: string) => call('auto_pull_ask', { vaultPath });

/** After an act of the page that changed this repository, so that the state is not a minute old. No network. */
export const lookAutoPull = (vaultPath: string) => call('auto_pull_look', { vaultPath });
