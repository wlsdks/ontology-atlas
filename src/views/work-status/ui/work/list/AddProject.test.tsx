import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { invokeOf } from '@/tests/helpers/fake-operations';
import en from '../../../../../../messages/en.json';
import { AddProject } from './AddProject';

const native = vi.hoisted(() => ({ invoke: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error('nothing answers')) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), isTauri: () => true, invoke: (command: string, input?: unknown) => native.invoke(command, input) }));
const disk = vi.hoisted(() => ({ recent: [] as string[], pick: async (): Promise<string | null> => null }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-project-source', async (original) => ({ ...(await original<object>()), pickTauriSourceDirectory: () => disk.pick() }));

native.invoke = invokeOf({ vault_recent_projects: () => ({ folders: disk.recent }) });
const words = en.workStatus.startWork.list;
const onAdd = vi.fn();
const openMenu = async () => {
  render(<IntlProvider locale="en" messages={en}><AddProject shown={[{ path: '/dev/shop' }]} onAdd={onAdd} /></IntlProvider>);
  fireEvent.click(screen.getByTestId('work-add-project'));
  return screen.findByTestId('work-add-project-menu');
};

afterEach(() => {
  cleanup();
  onAdd.mockReset();
  Object.assign(disk, { recent: [], pick: async () => null });
});

it('offers what was opened before, but no project the list has nor a folder inside one', async () => {
  disk.recent = ['/dev/blog', '/dev/shop', '/dev/shop/docs', '/dev/shop-api'];
  await openMenu();
  expect(screen.getAllByTestId('work-recent-project').map(({ title }) => title)).toEqual(['/dev/blog', '/dev/shop-api']);
  fireEvent.click(screen.getAllByTestId('work-recent-project')[1]!);
  expect(onAdd).toHaveBeenCalledWith('/dev/shop-api');
  await waitFor(() => expect(screen.getByTestId('work-add-project')).toHaveAttribute('aria-expanded', 'false'));
});

it('adds nothing where the panel was closed, and says why where the folder cannot be one', async () => {
  const menu = await openMenu();
  expect(menu).not.toHaveTextContent(words.recentProjects);
  fireEvent.click(screen.getByTestId('work-pick-folder'));
  await Promise.resolve();
  disk.pick = () => Promise.reject(new Error('source-root-rejected:home'));
  fireEvent.click(screen.getByTestId('work-pick-folder'));
  expect(await screen.findByRole('alert')).toHaveTextContent(words.notAProject);
  expect(onAdd).not.toHaveBeenCalled();
});
