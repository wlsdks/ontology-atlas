import { fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { documentDraftScope, holdEditorText } from '@/entities/docs-vault';
import type { UndoConversationChanges } from '@/shared/lib/agent-undo';
import { ChangedThisConversation } from './ChangedThisConversation';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn(() => true) }));
vi.mock('@tauri-apps/api/core', () => tauri);

const rename: UndoConversationChanges = {
  conversationId: 'chat',
  groups: [
    {
      id: '1-1',
      turn: 1,
      undone: false, undoUnfinished: false,
      files: [
        { path: 'concepts/new-name.md', change: 'created', heldBack: null },
        { path: 'concepts/old-name.md', change: 'deleted', heldBack: null },
        { path: 'concepts/referrer.md', change: 'modified', heldBack: null },
      ],
    },
    { id: '2-1', turn: 2, undone: false, undoUnfinished: false, files: [{ path: 'concepts/later.md', change: 'modified', heldBack: 'edited' }] },
  ],
  unrecorded: false,
  cutShort: null,
};

function show(turnRunning = false) {
  return render(
    <IntlProvider locale="en" messages={en}>
      <ChangedThisConversation rootPath="/vault" conversationId="chat" turnRunning={turnRunning} />
    </IntlProvider>,
  );
}

describe('Changed this conversation', () => {
  afterEach(() => tauri.invoke.mockReset());

  it('leads with the concepts the conversation made, by kind, before its file count', async () => {
    const firstMap: UndoConversationChanges = {
      conversationId: 'chat',
      groups: [{
        id: '1-1', turn: 1, undone: false, undoUnfinished: false,
        files: [
          { path: 'domains/billing.md', change: 'created', heldBack: null },
          { path: 'capabilities/pay.md', change: 'created', heldBack: null },
          { path: 'capabilities/refund.md', change: 'created', heldBack: null },
        ],
      }],
      unrecorded: false,
      cutShort: null,
    };
    tauri.invoke.mockImplementation((command: string) =>
      command === 'agent_undo_changes' ? Promise.resolve(firstMap) : Promise.reject(new Error(`unexpected ${command}`)));
    show();
    const box = await screen.findByTestId('agent-undo-changes');
    expect(within(box).getByText(/Made 1 domain · 2 capabilities/)).toBeInTheDocument();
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
    show();
    const groups = await screen.findAllByTestId('agent-undo-group');
    expect(groups).toHaveLength(2);
    expect(within(groups[1]!).getByTestId('agent-undo-group-button')).toBeDisabled();

    fireEvent.click(within(groups[0]!).getByTestId('agent-undo-group-button'));
    await waitFor(() => expect(screen.getAllByTestId('agent-undo-group')[0]).toHaveAttribute('data-undone', 'true'));
    expect(tauri.invoke).toHaveBeenCalledWith('agent_undo_undo', { rootPath: '/vault', conversationId: 'chat', groupId: '1-1', unsaved: [] });
  });

  it.each([['one group', 'agent-undo-group-button'], ['all of them', 'agent-undo-all']])('names the documents with unsaved words when it undoes %s, and says what stayed for them', async (_what, press) => {
    tauri.invoke.mockImplementation((command: string, args: { unsaved?: string[] }) => {
      if (command === 'agent_undo_changes') return Promise.resolve(rename);
      const files = (args.unsaved ?? []).map((slug) => ({ path: `${slug}.md`, reason: 'edited' }));
      return Promise.resolve({ restored: [], refused: [{ id: '1-1', files }], changes: rename });
    });
    show();
    const release = holdEditorText(documentDraftScope('/vault'), 'concepts/new-name');
    fireEvent.click((await screen.findAllByTestId(press))[0]!);
    release();
    expect(await screen.findByTestId('agent-undo-refused')).toHaveTextContent('Not undone: concepts/new-name.md.');
  });

  it('says a turn whose last scan failed is not listed yet, and lets Undo all record and undo it', async () => {
    let stored: UndoConversationChanges = { conversationId: 'chat', groups: [], unrecorded: true, cutShort: null };
    tauri.invoke.mockImplementation((command: string) => {
      if (command === 'agent_undo_changes') return Promise.resolve(stored);
      if (command === 'agent_undo_undo') {
        stored = { conversationId: 'chat', groups: [{ ...rename.groups[1]!, undone: true }], unrecorded: false, cutShort: null };
        return Promise.resolve({ restored: ['2-1'], refused: [], changes: stored });
      }
      return Promise.reject(new Error(`unexpected ${command}`));
    });
    show();
    expect(await screen.findByTestId('agent-undo-unrecorded')).toHaveTextContent(en.agentUndo.unrecorded);
    fireEvent.click(screen.getByTestId('agent-undo-all'));
    await waitFor(() => expect(screen.queryByTestId('agent-undo-unrecorded')).toBeNull());
    expect(tauri.invoke).toHaveBeenCalledWith('agent_undo_undo', { rootPath: '/vault', conversationId: 'chat', groupId: null, unsaved: [] });
  });

  it('says in the reader\'s words why an undo stopped, never the store\'s English', async () => {
    tauri.invoke.mockImplementation((command: string) => command === 'agent_undo_changes'
      ? Promise.resolve(rename)
      : Promise.reject('file-kept-changing: concepts/new-name.md'));
    show();
    fireEvent.click(await screen.findByTestId('agent-undo-all'));
    expect(await screen.findByRole('alert')).toHaveTextContent(en.agentUndo.reason.keptChanging);
  });

  it('says an undo stopped partway and why, never that the files are as they were, and reads the list again', async () => {
    let stored = rename;
    tauri.invoke.mockImplementation((command: string) => {
      if (command === 'agent_undo_changes') return Promise.resolve(stored);
      stored = { ...rename, groups: [{ ...rename.groups[0]!, undoUnfinished: true }, { ...rename.groups[1]!, undone: true }] };
      return Promise.reject('undo-partway: write-failed: concepts/old-name.md: No space left on device (os error 28)');
    });
    show();
    fireEvent.click(await screen.findByTestId('agent-undo-all'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(en.agentUndo.stoppedPartway.replace('{reason}', en.agentUndo.reason.fileNotWritten));
    await waitFor(() => expect(screen.getAllByTestId('agent-undo-group')[1]).toHaveAttribute('data-undone', 'true'));
    expect(screen.getAllByTestId('agent-undo-group-button')[0]).toBeEnabled();
  });

  it('says an undo the app did not finish is unfinished, and holds no such words over a file the person edited', async () => {
    const [half, edited] = rename.groups.map((group) => ({ ...group, undoUnfinished: true }));
    tauri.invoke.mockResolvedValueOnce({ ...rename, groups: [half!] });
    const { unmount } = show();
    expect(await screen.findByTestId('agent-undo-unfinished')).toHaveTextContent(en.agentUndo.unfinished);
    expect(screen.getAllByTestId('agent-undo-group-button').map((button) => button.textContent)).toContain(en.agentUndo.finishUndo);
    expect(screen.queryByTestId('agent-undo-saved'), 'half back is not "saved in the folder"').toBeNull();
    expect(screen.getByTestId('agent-undo-group-button')).toBeEnabled();
    expect(screen.getByTestId('agent-undo-ok')).toBeDisabled();
    unmount();

    tauri.invoke.mockResolvedValueOnce({ ...rename, groups: [edited!] });
    show();
    expect(await screen.findByTestId('agent-undo-group-button')).toBeDisabled();
    expect(screen.queryByTestId('agent-undo-unfinished')).toBeNull();
  });

  it('says the app closed during a turn, names what changed without saying who changed it, and folds on OK', async () => {
    const changed = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'f.md', 'g.md'];
    tauri.invoke.mockResolvedValueOnce({ conversationId: 'chat', groups: [], unrecorded: false, cutShort: { changed } });
    const { unmount } = show();
    const notice = await screen.findByTestId('agent-undo-cut-short');
    expect(notice).toHaveTextContent(en.agentUndo.cutShort);
    expect(notice).toHaveTextContent('by the agent or by someone else: a.md, b.md, c.md, d.md, e.md and 2 more');
    expect(screen.queryByTestId('agent-undo-all')).toBeNull();
    fireEvent.click(screen.getByTestId('agent-undo-ok'));
    expect(screen.getByTestId('agent-undo-saved-line')).toHaveTextContent(en.agentUndo.heading);
    unmount();

    tauri.invoke.mockResolvedValueOnce({ ...rename, cutShort: { changed: [] } });
    show();
    expect((await screen.findByTestId('agent-undo-cut-short')).textContent).toBe(en.agentUndo.cutShort);
    expect(screen.getAllByTestId('agent-undo-group')).toHaveLength(2);
    expect(screen.getByTestId('agent-undo-all')).toBeEnabled();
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
    show();
    const rows = await screen.findAllByTestId('agent-undo-group');
    expect(rows[0]).toHaveTextContent(en.agentUndo.laterWrite);
    expect(rows[1]).toHaveTextContent(en.agentUndo.letterCase);
    const buttons = screen.getAllByTestId('agent-undo-group-button');
    expect(buttons.map((button) => button.title)).toEqual([en.agentUndo.keptLaterWrite, en.agentUndo.keptLetterCase]);

    fireEvent.click(screen.getByTestId('agent-undo-all'));
    const notices = await screen.findAllByTestId('agent-undo-refused');
    expect(notices.map((notice) => notice.textContent)).toEqual([
      en.agentUndo.refusedLaterWrite.replace('{paths}', 'twice.md'),
      en.agentUndo.refusedLetterCase.replace('{paths}', 'plan.md'),
    ]);
  });

  it('says the files are saved, folds to one line on OK without writing, and reopens with undo still offered', async () => {
    tauri.invoke.mockImplementation((command: string) =>
      command === 'agent_undo_changes' ? Promise.resolve(rename) : Promise.reject(new Error(`unexpected ${command}`)));
    show();
    const box = await screen.findByTestId('agent-undo-changes');
    expect(within(box).getByTestId('agent-undo-saved')).toHaveTextContent('Saved in the folder');

    fireEvent.click(within(box).getByTestId('agent-undo-ok'));
    expect(await screen.findByTestId('agent-undo-saved-line')).toHaveTextContent('4 files saved');
    expect(screen.queryByTestId('agent-undo-group')).toBeNull();
    expect(screen.queryByTestId('agent-undo-all')).toBeNull();
    expect(tauri.invoke.mock.calls.filter(([command]) => command !== 'agent_undo_changes')).toEqual([]);

    fireEvent.click(screen.getByTestId('agent-undo-reopen'));
    expect(await screen.findAllByTestId('agent-undo-group')).toHaveLength(2);
    expect(screen.getByTestId('agent-undo-all')).toBeEnabled();
    expect(screen.getAllByTestId('agent-undo-group-button')[0]).toBeEnabled();
  });

  it('counts only the writes that still stand, and says so once every one is undone', async () => {
    const [first, second] = rename.groups.map((group) => ({ ...group, undone: true }));
    tauri.invoke.mockResolvedValueOnce({ ...rename, groups: [first!, rename.groups[1]!] });
    const { unmount } = show();
    expect(await screen.findByTestId('agent-undo-saved')).toHaveTextContent('1 file saved');
    fireEvent.click(screen.getByTestId('agent-undo-ok'));
    expect(await screen.findByTestId('agent-undo-saved-line')).toHaveTextContent('1 file saved');
    unmount();

    tauri.invoke.mockResolvedValueOnce({ ...rename, groups: [first!, second!] });
    show();
    expect(await screen.findByTestId('agent-undo-saved')).toHaveTextContent(en.agentUndo.allUndone);
    fireEvent.click(screen.getByTestId('agent-undo-ok'));
    expect(await screen.findByTestId('agent-undo-saved-line')).toHaveTextContent(en.agentUndo.allUndone);
  });

  it('holds every Undo while a turn runs, and shows nothing for a conversation that changed nothing', async () => {
    tauri.invoke.mockResolvedValueOnce(rename);
    const { unmount } = show(true);
    expect(await screen.findByTestId('agent-undo-all')).toBeDisabled();
    unmount();

    tauri.invoke.mockResolvedValueOnce({ conversationId: 'chat', groups: [] });
    show();
    await waitFor(() => expect(tauri.invoke).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('agent-undo-changes')).toBeNull();
  });
});
