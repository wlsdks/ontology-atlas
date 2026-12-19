import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';
import enMessages from '../../../../messages/en.json';
import type { WorkStatusSnapshot, WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import { buildWorkTracks, planRooms, withActivity } from '@/shared/lib/work-status/work-tracks';
import type { BuildingLive } from '../model/room-live';
import { RoomPanel } from './RoomPanel';
import { useRoomCopy } from './use-room-copy';

const NOW_MS = 1_795_260_000_000;
const worktree: WorktreeRow = {
  id: 'a', path: '/repo/a', branch: 'feat/a', head: 'abc', mainCheckout: false, missing: false, standing: 'ahead', ahead: 1,
  lastCommitAt: NOW_MS / 1000 - 60, lastCommitAuthor: 'stark', lock: null, acpPid: null,
  agentProcesses: [{ pid: 7, tool: 'claudeCode', startedAt: NOW_MS / 1000 - 600 }],
};
const snapshot: WorkStatusSnapshot = { status: 'ready', root: '/repo', repository: 'repo', host: 'github.com', baseBranch: 'main', worktrees: [worktree] };
/** What a room holds when Git did not answer for its worktree: Rust's shape for a failed `git log` and `git status`. */
const NOT_READ: WorktreeActivity = { stamp: '', commits: null, onBase: false, uncommitted: null, latestFile: null, files: [] };

function live(pulse: BuildingLive['pulse']['status']): BuildingLive {
  return {
    sessions: { sessionsByPid: new Map(), listedIn: new Map(), since: new Map() },
    namesByPid: new Map(),
    pulse: { status: pulse, worktrees: new Map(), flashes: new Map(), nowMs: NOW_MS },
    load: { status: 'off', sample: null },
  };
}

function Panel({ activity, pulse }: { activity: WorktreeActivity | null; pulse: BuildingLive['pulse']['status'] }) {
  const copy = useRoomCopy('main', NOW_MS);
  const base = buildWorkTracks(snapshot);
  const tracks = activity ? withActivity(base, new Map([['a', activity]])) : base;
  const room = planRooms(tracks, NOW_MS).stage[0];
  return <RoomPanel room={room} live={live(pulse)} tracks={tracks} copy={copy} id="panel" onClose={() => {}} />;
}

const show = (activity: WorktreeActivity | null, pulse: BuildingLive['pulse']['status'] = 'off') =>
  render(<IntlProvider locale="en" messages={enMessages}><Panel activity={activity} pulse={pulse} /></IntlProvider>);

describe('a room whose reads failed', () => {
  it('says its files and commits were not read, never that they are still being read', () => {
    show(NOT_READ);
    expect(screen.getByTestId('work-room-panel-files-title')).toHaveTextContent(enMessages.workStatus.git.unread);
    expect(screen.getByText(enMessages.workStatus.panel.unreadHint)).toBeInTheDocument();
    expect(screen.getByText(enMessages.workStatus.panel.commitsUnread)).toBeInTheDocument();
    expect(screen.queryByText(enMessages.workStatus.panel.reading)).toBeNull();
  });

  it('still says reading before the first answer', () => {
    show(null);
    expect(screen.getAllByText(enMessages.workStatus.panel.reading).length).toBeGreaterThan(0);
    expect(screen.queryByText(enMessages.workStatus.git.unread)).toBeNull();
  });

  it('says the file-change pulse failed instead of reading', () => {
    show(NOT_READ, 'failed');
    expect(screen.getByTestId('work-room-panel-pulse-failed')).toHaveTextContent(enMessages.workStatus.pulse.failed);
  });
});
