import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Opened, OpenProject } from '@/shared/contract/projects-folder';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';
import { holdRunning } from '@/shared/lib/navigation/running-things';
import { waitFor } from '@/tests/helpers/wait-for';

import { readOpenChoice } from '../../../features/projects-folder/model/open-choice';
import projects from '../../../../messages/en/projects.json';
import { AllProjectsPage } from './AllProjectsPage';

const app = vi.hoisted(() => ({ opened: vi.fn(), map: vi.fn(), choose: vi.fn(), change: vi.fn(), find: vi.fn(), reopen: vi.fn(), exists: vi.fn() }));
vi.mock('@/shared/lib/projects-folder/tauri-projects-folder', () => ({ projectsOpened: app.opened, reopenProjectsOf: app.reopen, smallMapOf: app.map, lookForChoosing: app.choose, changeProjects: app.change, findProject: app.find }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({ tauriVaultPathExists: app.exists }));
const vault = vi.hoisted(() => ({ handle: null as unknown, status: 'idle', openAt: vi.fn(), open: vi.fn(), chooseProjects: vi.fn() }));
vi.mock('@/entities/vault-session', () => ({ useLocalVault: () => ({ ...vault }), folderStandsAt: (path: string) => Promise.resolve(!gone.has(path)) }));
/** The folders that the newest answer calls gone. */
const gone = vi.hoisted(() => new Set<string>());
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({ ...(await importOriginal<object>()), getTauriVaultRootPath: (handle: { root: string }) => handle.root }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async (importOriginal) => ({ ...(await importOriginal<object>()), useNavigate: () => navigate }));

const project = (path: string, isGone = false): OpenProject => ({ name: path.split('/').at(-1)!, path: `/dev/${path}`, above: path.split('/').slice(0, -1).join('/'), isGone });
const choice = (...of: OpenProject[]): Opened => ({ folder: '/dev', projects: of, moved: [], new: [], isLooking: false, isKept: true });
const shown = () => <IntlProvider locale="en" timeZone="UTC" messages={{ projects }}><AllProjectsPage /></IntlProvider>;

/** Each answer is newer than the one before. */
let number = 0;
const tell = (opened: Opened | null) => {
  gone.clear();
  for (const { path, isGone } of opened?.projects ?? []) if (isGone) gone.add(path);
  app.opened.mockResolvedValue({ kind: 'ok', value: { number: (number += 1), opened } });
};

async function open(opened: Opened | null) {
  tell(opened);
  const { rerender } = render(shown());
  await act(async () => {});
  return () => rerender(shown());
}
const cells = () => screen.getAllByTestId('all-projects-project');
const cell = (name: string) => cells().find((one) => one.textContent?.includes(name))!;
const inFront = (root: string) => Object.assign(vault, { handle: { root }, status: 'loaded' });

beforeEach(async () => {
  // A choice of none lets go of what was drawn.
  tell({ ...choice(), folder: '/none' });
  await readOpenChoice();
  render(shown());
  await act(async () => {});
  cleanup();
  holdRunning('chats', 0);
  app.exists.mockRejectedValue(new Error('not-granted'));
  Object.assign(vault, { handle: null, status: 'idle' });
  for (const does of [vault.openAt, vault.open, vault.chooseProjects, navigate, app.map, app.choose, app.change, app.find, app.reopen]) does.mockReset();
  vault.openAt.mockResolvedValue({ opened: true });
  app.map.mockResolvedValue({ kind: 'ok', value: { map: null, small: null } });
});
afterEach(cleanup);

it('names every open project, and the folder of two that are called the same', async () => {
  await open(choice(project('api'), project('side/api'), project('blog')));
  expect(cells()).toHaveLength(3);
  expect(screen.getByTestId('all-projects-headline').textContent).toBe('3 projects');
  expect(cells()[1]!.textContent).toContain('side');
  await waitFor(() => expect(cell('blog').textContent).toContain('No map yet'));
});

it('brings a pressed project to the front, and goes to its map once it stands there', async () => {
  inFront('/dev/api/atlas');
  const again = await open(choice(project('api'), project('blog')));
  fireEvent.click(cell('blog'));
  await waitFor(() => expect(vault.openAt).toHaveBeenCalledExactlyOnceWith('/dev/blog', { isOfChoice: true }));
  expect(navigate, 'its map may have to be made first').not.toHaveBeenCalled();
  inFront('/dev/blog/atlas');
  again();
  expect(navigate).toHaveBeenCalledOnce();
});

it('says that a pressed project is not where it was, and leaves the one in front', async () => {
  inFront('/dev/api/atlas');
  await open(choice(project('api'), project('blog')));
  vault.openAt.mockResolvedValue({ opened: false, refusal: 'path-missing' });
  app.reopen.mockImplementation(async () => {
    tell(choice(project('api'), project('blog', true)));
    return { kind: 'ok', value: null };
  });
  fireEvent.click(cell('blog'));
  await waitFor(() => expect(screen.getByTestId('all-projects-news').textContent).toContain('blog'));
  expect(app.reopen).toHaveBeenCalledExactlyOnceWith('/dev/blog');
  expect(cell('blog').getAttribute('aria-disabled')).toBe('true');
  expect(navigate).not.toHaveBeenCalled();
});

it('goes to the map of the project in front without opening it again, and asks nothing', async () => {
  inFront('/dev/api/atlas');
  holdRunning('chats', 1);
  await open(choice(project('api'), project('blog')));
  fireEvent.click(cell('api'));
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('asks before the conversation an agent works in ends, and leaves it where the person stays', async () => {
  inFront('/dev/api/atlas');
  holdRunning('chats', 1);
  await open(choice(project('api'), project('blog')));
  fireEvent.click(cell('blog'));
  const question = await screen.findByTestId('all-projects-ends-chat');
  expect(vault.openAt).not.toHaveBeenCalled();
  fireEvent.click(within(question).getByRole('button', { name: projects.all.stay }));
  expect(vault.openAt).not.toHaveBeenCalled();
  fireEvent.click(cell('blog'));
  fireEvent.click(within(await screen.findByTestId('all-projects-ends-chat')).getByRole('button', { name: projects.all.open }));
  await waitFor(() => expect(vault.openAt).toHaveBeenCalledOnce());
});

it('says in the question where the conversation is that ends, and whether it waits', async () => {
  inFront('/dev/api/atlas');
  holdRunning('chats', 1);
  await open(choice(project('api'), project('blog')));
  fireEvent.click(cell('blog'));
  const text = () => screen.getByTestId('all-projects-ends-chat').textContent;
  expect(text()).toContain('AI is working in api.');
  fireEvent.click(screen.getByRole('button', { name: projects.all.stay }));
  vi.spyOn(chatWaits, 'read').mockReturnValue(new Map([['chat', { folderRoot: '/dev/api/atlas', since: Date.now() }]]) as never);
  fireEvent.click(cell('blog'));
  expect(text()).toContain('AI is waiting for your answer in api.');
  vi.restoreAllMocks();
});

it('does nothing for a project whose folder is gone, and says so', async () => {
  await open(choice(project('api'), project('blog', true)));
  expect(cell('blog').getAttribute('aria-disabled')).toBe('true');
  expect(cell('blog').textContent).toContain(projects.all.gone);
  fireEvent.click(cell('blog'));
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('puts who waits first and in the headline', async () => {
  await open(choice(project('api'), project('blog')));
  const wait = { folderRoot: '/dev/blog/atlas', since: Date.now() - 5 * 60_000 };
  vi.spyOn(chatWaits, 'read').mockReturnValue(new Map([['chat', wait]]) as never);
  cleanup();
  render(shown());
  expect(cells()[0]!.textContent).toContain('blog');
  expect(cells()[0]!.textContent).toContain('5');
  expect(screen.getByTestId('all-projects-headline').textContent).toContain('blog');
  vi.restoreAllMocks();
});

it('keeps every project in its place while the person looks, and leads to the one that waits', async () => {
  const again = await open(choice(project('api'), project('blog'), project('side/api')));
  const wait = { folderRoot: '/dev/side/api', since: Date.now() };
  vi.spyOn(chatWaits, 'read').mockReturnValue(new Map([['chat', wait]]) as never);
  again();
  expect(cells().map((one) => one.dataset.path)).toEqual(['/dev/api', '/dev/blog', '/dev/side/api']);
  const headline = screen.getByTestId('all-projects-show-waiting');
  expect(headline.textContent, 'which of the two').toContain('side/api');
  fireEvent.click(headline);
  expect(document.activeElement).toBe(cells()[2]);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  expect(cells()[0]!.dataset.path).toBe('/dev/side/api');
  vi.restoreAllMocks();
});

it('says where a conversation works', async () => {
  folderHolds.tell('kept-panels', [{ key: 'one', folder: '/dev/blog/atlas', waiting: false, stop: null, yields: true }]);
  await open(choice(project('api'), project('blog')));
  expect(cells()[0]!.textContent).toContain('blog');
  expect(cells()[0]!.textContent).toContain(projects.all.works);
  folderHolds.tell('kept-panels', []);
});

it('looks through the folder anew to choose again', async () => {
  await open(choice(project('api'), project('blog')));
  fireEvent.click(screen.getByTestId('all-projects-choose'));
  await waitFor(() => expect(vault.chooseProjects).toHaveBeenCalledExactlyOnceWith('/dev'));
  expect(app.choose).toHaveBeenCalledOnce();
});

it('asks for a folder where nothing is open', async () => {
  await open(null);
  fireEvent.click(screen.getByTestId('all-projects-choose'));
  await waitFor(() => expect(vault.open).toHaveBeenCalledOnce());
  expect(vault.chooseProjects).not.toHaveBeenCalled();
});

const news = () => screen.queryByTestId('all-projects-news');
const done = { kind: 'ok', value: [{ kind: 'done', value: null }] };

it('opens every new project on one press, and says why where one could not', async () => {
  await open({ ...choice(project('api')), new: [project('blog'), project('shop')] });
  expect(news()).toHaveTextContent('New projects: blog and 1 other');
  app.change.mockResolvedValueOnce(done).mockResolvedValueOnce({ kind: 'failed', failure: null });
  fireEvent.click(screen.getByRole('button', { name: 'Open all 2' }));
  await waitFor(() => expect(news()).toHaveTextContent('Nothing was changed. Try again.'));
  expect(app.change.mock.calls).toEqual([[{ kind: 'open', path: '/dev/blog' }], [{ kind: 'open', path: '/dev/shop' }]]);
});

it.each([
  ['the folder that holds them all', ['side/blog', 'side/shop'], 'New projects in side: blog and 1 other'],
  ['no folder where they are in two', ['side/blog', 'shop'], 'New projects: blog and 1 other'],
])('names %s for new projects', async (_, places, says) => {
  await open({ ...choice(project('api')), new: places.map((place) => project(place)) });
  expect(news()).toHaveTextContent(says);
  expect(screen.getByTitle('blog, shop')).toBeInTheDocument();
});

it('says once where a project was moved to', async () => {
  await open({ ...choice(project('side/api')), moved: [project('side/api')] });
  expect(news()).toHaveTextContent('api was moved to side.');
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  await waitFor(() => expect(news()).toBeNull());
  expect(app.change).not.toHaveBeenCalled();
});

it('takes the place the person shows for a lost project, and changes nothing where they show none', async () => {
  await open(choice(project('api', true), project('blog')));
  app.find.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  app.change.mockResolvedValue(done);
  const find = () => screen.getByRole('button', { name: 'Show where it is' });
  fireEvent.click(find());
  await waitFor(() => expect(find()).toBeEnabled());
  expect(app.change).not.toHaveBeenCalled();
  fireEvent.click(find());
  await waitFor(() => expect(app.change).toHaveBeenCalledExactlyOnceWith({ kind: 'found', path: '/dev/api' }));
});

it('takes a lost project off the list', async () => {
  await open(choice(project('api', true), project('blog')));
  app.change.mockResolvedValue(done);
  fireEvent.click(screen.getByRole('button', { name: 'Take off the list' }));
  await waitFor(() => expect(app.change).toHaveBeenCalledExactlyOnceWith({ kind: 'close', path: '/dev/api' }));
});
