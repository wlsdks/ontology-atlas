import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useMapReadingContext } from '@/shared/lib/navigation/map-reading-context';

const on = vi.hoisted(() => ({ folder: null as object | null, pathname: '/en/changes/', asked: null as string | null }));
vi.mock('@tanstack/react-router', () => ({
  useLocation: ({ select }: { select: (location: { pathname: string }) => unknown }) => select({ pathname: on.asked ?? on.pathname }),
}));
vi.mock('../vault-provider/LocalVaultProvider', () => ({ useLocalVault: () => ({ handle: on.folder }) }));
vi.mock('@/shared/lib/navigation/use-committed-address', () => ({ useCommittedAddress: () => ({ pathname: on.pathname, searchString: '' }) }));

import { useMapAddress } from './use-map-address';

const MAP = '/$locale/topology/';
const leaveAt = (folder: object, place: Record<string, string>) => {
  const context = renderHook(() => useMapReadingContext(folder));
  act(() => context.result.current.leaveAt(place));
  context.unmount();
};

describe('useMapAddress', () => {
  beforeEach(() => {
    on.folder = {};
    on.pathname = '/en/changes/';
    on.asked = null;
  });

  it.each([
    [{ lens: 'workarounds', lensPlace: 'folder:src/legacy' }],
    [{ mode: 'path', pathFrom: 'capability:a', pathTo: 'capability:b' }],
    [{ realm: 'domain:orders', open: 'domain:orders' }],
    [{ recent: '7', p: 'capability:a' }],
  ])('leads back to %o from another screen', (place) => {
    leaveAt(on.folder!, place);
    expect(renderHook(useMapAddress).result.current).toEqual({ to: MAP, search: place });
  });

  it('leads to the whole map from the map itself, before it was opened, and in another folder', () => {
    expect(renderHook(useMapAddress).result.current).toEqual({ to: MAP });
    leaveAt(on.folder!, { lens: 'workarounds' });
    on.pathname = '/en/topology/';
    expect(renderHook(useMapAddress).result.current).toEqual({ to: MAP });
    on.pathname = '/en/changes/';
    on.folder = {};
    expect(renderHook(useMapAddress).result.current).toEqual({ to: MAP });
  });

  it('leads back to the place while the map still shows and another screen is on its way', () => {
    leaveAt(on.folder!, { p: 'capability:a' });
    on.pathname = '/en/topology/';
    on.asked = '/en/git/';
    expect(renderHook(useMapAddress).result.current).toEqual({ to: MAP, search: { p: 'capability:a' } });
  });
});
