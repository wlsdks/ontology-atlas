import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import en from '../../../../../../messages/en.json';
import { NewProjectDialog, type NewProjectKind } from './NewProjectDialog';

const rust = vi.hoisted(() => ({ asked: [] as [string, unknown][], look: {} as Record<string, unknown>, standing: { receivedBytes: null, said: null, left: null } as Record<string, unknown>, press: null as null | ((answer: unknown) => void) }));
vi.mock('@/shared/lib/atlas-client/call', async (original) => ({
  ...(await original<object>()),
  call: async (name: string, input: unknown) => {
    rust.asked.push([name, input]);
    return { kind: 'ok', value: name === 'new_project_look' ? rust.look : name === 'new_project_standing' ? rust.standing : null };
  },
}));
vi.mock('@/shared/lib/atlas-client/act', () => ({
  offerAndPress: (name: string, input: unknown) => {
    rust.asked.push([name, input]);
    return new Promise((done) => { rust.press = done; });
  },
}));

const words = en.workStatus.startWork.newProject;
const FREE = { place: '/Users/me/dev', folder: '/Users/me/dev/blog', host: 'github.com', cannot: null };
const [onMade, onClose] = [vi.fn(), vi.fn()];
const openOn = async (kind: NewProjectKind, typed: string) => {
  render(<IntlProvider locale="en" messages={en}><NewProjectDialog kind={kind} isOpen onClose={onClose} onMade={onMade} /></IntlProvider>);
  fireEvent.change(await screen.findByTestId('new-project-typed'), { target: { value: typed } });
};
const press = () => fireEvent.click(screen.getByTestId('new-project-make'));
const pressed = (name: string) => rust.asked.filter(([asked]) => asked === name).map(([, input]) => input);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  Object.assign(rust, { asked: [], look: {}, standing: { receivedBytes: null, said: null, left: null }, press: null });
});

it('says where a clone comes from and goes to, how much came, and closes only by Stop until it is there', async () => {
  rust.look = FREE;
  await openOn('clone', ' https://github.com/me/blog.git ');
  expect(await screen.findByText(words.clone.from.replace('{host}', 'github.com'))).toBeVisible();
  expect(screen.getByTestId('new-project')).toHaveTextContent('~/dev/blog');
  press();
  await waitFor(() => expect(pressed('new_project_clone')).toEqual([{ address: 'https://github.com/me/blog.git', folder: '/Users/me/dev/blog' }]));
  rust.standing = { receivedBytes: 42_000_000, said: null, left: null };
  await waitFor(() => expect(screen.getByTestId('new-project-under-way')).toHaveTextContent('42 MB'));
  fireEvent.keyDown(screen.getByTestId('new-project-typed'), { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('new-project-stop'));
  expect(pressed('new_project_stop')).toHaveLength(1);
  await act(async () => rust.press!({ kind: 'ok', value: [{ kind: 'done', did: { folder: '/Users/me/dev/blog' } }] }));
  expect(onMade).toHaveBeenCalledWith('/Users/me/dev/blog');
});

it('keeps what was typed through a refusal, with the words of Git and what was left', async () => {
  rust.look = FREE;
  await openOn('clone', 'https://github.com/me/gone');
  press();
  await waitFor(() => expect(rust.press).not.toBeNull());
  rust.standing = { receivedBytes: null, said: 'fatal: repository … not found', left: '/Users/me/dev/gone' };
  await act(async () => rust.press!({ kind: 'ok', value: [{ kind: 'not-done', failure: { code: 'new-project-git-refused' } }] }));
  const refused = await screen.findByTestId('new-project-refused');
  expect(refused).toHaveTextContent(words.refused['new-project-git-refused']);
  expect(refused).toHaveTextContent('not found');
  expect(refused).toHaveTextContent('~/dev/gone');
  expect(screen.getByTestId('new-project-typed')).toHaveValue('https://github.com/me/gone');
  expect(onMade).not.toHaveBeenCalled();
});

it('calls a half-typed address no mistake until it is pressed, and says at once that a name is taken', async () => {
  rust.look = { place: '/Users/me/dev', folder: null, host: null, cannot: 'not-an-address' };
  await openOn('clone', 'https://gi');
  await waitFor(() => expect(pressed('new_project_look')).toContainEqual({ wanted: { kind: 'clone', address: 'https://gi' } }));
  expect(screen.queryByTestId('new-project-refused')).toBeNull();
  press();
  expect(await screen.findByTestId('new-project-refused')).toHaveTextContent(words.refused['new-project-not-an-address']);
  cleanup();
  rust.look = { place: '/Users/me/dev', folder: null, host: null, cannot: 'taken' };
  await openOn('empty', 'blog');
  expect(await screen.findByTestId('new-project-refused')).toHaveTextContent(words.refused['new-project-taken']);
  expect(pressed('new_project_clone')).toHaveLength(0);
});
