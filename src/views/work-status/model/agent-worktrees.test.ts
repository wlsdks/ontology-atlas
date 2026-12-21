import { describe, expect, it } from 'vitest';

import type { WorkStatusSnapshot, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import { buildWorkTracks } from '@/shared/lib/work-status/work-tracks';

import { agentWorktreesOf } from './agent-worktrees';

function row(id: string, patch: Partial<WorktreeRow> = {}): WorktreeRow {
  return {
    id,
    path: `/repo/.claude/worktrees/${id}`,
    branch: `feat/${id}`,
    head: 'abc',
    mainCheckout: false,
    missing: false,
    standing: 'ahead',
    ahead: 2,
    lastCommitAt: 1_795_260_000,
    lastCommitAuthor: 'stark',
    lock: null,
    acpPid: null,
    agentProcesses: [],
    ...patch,
  };
}

const lock = (state: 'live' | 'stale') => ({ state, tool: 'claudeCode' as const, agentId: 'a1', pid: 100, sessionStartedAt: 1_000, lockedAt: 10 });

function tracksOf(worktrees: WorktreeRow[]) {
  const snapshot: WorkStatusSnapshot = { status: 'ready', root: '/repo', repository: 'owner/repo', host: 'github.com', baseBranch: 'main', worktrees };
  return buildWorkTracks(snapshot);
}

const keysOf = (tracks: ReturnType<typeof tracksOf>) =>
  [...tracks.sessions.flatMap((session) => session.tracks), ...tracks.unheld, ...tracks.stuck, ...tracks.merged].map((track) => track.key).sort();

describe('agentWorktreesOf', () => {
  it('keeps the worktrees a live session holds or an agent works in, and counts the ended, merged and idle ones for the folded line', () => {
    const all = tracksOf([
      row('held', { lock: lock('live') }),
      row('codex', { agentProcesses: [{ pid: 300, tool: 'codex', startedAt: 3_000, terminal: null }] }),
      row('ended', { lock: lock('stale') }),
      row('merged', { standing: 'merged', ahead: 0 }),
      row('idle'),
    ]);
    const working = agentWorktreesOf(all);
    expect(keysOf(working.tracks)).toEqual(['codex', 'held']);
    expect(working.without).toBe(3);
    expect(working.withoutMerged).toBe(1);
  });

  it('keeps a merged worktree while an agent still works in it', () => {
    const all = tracksOf([
      row('merged-at-work', { standing: 'merged', ahead: 0, agentProcesses: [{ pid: 301, tool: 'codex', startedAt: 3_000, terminal: null }] }),
      row('merged-left', { standing: 'merged', ahead: 0 }),
    ]);
    const working = agentWorktreesOf(all);
    expect(keysOf(working.tracks)).toEqual(['merged-at-work']);
    expect(working.without).toBe(1);
    expect(working.withoutMerged).toBe(1);
  });

  it('leaves the tracks as they are when every worktree has an agent', () => {
    const all = tracksOf([row('held', { lock: lock('live') })]);
    expect(agentWorktreesOf(all)).toEqual({ tracks: all, without: 0, withoutMerged: 0 });
  });
});
