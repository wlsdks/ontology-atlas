import type { Track, WorkTracks } from '@/shared/lib/work-status/work-tracks';

const atWork = (list: Track[]) => list.filter((track) => track.running);

/**
 * Agents' Working group: the worktrees an agent is in now, each held by a live session or with an
 * agent program at work in it, merged or not. A worktree no agent is in (a session that ended, a
 * merged branch left behind, one nobody works in) leaves the group; `without` counts them for the
 * folded line under it, which draws them as before once opened, and `withoutMerged` the ones among
 * them already merged, which Clean up merged would take.
 */
export function agentWorktreesOf(tracks: WorkTracks): { tracks: WorkTracks; without: number; withoutMerged: number } {
  const stuck = atWork(tracks.stuck);
  const unheld = atWork(tracks.unheld);
  const merged = atWork(tracks.merged);
  const withoutMerged = tracks.merged.length - merged.length;
  const without = tracks.stuck.length + tracks.unheld.length - stuck.length - unheld.length + withoutMerged;
  if (without === 0) return { tracks, without, withoutMerged };
  return { tracks: { ...tracks, stuck, unheld, merged }, without, withoutMerged };
}
