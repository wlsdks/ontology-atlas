import { act, fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';
import type { RecentChange, WikiChange, WikiFindInput, WikiFindOutput, WikiPartOutput, WikiRecentOutput } from '@/shared/contract/wiki';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { librarySearch } from '@/shared/lib/navigation/screen-searches';
import { writeLibraryIndexSegment } from '@/shared/lib/preferences/library-preferences';
import { ToastProvider } from '@/shared/ui/toast/toast';
import { renderScreenInRouter } from '@/tests/helpers/app-router';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { waitFor } from '@/tests/helpers/wait-for';

import { LibraryWorkspace } from './index';

const invoke = vi.hoisted(() => ({ now: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error('nothing answers')) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke: (command: string, input?: unknown) => invoke.now(command, input), isTauri: () => true, Channel: class { onmessage = () => {}; } }));
const repository = vi.hoisted(() => ({ root: '/shop' }));
vi.mock('@/features/harness-report', async (original) => ({ ...(await original<object>()), useCodeRepository: () => ({ root: repository.root, goneProject: null, attempt: 0, readAgain: () => undefined }) }));
vi.mock('@/views/library', async (original) => ({ ...(await original<object>()), LibraryPage: ({ segment }: { segment: string }) => <main data-testid="documents">{segment}</main> }));

const hash = (letter: string) => letter.repeat(40);
const change = (letter: string, title: string, over: Partial<WikiChange> = {}): WikiChange => ({
  commit: hash(letter), committedAt: '2026-12-28T05:52:00.000Z', title, lead: `${title}, because it broke.`, paragraphs: [`${title}, because it broke. Nobody saw it.`],
  lines: 10, files: [{ path: 'src/pay/till.ts', lines: 10 }], moreFiles: 0, ...over,
});
const recentOf = (path: string, one: WikiChange): RecentChange => ({ part: { kind: 'folder', path }, change: one });
const FOLDERS = ['src/pay', 'src/door'];
const PART: WikiPartOutput = {
  kind: 'read', lines: 60, filesUnread: 0,
  reasons: [change('a', 'Count the till')], repairs: [change('b', 'Take a coin')], rest: [change('c', 'Tidy', { lead: '', paragraphs: [] })], restCount: 1, isCut: false,
};

const HINGE = recentOf('src/door', change('e', 'Oil the hinge'));
type Find = (input: WikiFindInput) => WikiFindOutput | Promise<WikiFindOutput>;
function git(recent: () => WikiRecentOutput, part: () => WikiPartOutput = () => PART, wiki_find: Find = () => ({ kind: 'read', found: [HINGE], mayMissMoved: false })) {
  invoke.now = invokeOf({ wiki_recent: () => recent(), wiki_part: () => part(), wiki_find });
}
const TWO: WikiRecentOutput = { kind: 'read', recent: [recentOf('src/pay', change('a', 'Count the till')), recentOf('src/door', change('d', 'Hang a door'))], folders: FOLDERS, isCut: false };

const page = { slug: 'wiki/pay', path: 'wiki/pay.md', title: 'Paying', tags: [], frontmatter: {} };
const folder = (docs: object[] = [], rootPath = '/shop'): FixedVault => ({ status: 'loaded', partialTotal: 0, handle: { name: rootPath.slice(1), rootPath } as unknown as FileSystemDirectoryHandle, manifest: { docs, sources: [] } as unknown as FixedVault['manifest'] });

/** `isDrawnAnew`: a change of folder makes the screen anew, as the app does while it opens one. */
async function show(address = '/en/library/', vault = folder(), isDrawnAnew = false) {
  const rootOf = ({ handle }: FixedVault) => (handle as unknown as { rootPath: string }).rootPath;
  window.history.replaceState({}, '', address);
  const rendered = await renderScreenInRouter((search) => (
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <ToastProvider><FixedLocalVault key={isDrawnAnew ? rootOf(vault) : ''} vault={vault}><LibraryWorkspace search={search} /></FixedLocalVault></ToastProvider>
    </IntlProvider>
  ), { validateSearch: librarySearch });
  return { ...rendered, vault };
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  repository.root = '/shop';
  clearArrivalMemory();
  vi.unstubAllGlobals();
});

describe('the Wiki that work writes', () => {
  it('shows without a press what changed last and why, and opens the part of one on that change', async () => {
    git(() => TWO);
    await show();
    const [said] = await screen.findAllByTestId('wiki-change-said');
    expect(said!.textContent).toContain('Count the till, because it broke. Nobody saw it.');
    await act(async () => { fireEvent.click(screen.getAllByTestId('wiki-recent-change')[0]!); });
    await screen.findByTestId('wiki-part');
    const opened = await waitFor(() => screen.getAllByTestId('wiki-change').find((row) => row.dataset.commit === hash('a'))!);
    expect(within(opened).getByTestId('wiki-change-git').getAttribute('href')).toContain(hash('a'));
    expect(screen.getAllByTestId('wiki-title').find((title) => title.getAttribute('aria-current'))?.textContent).toBe('Count the till');
  });

  it('keeps repairs apart, and tells the rest, in both columns, only when it is asked for', async () => {
    git(() => TWO);
    await show('/en/library/?part=src%2Fpay');
    expect(await screen.findByRole('heading', { name: 'What went wrong here' })).toBeTruthy();
    expect(screen.queryByText('Tidy')).toBeNull();
    fireEvent.click(screen.getByTestId('wiki-rest'));
    expect(screen.getAllByText('Tidy').map((said) => said.closest('[data-testid]')?.getAttribute('data-testid'))).toEqual(['wiki-title', 'wiki-change']);
  });

  it('gives back the changes that were unfolded and the title that was marked', async () => {
    git(() => TWO);
    const { unmount } = await show('/en/library/?part=src%2Fpay');
    fireEvent.click(await screen.findByTestId('wiki-rest'));
    fireEvent.click(screen.getAllByTestId('wiki-title').at(-1)!);
    unmount();
    await show('/en/library/?part=src%2Fpay');
    const marked = await waitFor(() => screen.getAllByTestId('wiki-title').find((title) => title.getAttribute('aria-current'))!);
    expect(marked.textContent).toBe('Tidy');
  });

  it('finds a reason of the whole history that the first screen does not show', async () => {
    git(() => TWO);
    await show();
    await screen.findByTestId('wiki-recent');
    fireEvent.change(screen.getByTestId('wiki-find'), { target: { value: 'hinge' } });
    expect(screen.getByTestId('wiki-found').textContent).toBe('Looking through the commits');
    const row = await screen.findByTestId('wiki-found-row');
    expect(row.textContent).toContain('Oil the hinge');
    expect(row.getAttribute('href')).toContain(hash('e'));
  });

  it('puts no late answer of the words before into the list of the words typed since', async () => {
    const answers = new Map<string, (found: RecentChange[]) => void>();
    git(() => TWO, undefined, ({ words, movedFiles }) => new Promise((resolve) => {
      answers.set(`${words} ${movedFiles}`, (found) => resolve({ kind: 'read', found, mayMissMoved: movedFiles === 'left-out' }));
    }));
    await show();
    await screen.findByTestId('wiki-recent');
    const type = async (words: string) => {
      fireEvent.change(screen.getByTestId('wiki-find'), { target: { value: words } });
      await waitFor(() => expect(answers.has(`${words} left-out`)).toBe(true));
    };
    const answer = async (asked: string, found: RecentChange[]) => {
      await waitFor(() => expect(answers.has(asked)).toBe(true));
      await act(async () => answers.get(asked)!(found));
    };
    const titles = () => screen.queryAllByTestId('wiki-found-row').map((row) => row.textContent);
    const ofCoins = [expect.stringContaining('Take a coin')];
    await type('oil');
    await type('hinge');
    await answer('hinge left-out', [HINGE]);
    await type('coin');
    expect(titles()).toEqual([]);
    await answer('coin left-out', [recentOf('src/pay', change('b', 'Take a coin'))]);
    expect(titles()).toEqual(ofCoins);
    await answer('oil left-out', [HINGE]);
    expect(titles()).toEqual(ofCoins);
    await answer('hinge followed', [HINGE]);
    expect(titles()).toEqual(ofCoins);
    expect(screen.getByTestId('wiki-found').textContent).toBe('Looking through the commits');
  });

  it.each([{ atOnce: [HINGE] }, { atOnce: [] }])('shows $atOnce.length reasons at once, adds those of moved files at the end, and says until then that it still looks', async ({ atOnce }) => {
    let tellAll = (_: WikiFindOutput) => {};
    const asked: string[] = [];
    git(() => TWO, undefined, ({ movedFiles }) => {
      asked.push(movedFiles);
      return movedFiles === 'followed' ? new Promise<WikiFindOutput>((resolve) => (tellAll = resolve)) : { kind: 'read', found: atOnce, mayMissMoved: true };
    });
    await show();
    await screen.findByTestId('wiki-recent');
    fireEvent.change(screen.getByTestId('wiki-find'), { target: { value: 'hinge' } });
    const titles = () => screen.queryAllByTestId('wiki-found-row').map((row) => row.textContent);
    await waitFor(() => expect(asked).toEqual(['left-out', 'followed']));
    await waitFor(() => expect(titles()).toHaveLength(atOnce.length));
    expect(screen.getByTestId('wiki-found').textContent).toBe('Looking through the commits');
    const moved = recentOf('src/pay', change('f', 'Count the hinges'));
    await act(async () => tellAll({ kind: 'read', found: [...atOnce, moved], mayMissMoved: false }));
    expect(titles().at(-1)).toContain('Count the hinges');
    expect(titles()).toHaveLength(atOnce.length + 1);
    expect(screen.queryByTestId('wiki-finding-more')).toBeNull();
    expect(screen.getByTestId('wiki-found').textContent).toBe(`${atOnce.length + 1} found`);
  });

  it('opens a change that no reason names before the others like it, and brings it to where it is seen', async () => {
    const seen = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) { seen(this.getAttribute('data-section')); };
    const rest = ['c', 'e', 'f'].map((letter) => change(letter, `Tidy ${letter}`, { lead: '', paragraphs: [] }));
    git(() => TWO, () => ({ ...PART, rest, restCount: 3 }));
    await show(`/en/library/?part=src%2Fpay&change=${hash('f')}`);
    await screen.findByTestId('wiki-part');
    const told = await waitFor(() => screen.getAllByTestId('wiki-change').map((row) => row.dataset.commit));
    expect(told).toEqual(['a', 'b', 'f', 'c', 'e'].map(hash));
    expect(seen).toHaveBeenCalledWith(hash('f'));
  });

  it('says of commits with a title alone that no reason was written', async () => {
    git(() => TWO, () => ({ ...PART, reasons: [change('a', 'Count the till', { lead: '', paragraphs: [] })], repairs: [] }));
    await show('/en/library/?part=src%2Fpay');
    expect(await screen.findByTestId('wiki-titles-only')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Why it is this way' })).toBeNull();
  });

  it.each([['no-commit', 'Reasons gather from your first commit'], ['not-granted', 'may not read'], ['unreadable', 'Git could not be read']] as const)('says in a sentence why there is nothing: %s', async (why, title) => {
    git(() => ({ kind: 'unread', why }));
    await show();
    expect((await screen.findByTestId('wiki-trouble')).textContent).toContain(title);
  });

  it.each([['no-commit', [page]], ['no-repository', []]] as const)('opens on the pages and sources where Git has nothing to tell: %s', async (why, docs) => {
    git(() => ({ kind: 'unread', why }));
    await show('/en/library/', folder([...docs]));
    expect((await screen.findByTestId('documents')).textContent).toBe('wiki');
  });

  it('says in a sentence that a folder has no Git, where its reasons are asked for', async () => {
    git(() => ({ kind: 'unread', why: 'no-repository' }));
    await show('/en/library/?tab=parts');
    expect((await screen.findByTestId('wiki-trouble')).textContent).toContain('This folder has no Git history');
  });

  it('returns to the first screen with Back, and gives that one back too', async () => {
    git(() => TWO);
    const { unmount } = await show();
    fireEvent.click((await screen.findAllByTestId('wiki-recent-change'))[0]!);
    await screen.findByTestId('wiki-part');
    await act(async () => { window.history.back(); });
    await screen.findByTestId('wiki-recent');
    unmount();
    await show();
    await screen.findByTestId('wiki-recent');
  });

  it('says what is missing where there are no lines, unread files or a cut history', async () => {
    const none = { ...PART, reasons: [], repairs: [], rest: [], restCount: 0 };
    let part: WikiPartOutput = { ...none, lines: 0 };
    git(() => TWO, () => part);
    const say = async () => {
      clearArrivalMemory();
      const { unmount } = await show('/en/library/?part=src%2Fpay');
      const said = await waitFor(() => screen.queryByTestId('wiki-part-gone') ?? screen.getByTestId('wiki-history-cut'));
      const text = said.textContent;
      unmount();
      return text;
    };
    expect(await say()).toContain('holds no code of this part');
    part = { ...none, lines: 0, filesUnread: 2 };
    expect(await say()).toContain('2 files could not be read');
    part = { ...none, isCut: true };
    expect(await say()).toContain('git fetch --unshallow');
  });

  it('opens another folder on its first screen, though the address names a part of the one before', async () => {
    git(() => ({ ...TWO, folders: ['src/door'] }));
    const { router } = await show('/en/library/?part=src%2Fpay');
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    await screen.findByTestId('wiki-recent');
  });

  it.each([false, true])('drops the part of the folder before when another is opened, which then shows its own pages (drawn anew: %s)', async (isDrawnAnew) => {
    git(() => TWO);
    const { router, rerender, vault } = await show('/en/library/?part=src%2Fpay', folder(), isDrawnAnew);
    await screen.findByTestId('wiki-part');
    git(() => ({ kind: 'read', recent: [], folders: [], isCut: false }));
    repository.root = '/notes';
    Object.assign(vault, folder([page], '/notes'));
    rerender();
    expect((await screen.findByTestId('documents')).textContent).toBe('wiki');
    expect(router.state.location.search).not.toHaveProperty('part');
  });

  it('gives back the words that were looked for when the person returns', async () => {
    git(() => TWO);
    const vault = folder();
    const { unmount } = await show('/en/library/', vault);
    await screen.findByTestId('wiki-recent');
    fireEvent.change(screen.getByTestId('wiki-find'), { target: { value: 'hinge' } });
    unmount();
    await show('/en/library/', vault);
    expect((await screen.findByTestId<HTMLInputElement>('wiki-find')).value).toBe('hinge');
  });

  it('comes back by the rail to the pages a link led to, not to the sources chosen before', async () => {
    git(() => TWO);
    writeLibraryIndexSegment('sources');
    const linked = await show('/en/library/?tab=wiki', folder([page]));
    expect((await screen.findByTestId('documents')).textContent).toBe('wiki');
    linked.unmount();
    await show('/en/library/', folder([page]));
    expect((await screen.findByTestId('documents')).textContent).toBe('wiki');
  });

  it('leads to the pages and back, and gives back what was open when the person returns', async () => {
    git(() => TWO);
    const { unmount } = await show('/en/library/?part=src%2Fpay');
    await screen.findByTestId('wiki-part');
    unmount();
    const { router } = await show();
    await waitFor(() => expect(router.state.location.search).toMatchObject({ part: 'src/pay' }));
    await act(async () => { fireEvent.click(screen.getByTestId('wiki-row-pages')); });
    await screen.findByTestId('documents');
    await act(async () => { fireEvent.click(screen.getByTestId('wiki-back-to-parts')); });
    expect(await screen.findByTestId('wiki-recent')).toBeTruthy();
  });
});
