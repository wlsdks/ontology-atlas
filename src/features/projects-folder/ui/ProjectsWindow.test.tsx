import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Found, Look, Project } from '@/shared/contract/projects-folder';
import type { PickedProjects } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { invokeOf, type OperationFakes } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';

import failures from '../../../../messages/en/failures.json';
import projects from '../../../../messages/en/projects.json';
import { ProjectsWindow, type ProjectsWindowProps } from './ProjectsWindow';

const runtime = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: runtime.invoke }));
afterEach(cleanup);

const FOLDER = '/dev';
const shop: Project = { name: 'shop', path: '/dev/shop', above: '', hasGit: true, worktrees: 0, isHere: true, isTicked: true, facts: { kind: 'read', language: 'Go', worked: { kind: 'unknown' }, hasMap: false, copyOf: null } };
const found = (more: Partial<Found> = {}): Found => ({ projects: [], stage: { kind: 'done', ended: 'whole' }, looked: 3, refused: 0, slow: 0, isDeeper: false, ...more });

function openWindow(look: Look, { picked = { folder: FOLDER, isOpen: false }, isOver = true, ...props }: Partial<ProjectsWindowProps> & { picked?: PickedProjects; isOver?: boolean } = {}) {
  let number = 1;
  const fakes: OperationFakes = {
    projects_folder_seen: ({ after }) => ({ number, look: after < number ? look : null, isOver }),
    projects_folder_look_again: () => null,
    projects_folder_stop: () => null,
    projects_folder_as_one: () => ({ path: '/dev/one' }),
  };
  runtime.invoke.mockImplementation(invokeOf(fakes));
  const does = { onOpenAsOne: vi.fn(), onOpenChosen: vi.fn(async () => null), onPickAnother: vi.fn(async (): Promise<unknown> => undefined), onClose: vi.fn() };
  const shown = (isOpen: boolean) => (
    <IntlProvider locale="en" timeZone="UTC" messages={{ projects, failures }}>
      <ProjectsWindow picked={picked} isOpen={isOpen} endsChats={() => false} {...does} {...props} />
    </IntlProvider>
  );
  const { rerender } = render(shown(true));
  return { ...does, close: () => rerender(shown(false)), tell: (next: Look, isOverNow: boolean) => void ([look, isOver, number] = [next, isOverNow, number + 1]) };
}
const window = () => screen.findByTestId('projects-window');

describe('where there is no list, each case is told and leads on', () => {
  const CASES: [string, Look, PickedProjects?][] = [
    ['nothing', { kind: 'nothing', found: found() }],
    ['inside', { kind: 'inside', path: '/dev/one', name: 'one' }],
    ['refused', { kind: 'refused' }],
    ['gone', { kind: 'gone' }],
    ['barred', { kind: 'gone' }, { barred: 'home-directory' }],
    ['unanswered', { kind: 'gone' }, { barred: null }],
  ];
  it.each(CASES)('%s', async (kind, look, picked) => {
    const { onPickAnother, onClose } = openWindow(look, { picked });
    const stopped = await screen.findByTestId(`projects-window-${kind}`);
    expect(stopped.querySelectorAll('p').length, 'it says why').toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Pick another folder' }));
    expect(onPickAnother).toHaveBeenCalledOnce();
    fireEvent.keyDown(await window(), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('a folder that needs no question', () => {
  it.each<[Look]>([[{ kind: 'one', path: '/dev/one' }], [{ kind: 'whole' }]])('opens as today: %o', async (look) => {
    const { onOpenAsOne } = openWindow(look);
    await waitFor(() => expect(onOpenAsOne).toHaveBeenCalledExactlyOnceWith('/dev/one'));
    expect(screen.queryByTestId('projects-window')).toBeNull();
  });
});

describe('a folder of several projects', () => {
  it('opens the ticked ones, says why it could not, and ends its look where the person leaves', async () => {
    const onOpenChosen = vi.fn(async () => 'It did not open.');
    const { onClose } = openWindow({ kind: 'several', found: found({ projects: [shop] }) }, { onOpenChosen });
    fireEvent.click(await screen.findByTestId('projects-window-open'));
    expect(onOpenChosen).toHaveBeenCalledExactlyOnceWith(['/dev/shop']);
    expect((await screen.findByRole('alert')).textContent).toBe('It did not open.');
    fireEvent.click(screen.getByTestId('projects-window-close'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(runtime.invoke.mock.calls.map(([name]) => name)).toContain('projects_folder_stop');
  });

  it('says of the ticks of a folder that is open that those are open, not worked on lately', async () => {
    openWindow({ kind: 'several', found: found({ projects: [shop] }) }, { picked: { folder: FOLDER, isOpen: false, isAnew: true } });
    expect(await window()).toHaveTextContent('The one open now is ticked.');
    expect(await window()).not.toHaveTextContent('lately');
  });

  it('asks nothing more once it is closed', async () => {
    vi.useFakeTimers();
    try {
      const { close } = openWindow({ kind: 'several', found: found({ projects: [shop], stage: { kind: 'names' } }) }, { isOver: false });
      await act(() => vi.advanceTimersByTimeAsync(300));
      const asked = () => runtime.invoke.mock.calls.length;
      expect(asked()).toBeGreaterThan(2);
      close();
      await act(() => vi.advanceTimersByTimeAsync(100));
      const before = asked();
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      expect(asked()).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('while the folder is still read', () => {
  const unread = (name: string): Project => ({ ...shop, name, path: `/dev/${name}`, isTicked: false, facts: { kind: 'not-read' } });
  const reading = (...of: Project[]): Look => ({ kind: 'several', found: found({ projects: of, stage: { kind: 'names' } }) });

  it('counts the folders it looked at, and says so where the disk gives no answer', async () => {
    vi.useFakeTimers();
    try {
      openWindow({ kind: 'nothing', found: found({ stage: { kind: 'names' }, looked: 1240 }) }, { isOver: false });
      await act(() => vi.advanceTimersByTimeAsync(400));
      expect(screen.getByTestId('projects-window-looking').textContent).toContain('1,240 folders looked at');
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(screen.getByTestId('projects-window-looking').textContent).toContain('Waiting for the disk');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ticks nothing more once the person ticked', async () => {
    const { tell } = openWindow(reading(unread('thesis'), unread('shop')), { isOver: false });
    fireEvent.click((await screen.findAllByRole('checkbox'))[0]);
    tell({ kind: 'several', found: found({ projects: [{ ...shop, name: 'thesis', path: '/dev/thesis', isTicked: false }, shop] }) }, true);
    await screen.findByText(/Pick what to open/);
    expect(screen.getByTestId('projects-window-open').textContent).toBe('Open 1');
  });
});

it('says what it could not see where it found no project, and that a conversation ends', async () => {
  openWindow({ kind: 'nothing', found: found({ refused: 1 }) }, { endsChats: () => true });
  expect((await screen.findByTestId('projects-window-not-seen')).textContent).toContain('1');
  expect(screen.getByTestId('projects-window-ends-chats')).toBeTruthy();
});

it('opens nothing by itself while another folder is being picked, and goes on where that was cancelled', async () => {
  const panel = Promise.withResolvers<unknown>();
  const looking: Look = { kind: 'nothing', found: found({ stage: { kind: 'names' } }) };
  const { onOpenAsOne, tell } = openWindow(looking, { isOver: false, onPickAnother: () => panel.promise });
  fireEvent.click(await screen.findByRole('button', { name: 'Pick another folder' }));
  tell({ kind: 'one', path: '/dev/one' }, true);
  await waitFor(() => expect(screen.queryByTestId('projects-window')).toBeNull());
  expect(onOpenAsOne).not.toHaveBeenCalled();
  await act(async () => panel.resolve(null));
  await waitFor(() => expect(onOpenAsOne).toHaveBeenCalledExactlyOnceWith('/dev/one'));
});
