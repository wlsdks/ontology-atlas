import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { OpenProject, ProjectMap, SmallMap } from '@/shared/contract/projects-folder';
import { waitFor } from '@/tests/helpers/wait-for';

import { useSmallMaps } from './use-small-maps';

const app = vi.hoisted(() => ({ of: vi.fn() }));
vi.mock('@/shared/lib/projects-folder/tauri-projects-folder', () => ({ smallMapOf: app.of }));

const project = (name: string, isGone = false): OpenProject => ({ name, path: `/dev/${name}`, above: '', isGone });
const small: SmallMap = { project: { x: 0, y: 0, radius: 100 }, domains: [], capabilities: [], holds: [], needs: [] };
const ok = (value: ProjectMap) => ({ kind: 'ok', value });
const drawn = ok({ map: '/dev/a/atlas', small });
const failed = { kind: 'failed', failure: { code: 'deadline-passed' } };

let visibility: DocumentVisibilityState = 'visible';
const turn = (to: DocumentVisibilityState) => act(async () => {
  visibility = to;
  document.dispatchEvent(new Event('visibilitychange'));
});
const asked = () => app.of.mock.calls.map(([path]) => path as string);

beforeEach(() => {
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  app.of.mockReset().mockResolvedValue(drawn);
  renderHook(() => useSmallMaps([])).unmount();
});
afterEach(() => void vi.restoreAllMocks());

it('says of each what it is', async () => {
  const answers: Record<string, unknown> = { '/dev/a': drawn, '/dev/b': ok({ map: null, small: null }), '/dev/c': ok({ map: '/dev/c', small: null }), '/dev/d': failed };
  app.of.mockImplementation(async (path: string) => answers[path]);
  const { result } = renderHook(() => useSmallMaps(['a', 'b', 'c', 'd'].map((name) => project(name))));
  expect(result.current('/dev/a').kind).toBe('reading');
  await waitFor(() => expect(['a', 'b', 'c', 'd'].map((name) => result.current(`/dev/${name}`).kind)).toEqual(['drawn', 'no-map', 'too-large', 'unread']));
});

it('reads one at a time, and none that is gone', async () => {
  const held: ((value: unknown) => void)[] = [];
  app.of.mockImplementation(() => new Promise((resolve) => held.push(resolve)));
  renderHook(() => useSmallMaps([project('a'), project('gone', true), project('b')]));
  await waitFor(() => expect(asked()).toEqual(['/dev/a']));
  await act(async () => held[0]!(drawn));
  expect(asked()).toEqual(['/dev/a', '/dev/b']);
});

it('reads nothing while the window is hidden, and goes on when it is seen', async () => {
  const held: ((value: unknown) => void)[] = [];
  app.of.mockImplementation(() => new Promise((resolve) => held.push(resolve)));
  renderHook(() => useSmallMaps([project('a'), project('b')]));
  await waitFor(() => expect(asked()).toEqual(['/dev/a']));
  await turn('hidden');
  await act(async () => held[0]!(drawn));
  expect(asked()).toEqual(['/dev/a']);
  await turn('visible');
  await act(async () => held[1]!(drawn));
  expect(asked()).toEqual(['/dev/a', '/dev/a', '/dev/b']);
});

it('reads nothing again on a quick return or another order, and one that was drawn stays where it cannot be read', async () => {
  const { result, rerender } = renderHook(({ names }) => useSmallMaps(names.map((name) => project(name))), { initialProps: { names: ['a', 'b'] } });
  await waitFor(() => expect(result.current('/dev/b').kind).toBe('drawn'));
  rerender({ names: ['b', 'a'] });
  await turn('hidden');
  await turn('visible');
  expect(asked()).toHaveLength(2);
  app.of.mockResolvedValue(failed);
  rerender({ names: ['a'] });
  await waitFor(() => expect(asked()).toHaveLength(3));
  expect(result.current('/dev/a').kind).toBe('drawn');
  expect(result.current('/dev/b').kind, 'one that is closed is let go').toBe('reading');
});
