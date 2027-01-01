import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { Opened, OpenProject } from '@/shared/contract/projects-folder';
import { waitFor } from '@/tests/helpers/wait-for';

import { projectAround, readOpenChoice, useFollowOpenChoice, useFollowPlaces, useOpenChoice } from './open-choice';

const app = vi.hoisted(() => ({ opened: vi.fn(), reopen: vi.fn(), exists: vi.fn() }));
vi.mock('@/shared/lib/projects-folder/tauri-projects-folder', () => ({ projectsOpened: app.opened, reopenProjectsOf: app.reopen }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({ tauriVaultPathExists: app.exists }));

const project = (path: string): OpenProject => ({ name: path.split(/[\\/]/).at(-1)!, path, above: '', isGone: false });
const choice = (paths: string[], isLooking = false): Opened => ({ folder: '/dev', projects: paths.map(project), moved: [], new: [], isLooking, isKept: true });

/** What the desk has; an answer tells it only where it is newer. */
let desk: { number: number; opened: Opened | null } = { number: 0, opened: null };
const tell = (opened: Opened | null) => void (desk = { number: desk.number + 1, opened });
beforeEach(async () => {
  tell(null);
  app.opened.mockReset().mockImplementation(async (after: number) => ({ kind: 'ok', value: { number: desk.number, opened: desk.number > after ? desk.opened : null } }));
  app.reopen.mockReset().mockResolvedValue({ kind: 'ok', value: null });
  await readOpenChoice();
  app.opened.mockClear();
});

it('finds the project a place stands in, the inner one of two, and none beside it', () => {
  const opened = choice(['/dev/shop', '/dev/shop/api', 'C:\\dev\\blog']);
  const around = (place: string | null) => projectAround(opened, place)?.path;
  expect(around('/dev/shop/api/atlas')).toBe('/dev/shop/api');
  expect(around('/dev/shop')).toBe('/dev/shop');
  expect(around('/dev/shop-web')).toBeUndefined();
  expect(around('C:\\dev\\blog\\atlas')).toBe('C:\\dev\\blog');
  expect(around(null)).toBeUndefined();
});

it('keeps what was told while nothing is newer or the question fails', async () => {
  tell(choice(['/dev/a']));
  const { result } = renderHook(useOpenChoice);
  await act(async () => void (await readOpenChoice()));
  expect(result.current?.projects).toHaveLength(1);
  await act(async () => void (await readOpenChoice()));
  expect(result.current?.projects).toHaveLength(1);
  app.opened.mockResolvedValueOnce({ kind: 'failed', failure: {} });
  await act(async () => void (await readOpenChoice()));
  expect(result.current?.projects).toHaveLength(1);
  tell(null);
  await act(async () => void (await readOpenChoice()));
  expect(result.current).toBeNull();
});

it('asks for the choice of before by the folder in front, once, and not where it is open', async () => {
  app.reopen.mockImplementation(async () => {
    tell(choice(['/dev/a', '/dev/b']));
    return { kind: 'ok', value: null };
  });
  const { result, rerender } = renderHook(({ inFront }: { inFront: string | null }) => {
    useFollowOpenChoice(inFront);
    return useOpenChoice();
  }, { initialProps: { inFront: null as string | null } });
  await act(async () => {});
  expect(app.reopen).not.toHaveBeenCalled();
  rerender({ inFront: '/dev/a/atlas' });
  await waitFor(() => expect(result.current?.projects).toHaveLength(2));
  rerender({ inFront: '/dev/b' });
  await act(async () => {});
  expect(app.reopen).toHaveBeenCalledExactlyOnceWith('/dev/a/atlas');
});

it('reads it again when the person comes back to the window', async () => {
  const { result } = renderHook(() => {
    useFollowOpenChoice(null);
    return useOpenChoice();
  });
  await act(async () => {});
  tell(choice(['/dev/a']));
  await act(async () => void window.dispatchEvent(new Event('focus')));
  expect(result.current?.projects).toHaveLength(1);
});

it('looks again as the window is come back to only where a project left its place, and tells it once the look is over', async () => {
  const there = new Set(['/dev/a', '/dev/b']);
  app.exists.mockReset().mockImplementation(async (path: string) => there.has(path) ? true : Promise.reject('No such file or directory (os error 2)'));
  tell(choice(['/dev/a', '/dev/b']));
  const { result } = renderHook(() => {
    useFollowPlaces();
    return useOpenChoice();
  });
  await waitFor(() => expect(app.exists).toHaveBeenCalledTimes(2));
  await act(async () => void window.dispatchEvent(new Event('focus')));
  expect(app.reopen, 'each is where it was').not.toHaveBeenCalled();
  there.delete('/dev/b');
  app.reopen.mockImplementation(async () => {
    tell({ ...choice(['/dev/a']), projects: [project('/dev/a'), { ...project('/dev/b'), isGone: true }] });
    return { kind: 'ok', value: null };
  });
  await act(async () => void window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(result.current?.projects[1]?.isGone).toBe(true));
  await act(async () => void window.dispatchEvent(new Event('focus')));
  expect(app.reopen, 'one that stays away is looked for once').toHaveBeenCalledExactlyOnceWith('/dev/b');
});
