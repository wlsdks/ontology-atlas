import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Became } from '@/shared/lib/atlas-client/act';
import { type AnswerOf, invokeOf } from '@/tests/helpers/fake-operations';
import en from '../../../../../../messages/en.json';
import { newProjectWindow, type NewProjectKind } from '../../../model/work/new-project-window';
import { NewProjectDialog } from './NewProjectDialog';

const native = vi.hoisted(() => ({ invoke: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error('nothing answers')) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), isTauri: () => true, invoke: (command: string, input?: unknown) => native.invoke(command, input), Channel: class { onmessage = () => {}; } }));

type Ends = Became<'new_project_clone'>[] | { refused: { code: 'act-busy'; class: 'not-now'; retry: { kind: 'never' } } };
const words = en.workStatus.startWork.newProject;
const FREE: AnswerOf<'new_project_look'> = { place: '/Users/me/dev', folder: '/Users/me/dev/blog', host: 'github.com', cannot: null };
const NOTHING: AnswerOf<'new_project_standing'> = { receivedBytes: null, said: null, left: null };
const rust = { look: FREE, standing: NOTHING, looked: [] as unknown[], cloned: [] as unknown[], stops: 0, end: (_: Ends) => {} };
native.invoke = invokeOf({
  new_project_look: (input) => {
    rust.looked.push(input.wanted);
    return rust.look;
  },
  new_project_standing: () => rust.standing,
  new_project_stop: () => {
    rust.stops += 1;
    return null;
  },
  new_project_clone: {
    offer: (input) => {
      rust.cloned.push(input);
      return { shown: null };
    },
    press: () => new Promise<Ends>((done) => { rust.end = done; }),
  },
});

const onMade = vi.fn();
const draw = () => render(<IntlProvider locale="en" messages={en}><NewProjectDialog onMade={onMade} /></IntlProvider>);
const openOn = async (kind: NewProjectKind, typed: string) => {
  act(() => newProjectWindow.open(kind));
  fireEvent.change(await screen.findByTestId('new-project-typed'), { target: { value: typed } });
  await waitFor(() => expect(rust.looked).toHaveLength(2));
};
const press = () => fireEvent.click(screen.getByTestId('new-project-make'));
const pressed = () => waitFor(() => expect(rust.cloned).toHaveLength(1));
const MADE: Ends = [{ kind: 'done', did: { folder: '/Users/me/dev/blog' } }];

beforeEach(() => {
  Object.assign(rust, { look: FREE, standing: NOTHING, looked: [], cloned: [], stops: 0 });
  onMade.mockReset();
});
afterEach(cleanup);

it('says where a clone comes from and goes to, how much came, and closes only by Stop until it is there', async () => {
  draw();
  await openOn('clone', ' https://github.com/me/blog.git ');
  expect(await screen.findByText(words.clone.from.replace('{host}', 'github.com'))).toBeVisible();
  expect(screen.getByTestId('new-project')).toHaveTextContent('~/dev/blog');
  press();
  await pressed();
  expect(rust.cloned).toEqual([{ address: 'https://github.com/me/blog.git', folder: '/Users/me/dev/blog' }]);
  rust.standing = { ...NOTHING, receivedBytes: 42_000_000 };
  await waitFor(() => expect(screen.getByTestId('new-project-under-way')).toHaveTextContent('42 MB'));
  fireEvent.keyDown(screen.getByTestId('new-project-typed'), { key: 'Escape' });
  expect(screen.getByTestId('new-project')).toBeVisible();
  // The second click of a double one was meant for Clone, where Stop stands now.
  fireEvent.click(screen.getByTestId('new-project-stop'), { detail: 2 });
  expect(rust.stops).toBe(0);
  fireEvent.click(screen.getByTestId('new-project-stop'));
  await waitFor(() => expect(rust.stops).toBe(1));
  await act(async () => rust.end(MADE));
  expect(onMade).toHaveBeenCalledWith('/Users/me/dev/blog');
  expect(newProjectWindow.read()).toMatchObject({ isOpen: false, made: null });
});

it('goes on while its screen is away, and gives the project to the list once that is back', async () => {
  const { unmount } = draw();
  await openOn('clone', 'https://github.com/me/blog.git');
  press();
  // A second Return, before the first one has been answered.
  fireEvent.submit(screen.getByTestId('new-project-typed').closest('form')!);
  await pressed();
  unmount();
  draw();
  expect(await screen.findByTestId('new-project-under-way')).toBeVisible();
  cleanup();
  await act(async () => rust.end(MADE));
  expect(onMade).not.toHaveBeenCalled();
  draw();
  await waitFor(() => expect(onMade).toHaveBeenCalledExactlyOnceWith('/Users/me/dev/blog'));
  expect(rust.cloned).toHaveLength(1);
});

it('makes nothing in another folder than the one that was shown', async () => {
  draw();
  await openOn('clone', 'https://github.com/me/blog.git');
  rust.look = { ...FREE, place: '/Users/me/clients', folder: '/Users/me/clients/blog' };
  press();
  expect(await screen.findByTestId('new-project-refused')).toHaveTextContent(en.failures['new-project-place-changed']);
  expect(screen.getByTestId('new-project')).toHaveTextContent('~/clients/blog');
  expect(rust.cloned).toHaveLength(0);
  press();
  await pressed();
  await act(async () => rust.end(MADE));
});

it('keeps what was typed through a refusal, with the words of Git and what was left', async () => {
  draw();
  await openOn('clone', 'https://github.com/me/gone');
  press();
  await pressed();
  rust.standing = { receivedBytes: null, said: 'fatal: repository … not found', left: '/Users/me/dev/gone' };
  await act(async () => rust.end([{ kind: 'not-done', failure: { code: 'new-project-git-refused', class: 'outside', retry: { kind: 'never' } } }]));
  const refused = await screen.findByTestId('new-project-refused');
  expect(refused).toHaveTextContent(en.failures['new-project-git-refused']);
  expect(refused).toHaveTextContent('not found');
  expect(refused).toHaveTextContent('~/dev/gone');
  expect(screen.getByTestId('new-project-typed')).toHaveValue('https://github.com/me/gone');
  expect(onMade).not.toHaveBeenCalled();
});

it('says that nothing began where another project is being made', async () => {
  draw();
  await openOn('clone', 'https://github.com/me/blog');
  press();
  await pressed();
  await act(async () => rust.end({ refused: { code: 'act-busy', class: 'not-now', retry: { kind: 'never' } } }));
  expect(await screen.findByTestId('new-project-refused')).toHaveTextContent(words.refused.busy);
});

it('calls a half-typed address no mistake until it is pressed, and says at once that a name is taken', async () => {
  draw();
  rust.look = { ...FREE, folder: null, host: null, cannot: 'not-an-address' };
  await openOn('clone', 'https://gi');
  expect(screen.queryByTestId('new-project-refused')).toBeNull();
  press();
  expect(await screen.findByTestId('new-project-refused')).toHaveTextContent(en.failures['new-project-not-an-address']);
  rust.look = { ...FREE, folder: null, host: null, cannot: 'taken' };
  rust.looked = [];
  await openOn('empty', 'blog');
  expect(await screen.findByTestId('new-project-refused')).toHaveTextContent(en.failures['new-project-taken']);
  expect(rust.cloned).toHaveLength(0);
});
