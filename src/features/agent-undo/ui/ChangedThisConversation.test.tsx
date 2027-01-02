import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { documentDraftScope, holdEditorText } from '@/entities/docs-vault';
import { announceUndoChanges, type UndoConversationChanges } from '@/shared/lib/agent-undo';
import { ChangedThisConversation } from './ChangedThisConversation';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn(() => true) }));
vi.mock('@tauri-apps/api/core', () => tauri);

type Group = UndoConversationChanges['groups'][number];
const group = (id: string, turn: number, files: readonly (string | Group['files'][number])[], over: Partial<Group> = {}): Group => ({
  id, turn, undone: false, undoUnfinished: false, mayHoldOthers: false,
  files: files.map((file) => (typeof file === 'string' ? { path: file, change: 'created', heldBack: null } : file)),
  ...over,
});
const listing = (groups: Group[], over: Partial<UndoConversationChanges> = {}): UndoConversationChanges =>
  ({ conversationId: 'chat', groups, unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [], ...over });

const rename: UndoConversationChanges = {
  conversationId: 'chat',
  groups: [
    {
      id: '1-1',
      turn: 1,
      undone: false, undoUnfinished: false, mayHoldOthers: false,
      files: [
        { path: 'concepts/new-name.md', change: 'created', heldBack: null },
        { path: 'concepts/old-name.md', change: 'deleted', heldBack: null },
        { path: 'concepts/referrer.md', change: 'modified', heldBack: null },
      ],
    },
    { id: '2-1', turn: 2, undone: false, undoUnfinished: false, mayHoldOthers: false, files: [{ path: 'concepts/later.md', change: 'modified', heldBack: 'edited' }] },
  ],
  unrecorded: false,
  cutShort: null, changedByOthers: [], cannotTell: [],
};

// What a request began with is kept for the app's life, so each test talks in a folder of its own.
let folder = 0;
const box = (turnRunning: boolean) => (
  <IntlProvider locale="en" messages={en}>
    <ChangedThisConversation rootPath={`/vault-${folder}`} conversationId="chat" turnRunning={turnRunning} />
  </IntlProvider>
);
const show = (turnRunning = false) => render(box(turnRunning));
/** The box of a conversation whose latest request was not seen starting: its line, pressed open. */
async function showEarlier() {
  const view = show();
  fireEvent.click(await screen.findByTestId('agent-undo-reopen'));
  return view;
}

/** One request, from its start to its end, over a store the test holds. */
async function afterRequest(before: Group[], after: Group[]) {
  const store = { changes: listing(before) };
  const undo = vi.fn();
  tauri.invoke.mockImplementation((command: string, args: { groupId: string | null }) =>
    Promise.resolve(command === 'agent_undo_changes' ? store.changes : undo(args.groupId)));
  const view = show(true);
  await waitFor(() => expect(tauri.invoke).toHaveBeenCalled());
  await act(async () => {});
  store.changes = listing(after);
  await act(async () => announceUndoChanges('chat'));
  view.rerender(box(false));
  return { view, store, undo };
}

describe('Changed this conversation', () => {
  afterEach(() => {
    tauri.invoke.mockReset();
    folder += 1;
  });

  it('lists this request\'s files and puts the earlier ones behind a closed row', async () => {
    const first = group('1-1', 1, ['wiki/a.md', 'wiki/b.md']);
    await afterRequest([first], [first, group('2-1', 2, ['wiki/c.md']), group('2-2', 2, [{ path: 'wiki/a.md', change: 'modified', heldBack: null }])]);
    const shown = await screen.findByTestId('agent-undo-changes');
    expect(shown).toHaveTextContent('Changed by this request');
    expect(within(shown).getByTestId('agent-undo-saved')).toHaveTextContent('2 files, saved');
    expect(screen.getAllByTestId('agent-undo-file').map((row) => row.textContent)).toEqual(['Addedwiki/c.md', 'Changedwiki/a.md']);
    expect(screen.queryByTestId('agent-undo-all')).toBeNull();

    fireEvent.click(screen.getByTestId('agent-undo-earlier-toggle'));
    expect(screen.getByTestId('agent-undo-earlier-toggle')).toHaveTextContent('2 files changed by earlier requests');
    expect(screen.getAllByTestId('agent-undo-group')).toHaveLength(1);
    expect(screen.getByTestId('agent-undo-all')).toBeEnabled();
  });

  it('keeps more than three files behind the chevron, and counts a file once however often it was written', async () => {
    const again = { path: 'wiki/a.md', change: 'modified' as const, heldBack: null };
    await afterRequest([], [group('1', 1, [{ ...again, change: 'created', heldBack: 'laterWrite' }]), group('2', 1, ['wiki/b.md', 'wiki/c.md', 'wiki/d.md']), group('3', 1, [again])]);
    expect(await screen.findByTestId('agent-undo-request-button')).toHaveTextContent('Undo 4');
    expect(screen.queryByTestId('agent-undo-file')).toBeNull();
    fireEvent.click(screen.getByTestId('agent-undo-files-toggle'));
    // Added by this request and changed by it again is still a file it added, and nothing holds it back.
    expect(screen.getAllByTestId('agent-undo-file').map((row) => row.textContent)).toEqual(['Addedwiki/a.md', 'Addedwiki/b.md', 'Addedwiki/c.md', 'Addedwiki/d.md']);
  });

  it('undoes this request newest first, past the file the person edited, and names only that one', async () => {
    const first = group('0', 1, ['wiki/before.md']);
    const own = [group('1', 2, ['wiki/a.md']), group('2', 2, ['wiki/b.md']), group('3', 2, ['wiki/c.md'])];
    const { store, undo } = await afterRequest([first], [first, ...own]);
    undo.mockImplementation((id: string) => {
      if (id === '2') return { restored: [], refused: [{ id, files: [{ path: 'wiki/b.md', reason: 'edited' }] }], changes: store.changes };
      store.changes = listing(store.changes.groups.map((one) => (one.id === id ? { ...one, undone: true } : one)));
      return { restored: [id], refused: [], changes: store.changes };
    });
    fireEvent.click(await screen.findByTestId('agent-undo-request-button'));
    expect(await screen.findByTestId('agent-undo-refused')).toHaveTextContent('Not undone: wiki/b.md.');
    expect(undo.mock.calls).toEqual([['3'], ['2'], ['1']]);
    expect(screen.getByTestId('agent-undo-saved')).toHaveTextContent('1 file, saved');
    expect(screen.getByTestId('agent-undo-request-button')).toHaveTextContent('Undo 1');
    expect(screen.getAllByTestId('agent-undo-file').map((row) => row.dataset.undone)).toEqual(['true', 'false', 'true']);

    // The box closes although the refusal was not answered: closing confirms nothing.
    fireEvent.click(screen.getByTestId('agent-undo-fold'));
    expect(screen.getByTestId('agent-undo-saved-line')).toHaveTextContent('2 files saved');
  });

  it('offers the rest of a refused request when no earlier request has a row for it', async () => {
    const { undo, store } = await afterRequest([], [group('1', 1, ['wiki/a.md']), group('2', 1, [{ path: 'wiki/b.md', change: 'created', heldBack: 'edited' }])]);
    expect(await screen.findByTestId('agent-undo-request-button'), 'the edited one stays').toHaveTextContent(/^Undo 1$/);
    undo.mockImplementation((id) => ({ restored: [], refused: [{ id, files: [{ path: 'wiki/b.md', reason: 'edited' }] }], changes: store.changes }));
    fireEvent.click(await screen.findByTestId('agent-undo-request-button'));
    fireEvent.click(await screen.findByTestId('agent-undo-all'));
    await waitFor(() => expect(undo).toHaveBeenLastCalledWith(null));
  });

  it('is one line while a request runs and after one that changed nothing, and remembers a close over a visit elsewhere', async () => {
    const first = group('1', 1, ['wiki/a.md']);
    const { view } = await afterRequest([], [first]);
    fireEvent.click(await screen.findByTestId('agent-undo-fold'));
    view.unmount();
    const back = show();
    expect(await screen.findByTestId('agent-undo-saved-line')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('agent-undo-reopen'));
    expect(screen.getByTestId('agent-undo-changes')).toHaveTextContent('Changed by this request');

    back.rerender(box(true));
    expect(screen.getByTestId('agent-undo-saved-line')).toHaveTextContent('1 file changed by earlier requests');
    await act(async () => {});
    back.rerender(box(false));
    expect(screen.getByTestId('agent-undo-saved-line')).toHaveTextContent('1 file changed by earlier requests');
    // What the request before it changed is an earlier request's now.
    fireEvent.click(screen.getByTestId('agent-undo-reopen'));
    expect(screen.getByTestId('agent-undo-changes')).toHaveTextContent('1 file changed by earlier requests');
    expect(screen.getAllByTestId('agent-undo-group')).toHaveLength(1);
  });

  it('leads with the concepts the request made, by kind, before its file count', async () => {
    await afterRequest([], [group('1-1', 1, ['domains/billing.md', 'capabilities/pay.md', 'capabilities/refund.md'])]);
    expect(await screen.findByText(/Made 1 domain · 2 capabilities/)).toBeInTheDocument();
  });

  it('undoes a rename as one group, and keeps a group whose file the person edited out of reach', async () => {
    let stored = rename;
    tauri.invoke.mockImplementation((command: string) => {
      if (command === 'agent_undo_changes') return Promise.resolve(stored);
      if (command === 'agent_undo_undo') {
        stored = { ...rename, groups: [{ ...rename.groups[0]!, undone: true }, rename.groups[1]!] };
        return Promise.resolve({ restored: ['1-1'], refused: [], changes: stored });
      }
      return Promise.reject(new Error(`unexpected ${command}`));
    });
    await showEarlier();
    const groups = await screen.findAllByTestId('agent-undo-group');
    expect(groups).toHaveLength(2);
    expect(within(groups[0]!).getByTestId('agent-undo-group-button')).toBeDisabled();

    fireEvent.click(within(groups[1]!).getByTestId('agent-undo-group-button'));
    await waitFor(() => expect(screen.getAllByTestId('agent-undo-group')[1]).toHaveAttribute('data-undone', 'true'));
    expect(tauri.invoke).toHaveBeenCalledWith('agent_undo_undo', { rootPath: `/vault-${folder}`, conversationId: 'chat', groupId: '1-1', unsaved: [] });
  });

  it.each([['one group', 'agent-undo-group-button'], ['all of them', 'agent-undo-all']])('names the documents with unsaved words when it undoes %s, and says what stayed for them', async (_what, press) => {
    tauri.invoke.mockImplementation((command: string, args: { unsaved?: string[] }) => {
      if (command === 'agent_undo_changes') return Promise.resolve(rename);
      const files = (args.unsaved ?? []).map((slug) => ({ path: `${slug}.md`, reason: 'edited' }));
      return Promise.resolve({ restored: [], refused: [{ id: '1-1', files }], changes: rename });
    });
    await showEarlier();
    const release = holdEditorText(documentDraftScope(`/vault-${folder}`), 'concepts/new-name');
    fireEvent.click((await screen.findAllByTestId(press)).at(-1)!);
    expect(await screen.findByTestId('agent-undo-refused')).toHaveTextContent('Not undone: concepts/new-name.md.');
    release();
  });

  it('says before the press which files Undo leaves to someone else, and that a long write may hold their words', async () => {
    tauri.invoke.mockResolvedValue(listing([group('1-1', 1, ['a.md'], { mayHoldOthers: true }), group('2-1', 2, ['b.md'])], {
      changedByOthers: [{ turn: 1, files: ['a.md', 'mine.md'] }], cannotTell: [],
    }));
    await showEarlier();
    const [first, ...rest] = await screen.findAllByTestId('agent-undo-others');
    expect(rest).toHaveLength(0);
    expect(first).toHaveTextContent('Left out of Undo: mine.md.');
    expect(first).toHaveTextContent(en.agentUndo.othersMayBeInside);
  });

  it('says a turn whose last scan failed is not listed yet, and lets Undo all record and undo it', async () => {
    let stored: UndoConversationChanges = { conversationId: 'chat', groups: [], unrecorded: true, cutShort: null, changedByOthers: [], cannotTell: [] };
    tauri.invoke.mockImplementation((command: string) => {
      if (command === 'agent_undo_changes') return Promise.resolve(stored);
      if (command === 'agent_undo_undo') {
        stored = { conversationId: 'chat', groups: [{ ...rename.groups[1]!, undone: true }], unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] };
        return Promise.resolve({ restored: ['2-1'], refused: [], changes: stored });
      }
      return Promise.reject(new Error(`unexpected ${command}`));
    });
    show();
    expect(await screen.findByTestId('agent-undo-unrecorded')).toHaveTextContent(en.agentUndo.unrecorded);
    fireEvent.click(screen.getByTestId('agent-undo-all'));
    await waitFor(() => expect(screen.queryByTestId('agent-undo-unrecorded')).toBeNull());
    expect(tauri.invoke).toHaveBeenCalledWith('agent_undo_undo', { rootPath: `/vault-${folder}`, conversationId: 'chat', groupId: null, unsaved: [] });
  });

  it('says in the reader\'s words why an undo stopped, never the store\'s English', async () => {
    tauri.invoke.mockImplementation((command: string) => command === 'agent_undo_changes'
      ? Promise.resolve(rename)
      : Promise.reject('file-kept-changing: concepts/new-name.md'));
    await showEarlier();
    fireEvent.click(await screen.findByTestId('agent-undo-all'));
    expect(await screen.findByRole('alert')).toHaveTextContent(en.agentUndo.reason.namedKeptChanging.replace('{path}', 'concepts/new-name.md'));
  });

  it('says an undo stopped partway and why, never that the files are as they were, and reads the list again', async () => {
    let stored = rename;
    tauri.invoke.mockImplementation((command: string) => {
      if (command === 'agent_undo_changes') return Promise.resolve(stored);
      stored = { ...rename, groups: [{ ...rename.groups[0]!, undoUnfinished: true }, { ...rename.groups[1]!, undone: true }] };
      return Promise.reject('undo-partway: write-failed: concepts/old-name.md: No space left on device (os error 28)');
    });
    await showEarlier();
    fireEvent.click(await screen.findByTestId('agent-undo-all'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(en.agentUndo.stoppedPartway.replace('{reason}', en.agentUndo.reason.namedNotWritten.replace('{path}', 'concepts/old-name.md')));
    await waitFor(() => expect(screen.getAllByTestId('agent-undo-group')[0]).toHaveAttribute('data-undone', 'true'));
    expect(screen.getAllByTestId('agent-undo-group-button').at(-1)).toBeEnabled();
  });

  it('says an undo the app did not finish is unfinished, and holds no such words over a file the person edited', async () => {
    const [half, edited] = rename.groups.map((group) => ({ ...group, undoUnfinished: true }));
    tauri.invoke.mockResolvedValueOnce({ ...rename, groups: [half!] });
    const { unmount } = show();
    expect(await screen.findByTestId('agent-undo-unfinished')).toHaveTextContent(en.agentUndo.unfinished);
    expect(screen.getAllByTestId('agent-undo-group-button').map((button) => button.textContent)).toContain(en.agentUndo.finishUndo);
    expect(screen.getByTestId('agent-undo-group-button')).toBeEnabled();
    expect(screen.queryByTestId('agent-undo-fold'), 'an undo half done is not put away').toBeNull();
    unmount();

    tauri.invoke.mockResolvedValueOnce({ ...rename, groups: [edited!] });
    await showEarlier();
    expect(await screen.findByTestId('agent-undo-group-button')).toBeDisabled();
    expect(screen.queryByTestId('agent-undo-unfinished')).toBeNull();
  });

  it('says the app closed during a turn, names what changed without saying who changed it, and folds', async () => {
    const changed = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'f.md', 'g.md'];
    tauri.invoke.mockResolvedValueOnce({ conversationId: 'chat', groups: [], unrecorded: false, cutShort: { changed } });
    const { unmount } = show();
    const notice = await screen.findByTestId('agent-undo-cut-short');
    expect(notice).toHaveTextContent(en.agentUndo.cutShort);
    expect(notice).toHaveTextContent('by the agent or by someone else: a.md, b.md, c.md, d.md, e.md and 2 more');
    expect(screen.queryByTestId('agent-undo-all')).toBeNull();
    fireEvent.click(screen.getByTestId('agent-undo-fold'));
    expect(screen.getByTestId('agent-undo-saved-line')).toHaveTextContent(en.agentUndo.heading);
    unmount();

    folder += 1;
    tauri.invoke.mockResolvedValueOnce({ ...rename, cutShort: { changed: [] } });
    show();
    expect((await screen.findByTestId('agent-undo-cut-short')).textContent).toBe(en.agentUndo.cutShort);
    expect(screen.getAllByTestId('agent-undo-group')).toHaveLength(2);
    expect(screen.getByTestId('agent-undo-all')).toBeEnabled();
  });

  it('leaves the room to a running request, and says the app closed once it ends', async () => {
    tauri.invoke.mockResolvedValue({ ...rename, cutShort: { changed: [] } });
    const view = show(true);
    expect(await screen.findByTestId('agent-undo-saved-line')).toBeInTheDocument();
    view.rerender(box(false));
    expect(await screen.findByTestId('agent-undo-cut-short')).toBeInTheDocument();
  });

  it('says what holds a write back, and never calls a later write or a letter case the person\'s edit', async () => {
    const [first, second] = rename.groups;
    const groups = [
      { ...first!, files: [{ path: 'twice.md', change: 'modified', heldBack: 'laterWrite' }] },
      { ...second!, files: [{ path: 'plan.md', change: 'deleted', heldBack: 'letterCase' }] },
    ];
    const listed = { ...rename, groups };
    const refused = groups.map((group) => ({ id: group.id, files: group.files.map(({ path, heldBack }) => ({ path, reason: heldBack })) }));
    tauri.invoke.mockImplementation((command: string) =>
      Promise.resolve(command === 'agent_undo_changes' ? listed : { restored: [], refused, changes: listed }));
    await showEarlier();
    const rows = await screen.findAllByTestId('agent-undo-group');
    expect(rows[1]).toHaveTextContent(en.agentUndo.laterWrite);
    expect(rows[0]).toHaveTextContent(en.agentUndo.letterCase);
    const buttons = screen.getAllByTestId('agent-undo-group-button');
    expect(buttons.map((button) => button.title)).toEqual([en.agentUndo.keptLetterCase, en.agentUndo.keptLaterWrite]);

    fireEvent.click(screen.getByTestId('agent-undo-all'));
    const notices = await screen.findAllByTestId('agent-undo-refused');
    expect(notices.map((notice) => notice.textContent)).toEqual([
      en.agentUndo.refusedLaterWrite.replace('{paths}', 'twice.md'),
      en.agentUndo.refusedLetterCase.replace('{paths}', 'plan.md'),
    ]);
  });

  it('counts only the writes that still stand once Atlas was closed since, and calls them the conversation\'s and not the last answer\'s', async () => {
    const [first, second] = rename.groups.map((one) => ({ ...one, undone: true }));
    tauri.invoke.mockResolvedValueOnce({ ...rename, groups: [first!, rename.groups[1]!] });
    const { unmount } = show();
    expect(await screen.findByTestId('agent-undo-saved-line')).toHaveTextContent('1 file saved in this conversation');
    unmount();

    tauri.invoke.mockResolvedValueOnce({ ...rename, groups: [first!, second!] });
    show();
    expect(await screen.findByTestId('agent-undo-saved-line')).toHaveTextContent(en.agentUndo.conversationAllUndone);
    expect(screen.getByTestId('agent-undo-reopen')).toHaveTextContent(en.agentUndo.showFiles);
    fireEvent.click(screen.getByTestId('agent-undo-reopen'));
    expect(screen.queryByTestId('agent-undo-all')).toBeNull();
  });

  it.each([[true, en.agentUndo.earlierAllUndone], [false, 'changed by earlier requests']])('says under an answer that wrote nothing that the files are of earlier requests, undone: %s', async (undone, line) => {
    tauri.invoke.mockResolvedValue({ ...rename, groups: rename.groups.map((one) => ({ ...one, undone })) });
    const view = show();
    await screen.findByTestId('agent-undo-saved-line');
    view.rerender(box(true));
    view.rerender(box(false));
    await waitFor(() => expect(screen.getByTestId('agent-undo-saved-line')).toHaveTextContent(line));
  });

  it('stays open for a press made the moment it is drawn', async () => {
    tauri.invoke.mockResolvedValueOnce(rename);
    const pressed = new Promise<void>((resolve) => {
      const drawn = new MutationObserver(() => {
        const reopen = screen.queryByTestId('agent-undo-reopen');
        if (!reopen) return;
        drawn.disconnect();
        reopen.click();
        resolve();
      });
      drawn.observe(document.body, { childList: true, subtree: true });
    });
    const view = show(true);
    await waitFor(() => pressed);
    await act(async () => {});
    view.rerender(box(true));
    expect(screen.getByTestId('agent-undo-all')).toBeInTheDocument();
  });

  it('holds every Undo while a turn runs, and shows nothing for a conversation that changed nothing', async () => {
    tauri.invoke.mockResolvedValueOnce(rename);
    const { unmount } = show(true);
    fireEvent.click(await screen.findByTestId('agent-undo-reopen'));
    expect(screen.getByTestId('agent-undo-all')).toBeDisabled();
    expect(screen.getAllByTestId('agent-undo-group-button')[0]).toBeDisabled();
    unmount();

    folder += 1;
    tauri.invoke.mockResolvedValueOnce({ conversationId: 'chat', groups: [] });
    show();
    await waitFor(() => expect(tauri.invoke).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('agent-undo-changes')).toBeNull();
  });

  describe('files nobody can tell who changed', () => {
    type CannotTell = UndoConversationChanges['cannotTell'][number];
    const unsure = (over: Partial<CannotTell> = {}): CannotTell => ({
      id: 'u-1', turn: 1, path: 'wiki/plan.md', change: 'modified', heldBack: null, undone: false, why: 'since-a-command',
      before: { kind: 'text', text: 'one\ntwo\n' }, after: { kind: 'text', text: 'one\nthree\n' }, ...over,
    });
    const openRow = async () => fireEvent.click(within(await screen.findByTestId('agent-undo-cannot-tell-file')).getByRole('button'));

    it('stand apart from what the one press gives back, whose number leaves them out', async () => {
      const own = [group('1', 1, ['wiki/a.md'])];
      const { store, undo } = await afterRequest([], own);
      store.changes = listing(own, { cannotTell: [unsure()] });
      await act(async () => announceUndoChanges('chat'));
      expect(await screen.findByTestId('agent-undo-cannot-tell')).toHaveTextContent('1 file to check before undoing');
      undo.mockImplementation((id: string) => {
        store.changes = listing([{ ...own[0]!, undone: true }], { cannotTell: [unsure()] });
        return { restored: [id], refused: [], changes: store.changes };
      });
      expect(screen.getByTestId('agent-undo-request-button')).toHaveTextContent('Undo 1');
      fireEvent.click(screen.getByTestId('agent-undo-request-button'));
      await waitFor(() => expect(undo.mock.calls).toEqual([['1']]));
      await waitFor(() => expect(screen.queryByTestId('agent-undo-request-button')).toBeNull());
      expect(screen.getByTestId('agent-undo-cannot-tell-file')).toHaveAttribute('data-undone', 'false');
      expect(screen.getByTestId('agent-undo-saved'), 'not all of it is back').toHaveTextContent(/^Undone$/);
    });

    it('are left by the Undo of every request, which then says how many it takes', async () => {
      tauri.invoke.mockResolvedValue(listing([group('1', 1, ['wiki/a.md', 'wiki/b.md'])], { cannotTell: [unsure()] }));
      show();
      expect(await screen.findByTestId('agent-undo-all')).toHaveTextContent(/^Undo 2$/);
    });

    it.each([[true, en.agentUndo.conversationAllUndone, en.agentUndo.showFiles], [false, en.agentUndo.heading, en.agentUndo.reopen]])('stand alone in the folded line as what the agent wrote does, undone: %s', async (undone, line, button) => {
      tauri.invoke.mockResolvedValue(listing([], { cannotTell: [unsure({ undone })] }));
      show();
      if (!undone) fireEvent.click(await screen.findByTestId('agent-undo-fold'));
      expect(await screen.findByTestId('agent-undo-saved-line')).toHaveTextContent(line);
      expect(screen.getByTestId('agent-undo-reopen')).toHaveTextContent(button);
    });

    it('show both texts before the press that puts one back, alone', async () => {
      let stands = listing([], { cannotTell: [unsure()] });
      const undo = vi.fn((id: string) => {
        stands = listing([], { cannotTell: [unsure({ undone: true })] });
        return { restored: [id], refused: [], changes: stands };
      });
      tauri.invoke.mockImplementation((command: string, args: { groupId: string }) =>
        Promise.resolve(command === 'agent_undo_changes' ? stands : undo(args.groupId)));
      show();
      expect(await screen.findByTestId('agent-undo-cannot-tell')).toBeInTheDocument();
      expect(screen.queryByTestId('agent-undo-cannot-tell-button')).toBeNull();
      await openRow();
      expect([...screen.getByTestId('changed-lines').querySelectorAll('[data-line]')].map((row) => row.textContent)).toEqual(['one', '−Earlier line: two', '+Line now: three']);
      fireEvent.click(screen.getByTestId('agent-undo-cannot-tell-button'));
      await waitFor(() => expect(undo.mock.calls).toEqual([['u-1']]));
      await waitFor(() => expect(screen.queryByTestId('agent-undo-cannot-tell-button')).toBeNull());
    });

    it.each<[string, Partial<CannotTell>, string]>([
      ['too long', { after: { kind: 'too-long' } }, en.agentUndo.cannotTell.tooLong],
      ['no text', { before: { kind: 'not-text' } }, en.agentUndo.cannotTell.notText],
      ['no copy', { before: { kind: 'not-kept' } }, en.agentUndo.cannotTell.notKept],
    ])('offer no press where a text cannot be seen: %s', async (_, over, words) => {
      tauri.invoke.mockResolvedValue(listing([], { cannotTell: [unsure(over)] }));
      show();
      await openRow();
      expect(screen.getByTestId('agent-undo-cannot-tell-unshown')).toHaveTextContent(words);
      expect(screen.queryByTestId('agent-undo-cannot-tell-button')).toBeNull();
    });

    it('say that the press removes a file that was not there before, and hold it while a turn runs', async () => {
      tauri.invoke.mockResolvedValue(listing([], { cannotTell: [unsure({ change: 'created', before: { kind: 'no-file' } })] }));
      show(true);
      fireEvent.click(await screen.findByTestId('agent-undo-reopen'));
      await openRow();
      expect(screen.getByTestId('agent-undo-cannot-tell')).toHaveTextContent(en.agentUndo.cannotTell.wasNoFile);
      expect(screen.getByTestId('agent-undo-cannot-tell-button')).toHaveTextContent(en.agentUndo.cannotTell.remove);
      expect(screen.getByTestId('agent-undo-cannot-tell-button')).toBeDisabled();
    });

    /** A store that gives back what it lists, and answers any other id as Rust does. */
    const holding = (files: CannotTell[], lists = files) => {
      const store = { files, pressed: [] as string[] };
      let isFirst = true;
      tauri.invoke.mockImplementation((command: string, { groupId }: { groupId: string }) => {
        if (command === 'agent_undo_changes') {
          const listed = isFirst ? files : store.files;
          isFirst = false;
          store.files = store.files === files ? lists : store.files;
          return Promise.resolve(listing([], { cannotTell: listed }));
        }
        store.pressed.push(groupId);
        if (!store.files.some(({ id }) => id === groupId)) return Promise.reject('unknown-group');
        store.files = store.files.map((file) => (file.id === groupId ? { ...file, undone: true } : file));
        return Promise.resolve({ restored: [groupId], refused: [], changes: listing([], { cannotTell: store.files }) });
      });
      return store;
    };
    const many = (count: number) => Array.from({ length: count }, (_, at) => unsure({ id: `u-${at}`, path: `notes/${at}.md` }));

    it('say why Atlas cannot tell, the reason of the newest first', async () => {
      const { why } = en.agentUndo.cannotTell;
      const reasons = [[null, why.byAnEarlierAtlas], ['not-heard', why.notHeard], ['not-copied', why.notCopied], ['tool-without-proof', why.toolWithoutProof], ['over-the-agents', why.overTheAgents], ['since-a-command', why.sinceACommand]] as const;
      holding(reasons.map(([reason], at) => unsure({ id: `u-${at}`, path: `notes/${at}.md`, turn: at, why: reason })));
      show();
      const said = [...(await screen.findByTestId('agent-undo-cannot-tell')).querySelectorAll('div > p + ul')].map((list) => list.previousElementSibling!.textContent);
      expect(said).toEqual(reasons.map(([, words]) => words).toReversed());
    });

    it('show the words the person saved before a tool wrote the whole file over them', async () => {
      holding([unsure({ why: 'tool-without-proof', before: { kind: 'text', text: 'one\nwords of the person\n' }, after: { kind: 'text', text: 'one\nof the agent\n' } })]);
      show();
      await openRow();
      const list = screen.getByTestId('agent-undo-cannot-tell');
      expect(list).toHaveTextContent('The earlier text may hold words you saved.');
      expect(list).toHaveTextContent('Earlier line: words of the person');
      expect(list).toHaveTextContent('Line now: of the agent');
      expect(within(list).getByTestId('agent-undo-cannot-tell-button')).toBeEnabled();
    });

    it('go back together only after a second press, which leaves what cannot be compared or is held', async () => {
      const store = holding([...many(2), unsure({ id: 'new', path: 'new.md', change: 'created', before: { kind: 'no-file' } }), unsure({ id: 'held', path: 'held.md', heldBack: 'laterWrite' }), unsure({ id: 'long', path: 'long.md', after: { kind: 'too-long' } }), unsure({ id: 'back', path: 'back.md', undone: true })]);
      show();
      fireEvent.click(await screen.findByTestId('agent-undo-cannot-tell-all'));
      expect(screen.getByTestId('agent-undo-cannot-tell-ask')).toHaveTextContent('All 3 files go back to their earlier text. What you wrote in them since then goes too, and cannot be brought back here. 1 of them did not exist before and is removed.');
      expect(store.pressed).toEqual([]);
      fireEvent.click(screen.getByText(en.agentUndo.cannotTell.keep));
      expect(screen.queryByTestId('agent-undo-cannot-tell-ask')).toBeNull();
      fireEvent.click(screen.getByTestId('agent-undo-cannot-tell-all'));
      fireEvent.click(screen.getByTestId('agent-undo-cannot-tell-all-confirm'));
      await waitFor(() => expect(store.pressed).toEqual(['new', 'u-1', 'u-0']));
      await waitFor(() => expect(screen.getByTestId('agent-undo-cannot-tell')).toHaveTextContent('No files left to check'));
      expect(screen.getByTestId('agent-undo-cannot-go-back')).toHaveTextContent('2 files Atlas cannot put back');
      expect(screen.queryByTestId('agent-undo-cannot-tell-all')).toBeNull();
    });

    it('stand once however often they changed, each change with its own press, the newest first', async () => {
      const older = unsure({ id: 'older', turn: 1, heldBack: 'edited', change: 'created', before: { kind: 'no-file' }, after: { kind: 'text', text: 'one\n' } });
      const newer = unsure({ id: 'newer', turn: 2, before: { kind: 'text', text: 'one\n' } });
      const store = holding([older, newer, unsure({ id: 'other', path: 'wiki/other.md' })]);
      show();
      expect(await screen.findByTestId('agent-undo-cannot-tell')).toHaveTextContent('2 files to check before undoing');
      const rows = screen.getAllByTestId('agent-undo-cannot-tell-file');
      expect(rows.map((row) => row.textContent)).toEqual(['Addedwiki/plan.md', 'Changedwiki/other.md']);
      fireEvent.click(within(rows[0]!).getByRole('button'));
      const [first, second] = screen.getAllByTestId('agent-undo-cannot-tell-change');
      expect(second).toHaveTextContent(en.agentUndo.cannotTell.afterTheLater);
      expect(within(second!).getByTestId('agent-undo-cannot-tell-button')).toBeDisabled();
      fireEvent.click(within(first!).getByTestId('agent-undo-cannot-tell-button'));
      await waitFor(() => expect(store.pressed).toEqual(['newer']));
    });

    it('are not called files to undo where nothing puts them back', async () => {
      tauri.invoke.mockResolvedValue(listing([], { cannotTell: [unsure({ before: { kind: 'not-kept' } }), unsure({ id: 'u-2', path: 'wiki/mine.md', heldBack: 'edited' })] }));
      show();
      const list = await screen.findByTestId('agent-undo-cannot-tell');
      expect(list).toHaveAccessibleName('2 files Atlas cannot put back');
      expect(list).not.toHaveTextContent('before undoing');
    });

    it('that the agent wrote too stand where a press puts them back, and no count names them twice', async () => {
      const formatted = unsure({ path: 'wiki/a.md', why: 'over-the-agents' });
      const held = (path: string) => ({ path, change: 'modified' as const, heldBack: 'edited' as const });
      tauri.invoke.mockResolvedValue(listing(
        [group('1', 1, [held('wiki/a.md')]), group('2', 1, ['wiki/b.md']), group('3', 1, [held('wiki/c.md')])],
        { cannotTell: [formatted, unsure({ id: 'u-2', path: 'wiki/c.md', before: { kind: 'not-kept' } })] },
      ));
      show();
      expect((await screen.findAllByTestId('agent-undo-file')).map((row) => row.textContent)).toEqual(['Addedwiki/b.md', `Changedwiki/c.md${en.agentUndo.editedSince}`]);
      expect(screen.getAllByTestId('agent-undo-cannot-tell-file').map((row) => row.textContent)).toEqual(['Changedwiki/a.md']);
      expect(screen.getByTestId('agent-undo-all')).toHaveTextContent(/^Undo 1$/);
    });

    it('of a list that changed since give nothing back and say so, and the others go back', async () => {
      const seen = many(2);
      const store = holding(seen, [seen[0]!, { ...seen[1]!, id: 'u-1-anew', after: { kind: 'text', text: 'mine\n' } }]);
      show();
      fireEvent.click(await screen.findByTestId('agent-undo-cannot-tell-all'));
      fireEvent.click(screen.getByTestId('agent-undo-cannot-tell-all-confirm'));
      expect(await screen.findByTestId('agent-undo-outdated')).toHaveTextContent('Not undone: notes/1.md. This file is as before your press, because the list had changed');
      expect(store.pressed).toEqual(['u-1', 'u-0']);
      expect(store.files.map(({ id, undone }) => [id, undone])).toEqual([['u-0', true], ['u-1-anew', false]]);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('that are old ids together are told in one notice of theirs alone', async () => {
      const seen = many(3);
      holding(seen, [seen[0]!, ...seen.slice(1).map((file) => ({ ...file, id: `${file.id}-anew` }))]);
      show();
      fireEvent.click(await screen.findByTestId('agent-undo-cannot-tell-all'));
      fireEvent.click(screen.getByTestId('agent-undo-cannot-tell-all-confirm'));
      expect(await screen.findByTestId('agent-undo-outdated')).toHaveTextContent('Not undone: notes/1.md, notes/2.md. These files are as before your press');
    });

    it('stand in sight up to six, and more of them behind a press', async () => {
      holding(many(30));
      show();
      expect(await screen.findAllByTestId('agent-undo-cannot-tell-file')).toHaveLength(5);
      fireEvent.click(screen.getByTestId('agent-undo-cannot-tell-more'));
      expect(screen.getAllByTestId('agent-undo-cannot-tell-file')).toHaveLength(30);
      expect(screen.queryByTestId('agent-undo-cannot-tell-more')).toBeNull();
    });
  });
});
