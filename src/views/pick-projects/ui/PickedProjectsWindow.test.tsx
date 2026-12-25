import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Opened, OpenProject, Project } from '@/shared/contract/projects-folder';
import type { PickedProjects } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { invokeOf, type ActFakes, type OperationFakes } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';

import failures from '../../../../messages/en/failures.json';
import projects from '../../../../messages/en/projects.json';
import { PickedProjectsWindow } from './PickedProjectsWindow';

const runtime = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: runtime.invoke, Channel: class {} }));
const vault = vi.hoisted(() => ({ pickedProjects: null as unknown, dismissPickedProjects: vi.fn(), open: vi.fn(), openAt: vi.fn() }));
vi.mock('@/entities/vault-session', () => ({ useLocalVault: () => ({ ...vault }) }));

const planted = (name: string): Project => ({ name, path: `/dev/${name}`, above: '', hasGit: true, worktrees: 0, isHere: true, isTicked: true, facts: { kind: 'not-read' } });
const openOne = (name: string, isGone: boolean): OpenProject => ({ name, path: `/dev/${name}`, above: '', isGone });
const left = (...of: OpenProject[]): Opened => ({ folder: '/dev', projects: of, moved: [], new: [], isLooking: false, isKept: true });

let opened: Opened | null = null;
let change: ActFakes['projects_folder_change'];
let pick = 0;

function show(picked: PickedProjects) {
  vault.pickedProjects = { ...picked, pick: (pick += 1) };
  const fakes: OperationFakes = {
    projects_folder_seen: ({ after }) => ({
      number: 1,
      look: after === 0 ? { kind: 'several', found: { projects: [planted('a'), planted('b')], stage: { kind: 'done', ended: 'whole' }, looked: 2, refused: 0, slow: 0, isDeeper: false } } : null,
      isOver: true,
    }),
    projects_folder_opened: () => ({ number: 1, opened }),
    projects_folder_stop: () => null,
  };
  runtime.invoke.mockImplementation(invokeOf({ ...fakes, projects_folder_change: change }));
  const shown = () => <IntlProvider locale="en" timeZone="UTC" messages={{ projects, failures }}><PickedProjectsWindow /></IntlProvider>;
  const { rerender } = render(shown());
  return () => rerender(shown());
}

beforeEach(() => {
  opened = null;
  change = { offer: () => ({ shown: null }), press: () => [{ kind: 'done', did: null }] };
  for (const does of [vault.dismissPickedProjects, vault.open, vault.openAt]) does.mockReset();
});
afterEach(cleanup);

it('keeps the choice, then opens the first of it as one of a choice', async () => {
  show({ folder: '/dev', isOpen: false });
  fireEvent.click(await screen.findByTestId('projects-window-open'));
  await waitFor(() => expect(vault.openAt).toHaveBeenCalledExactlyOnceWith('/dev/a', { isOfChoice: true }));
  expect(vault.dismissPickedProjects).toHaveBeenCalledOnce();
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
