import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { endingLosesWords } from '@/shared/lib/navigation/unsaved-text';

import { useGitSnapshot } from './use-git-snapshot';

const openScreen = () => renderHook(() => useGitSnapshot({
  vaultPath: '/work/shop',
  remoteState: 'no-remote',
  refresh: async () => {},
  failureLookup: { t: () => '', has: () => false } as never,
  setSelectionChoice: vi.fn(),
  setSelectedPath: vi.fn(),
  setFollowed: vi.fn(),
}));

it('holds a typed commit message after its screen is gone, so quitting asks, and not an empty one', () => {
  const first = openScreen();
  expect(endingLosesWords()).toBe(false);
  act(() => first.result.current.setSnapshotMessage('Name the refund'));
  first.unmount();
  expect(endingLosesWords()).toBe(true);
  const back = openScreen();
  expect(back.result.current.snapshotMessage).toBe('Name the refund');
  act(() => back.result.current.setSnapshotMessage(''));
  expect(endingLosesWords()).toBe(false);
});
