import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Look, Opened, OpenProject, Project } from '@/shared/contract/projects-folder';
import { holdRunning } from '@/shared/lib/navigation/running-things';
import type { PickedProjects } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { invokeOf, type ActFakes, type OperationFakes } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';

import failures from '../../../../messages/en/failures.json';
import projects from '../../../../messages/en/projects.json';
import { readOpenChoice } from '../../../features/projects-folder/model/open-choice';
import { PickedProjectsWindow } from './PickedProjectsWindow';

const runtime = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: runtime.invoke, Channel: class {} }));
const vault = vi.hoisted(() => ({ pickedProjects: null as unknown, dismissPickedProjects: vi.fn(), open: vi.fn(), openAt: vi.fn(), handle: null as unknown, status: 'idle' }));
const screenOn = vi.hoisted(() => ({ pathname: '/en/topology', navigate: vi.fn() }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({ ...(await importOriginal<object>()), useNavigate: () => screenOn.navigate }));
vi.mock('@/shared/lib/navigation/use-committed-address', () => ({ useCommittedAddress: () => ({ pathname: screenOn.pathname, searchString: '' }) }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({ ...(await importOriginal<object>()), getTauriVaultRootPath: (handle: { root: string }) => handle.root }));
vi.mock('@/entities/vault-session', () => ({ useLocalVault: () => ({ ...vault }) }));

const planted = (name: string): Project => ({ name, path: `/dev/${name}`, above: '', hasGit: true, worktrees: 0, isHere: true, isTicked: true, facts: { kind: 'not-read' } });
const openOne = (name: string, isGone: boolean): OpenProject => ({ name, path: `/dev/${name}`, above: '', isGone });
const left = (...of: OpenProject[]): Opened => ({ folder: '/dev', projects: of, moved: [], new: [], isLooking: false, isKept: true });

let opened: Opened | null = null;
let looks: Look | null = null;
let asOne: () => Promise<{ path: string }> = async () => ({ path: '/dev/one' });
let whenOpened: Promise<void> | null = null;
/** The projects a map is in. */
let mapped: readonly string[] = [];
let change: ActFakes['projects_folder_change'];
let pick = 0;
/** Each answer about what is open is newer than the one before. */
let number = 0;

function show(picked: PickedProjects) {
  vault.pickedProjects = { ...picked, pick: (pick += 1) };
  const fakes: OperationFakes = {
    projects_folder_seen: ({ after }) => ({
      number: 1,
      look: after !== 0 ? null : looks ?? { kind: 'several', found: { projects: [planted('a'), planted('b')], stage: { kind: 'done', ended: 'whole' }, looked: 2, refused: 0, slow: 0, isDeeper: false } },
      isOver: true,
    }),
    projects_folder_opened: async () => {
      const told = { number: (number += 1), opened };
      await whenOpened;
      return told;
    },
    projects_folder_as_one: () => asOne(),
    projects_folder_map: ({ path }) => ({ map: mapped.includes(path) ? `${path}/atlas` : null, small: null }),
    projects_folder_stop: () => null,
  };
  runtime.invoke.mockImplementation(invokeOf({ ...fakes, projects_folder_change: change }));
  const shown = () => <IntlProvider locale="en" timeZone="UTC" messages={{ projects, failures }}><PickedProjectsWindow /></IntlProvider>;
  const { rerender } = render(shown());
  return () => rerender(shown());
}

const goesTo = () => screenOn.navigate.mock.calls.map(([to]) => (to as { to: string }).to);
const inFront = (root: string) => Object.assign(vault, { handle: { root }, status: 'loaded' });

const nothingOpen = async () => {
  runtime.invoke.mockImplementation(invokeOf({ projects_folder_opened: () => ({ number: (number += 1), opened: null }) }));
  await readOpenChoice();
};

beforeEach(async () => {
  await nothingOpen();
  holdRunning('chats', 0);
  mapped = ['/dev/a', '/dev/b'];
  screenOn.pathname = '/en/topology';
  Object.assign(vault, { handle: null, status: 'idle' });
  opened = left(openOne('a', false), openOne('b', false));
  looks = null;
  asOne = async () => ({ path: '/dev/one' });
  whenOpened = null;
  change = { offer: () => ({ shown: null }), press: () => [{ kind: 'done', did: null }] };
  for (const does of [vault.dismissPickedProjects, vault.open, vault.openAt, screenOn.navigate]) does.mockReset();
  vault.open.mockResolvedValue(undefined);
});
afterEach(cleanup);

it('keeps the choice, then shows all of it, with the first that has a map in front', async () => {
  mapped = ['/dev/b'];
  show({ folder: '/dev', isOpen: false });
  fireEvent.click(await screen.findByTestId('projects-window-open'));
  await waitFor(() => expect(vault.openAt).toHaveBeenCalledExactlyOnceWith('/dev/b', { isOfChoice: true }));
  expect(vault.dismissPickedProjects).toHaveBeenCalledOnce();
  expect(goesTo()).toEqual(['/$locale/all-projects/']);
});

it('shows all of it and opens none where no project has a map, which would ask to make one', async () => {
  mapped = [];
  show({ folder: '/dev', isOpen: false });
  fireEvent.click(await screen.findByTestId('projects-window-open'));
  await waitFor(() => expect(goesTo()).toEqual(['/$locale/all-projects/']));
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('leaves the project in front where it is one of the chosen, so its conversation goes on', async () => {
  inFront('/dev/b/atlas');
  holdRunning('chats', 1);
  show({ folder: '/dev', isOpen: false });
  expect(await screen.findByTestId('projects-window-open')).toBeTruthy();
  expect(screen.queryByTestId('projects-window-ends-chats')).toBeNull();
  fireEvent.click(screen.getByTestId('projects-window-open'));
  await waitFor(() => expect(goesTo()).toEqual(['/$locale/all-projects/']));
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('says that a conversation ends where the project in front is not among the chosen', async () => {
  inFront('/dev/other');
  holdRunning('chats', 1);
  show({ folder: '/dev', isOpen: false });
  expect(await screen.findByTestId('projects-window-ends-chats')).toBeTruthy();
});

it('opens one chosen project as one always opened, and goes from the screen of all to its map', async () => {
  opened = left(openOne('a', false));
  screenOn.pathname = '/en/all-projects';
  show({ folder: '/dev', isOpen: false });
  fireEvent.click(await screen.findByTestId('projects-window-open'));
  await waitFor(() => expect(vault.openAt).toHaveBeenCalledExactlyOnceWith('/dev/a', { isOfChoice: true }));
  expect(goesTo()).toEqual(['/$locale/topology/']);
});

it.each([
  ['refused', { offer: () => ({ refused: { code: 'projects-all-gone', class: 'changed', retry: { kind: 'never' } } }), press: () => [] }],
  ['not done', { offer: () => ({ shown: null }), press: () => [{ kind: 'not-done', failure: { code: 'projects-all-gone', class: 'changed', retry: { kind: 'never' } } }] }],
  ['not known', { offer: () => ({ shown: null }), press: () => [{ kind: 'unknown' }] }],
] as [string, NonNullable<ActFakes['projects_folder_change']>][])('says so and leaves everything as it was where the choice is %s', async (_, fake) => {
  change = fake;
  show({ folder: '/dev', isOpen: false });
  fireEvent.click(await screen.findByTestId('projects-window-open'));
  expect((await screen.findByRole('alert')).textContent).toMatch(/\w/);
  // `openAt` asks about text that nothing keeps, so a choice that failed cost none of it.
  expect(vault.openAt).not.toHaveBeenCalled();
  expect(vault.dismissPickedProjects).not.toHaveBeenCalled();
});

it('opens nothing where the person left while the choice was kept', async () => {
  const held = Promise.withResolvers<void>();
  change = { offer: () => ({ shown: null }), press: () => held.promise.then(() => [{ kind: 'done', did: null }]) };
  const again = show({ folder: '/dev', isOpen: false });
  fireEvent.click(await screen.findByTestId('projects-window-open'));
  vault.pickedProjects = null;
  again();
  await act(async () => held.resolve());
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('opens a folder chosen before at the first project that is there, without a window', async () => {
  opened = left(openOne('a', true), openOne('b', false));
  show({ folder: '/dev', isOpen: true });
  await waitFor(() => expect(vault.openAt).toHaveBeenCalledExactlyOnceWith('/dev/b', { isOfChoice: true }));
  expect(screen.queryByTestId('projects-window')).toBeNull();
});

it('asks after all where none of them is there', async () => {
  opened = left(openOne('a', true));
  show({ folder: '/dev', isOpen: true });
  expect(await screen.findByTestId('projects-window-open')).toBeTruthy();
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('opens the first of the chosen that is still there, and leaves the open folder where none is', async () => {
  opened = left(openOne('a', true), openOne('b', false));
  show({ folder: '/dev', isOpen: false });
  fireEvent.click(await screen.findByTestId('projects-window-open'));
  await waitFor(() => expect(vault.openAt).toHaveBeenCalledExactlyOnceWith('/dev/b', { isOfChoice: true }));
  cleanup();
  await nothingOpen();
  vault.openAt.mockReset();
  opened = left(openOne('a', true), openOne('b', true));
  show({ folder: '/dev', isOpen: false });
  fireEvent.click(await screen.findByTestId('projects-window-open'));
  expect((await screen.findByRole('alert')).textContent).toMatch(/\w/);
  expect(vault.openAt).not.toHaveBeenCalled();
});

describe('a folder opens no more once another was picked', () => {
  const nothing: Look = { kind: 'nothing', found: { projects: [], stage: { kind: 'done', ended: 'whole' }, looked: 2, refused: 0, slow: 0, isDeeper: false } };
  const pickB = (again: () => void) => {
    vault.pickedProjects = { folder: '/other', isOpen: false, pick: (pick += 1) };
    again();
  };

  it('where the answer to its press comes late', async () => {
    const held = Promise.withResolvers<{ path: string }>();
    asOne = () => held.promise;
    looks = nothing;
    const again = show({ folder: '/dev', isOpen: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Open as documents' }));
    pickB(again);
    await act(async () => held.resolve({ path: '/dev' }));
    expect(vault.openAt).not.toHaveBeenCalled();
    expect(vault.dismissPickedProjects).not.toHaveBeenCalled();
  });

  it('where what was open in it is told late', async () => {
    const held = Promise.withResolvers<void>();
    whenOpened = held.promise;
    const again = show({ folder: '/dev', isOpen: true });
    pickB(again);
    await act(async () => held.resolve());
    expect(vault.openAt).not.toHaveBeenCalled();
    expect(vault.dismissPickedProjects).not.toHaveBeenCalled();
  });
});
