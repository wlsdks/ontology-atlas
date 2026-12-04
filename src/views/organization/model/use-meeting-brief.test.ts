import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const reads = vi.hoisted(() => ({
  rooms: [] as string[][],
  pending: [] as Array<() => void>,
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', () => ({
  nativeOrganizationMeetingBrief: (_rootPath: string, room: string[]) => {
    reads.rooms.push([...room]);
    return new Promise((resolve) => {
      reads.pending.push(() => resolve({ seats: [], room, betweenThem: [], people: [] }));
    });
  },
}));

import { useMeetingBrief } from './use-meeting-brief';

async function answerReads() {
  await act(async () => {
    for (const answer of reads.pending.splice(0)) answer();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function render(room: string[], turnRunning = false) {
  return renderHook(({ room: shownRoom, running }) => useMeetingBrief('/acme', shownRoom, running), {
    initialProps: { room, running: turnRunning },
  });
}

describe('useMeetingBrief asks for the brief when the view opens and when the room changes', () => {
  beforeEach(() => {
    reads.rooms = [];
    reads.pending = [];
  });

  it('reads on opening and again for a changed room, and not for the same room twice', async () => {
    const hook = render(['a']);
    await answerReads();
    hook.rerender({ room: ['a'], running: false });
    hook.rerender({ room: ['a', 'b'], running: false });
    await answerReads();
    expect(reads.rooms).toEqual([['a'], ['a', 'b']]);
    expect(hook.result.current.brief?.room).toEqual(['a', 'b']);
  });

  it('does not read while a turn of the folder runs, however the room changes, and reads once when it ends', async () => {
    const hook = render(['a']);
    await answerReads();
    hook.rerender({ room: ['a'], running: true });
    hook.rerender({ room: ['a', 'b'], running: true });
    hook.rerender({ room: ['b'], running: true });
    expect(reads.rooms).toEqual([['a']]);
    expect(hook.result.current.brief?.room).toEqual(['a']);
    hook.rerender({ room: ['b'], running: false });
    expect(reads.rooms).toEqual([['a'], ['b']]);
  });

  it('keeps one read in flight: ticks meanwhile are read once after it, with the room as it is then', async () => {
    const hook = render(['a']);
    hook.rerender({ room: ['a', 'b'], running: false });
    hook.rerender({ room: ['a', 'b', 'c'], running: false });
    expect(reads.rooms).toEqual([['a']]);
    await answerReads();
    expect(reads.rooms).toEqual([['a'], ['a', 'b', 'c']]);
    // The first answer was for a room the person had already left.
    expect(hook.result.current.brief).toBeNull();
    await answerReads();
    expect(hook.result.current.brief?.room).toEqual(['a', 'b', 'c']);
  });
});
