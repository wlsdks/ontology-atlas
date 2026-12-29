import { act, renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { answerDraftKey, useAnswerDrafts } from '@/features/question-answer';
import { workRuns } from '@/features/work-run';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';

import type { ForYouQuestionRow } from './for-you-row';
import { questionKey } from './for-you-row';
import { useAnswers } from './use-answers';
import { useVaultRows } from './use-for-you-sources';

const folder = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-for-you', () => ({ readForYouRows: folder.read }));
// What a person writes into a kept document goes another way, with its own test.
vi.mock('./use-kept-answers', () => ({ useKeptAnswers: () => ({}) }));
const panel = vi.hoisted(() => ({ send: vi.fn(), forget: vi.fn(), show: vi.fn(), folder: 'free', left: null as { work: string } | null, turns: new Map<string, unknown>() }));
vi.mock('@/widgets/agent-talk-panel', async () => ({
  ...(await vi.importActual<object>('@/widgets/agent-talk-panel/model/answer-turn/conversation-door')),
  answerTurnKey: (_root: string, slug: string, statement: string) => `${slug}:${statement}`,
  answerTurns: { read: () => panel.turns, subscribe: () => () => undefined, send: panel.send, forget: panel.forget, cancel: vi.fn(), stop: vi.fn(), undo: vi.fn(), showConversation: panel.show },
  folderAgents: () => panel.folder,
  followDraft: vi.fn(),
  useFolderAgents: () => panel.folder,
  useLeftCommand: () => panel.left,
  useUnverifiedConversation: () => ({ route: 'agent', runtime: { label: 'Claude Code' }, dockProps: { keepKey: 'dock' } }),
}));

afterEach(() => {
  panel.folder = 'free';
  panel.left = null;
  panel.turns = new Map();
  workRuns.reset();
  vi.clearAllMocks();
});

const row: ForYouQuestionRow = { kind: 'question', slug: 'q', line: 4, statement: 'Shared?', name: null, domain: null, document: null };
const other: ForYouQuestionRow = { ...row, slug: 'r' };
const turnOf = (next: Partial<AnswerTurn>): AnswerTurn => ({
  key: 'q:Shared?', rootPath: '/v', slug: 'q', statement: 'Shared?', subject: 'question', keepKey: 'dock', sessionId: 's-1', typed: 'Yes.', agent: 'Claude Code', from: 'forYou', phase: 'settled', startedAt: 10, endedAt: 20,
  waitKey: null, undoable: true, steps: [], outcome: 'written', passage: null, said: null, undo: 'ready', undoFiles: [], ...next,
});

function answers(turn?: AnswerTurn) {
  const turns = new Map(turn ? [[turn.key, turn]] : []);
  panel.turns = turns;
  const onGone = vi.fn();
  const open = vi.fn();
  const onInHand = vi.fn();
  const hook = renderHook(() => useAnswers({ rootPath: '/v', turns, selectedKey: questionKey(row), open, onGone, onInHand }), {
    wrapper: ({ children }) => <IntlProvider locale="en" messages={{}}>{children}</IntlProvider>,
  });
  return { ...hook, onGone, open, onInHand };
}

it('a question reworded under a half-written answer keeps its row until the words are discarded', async () => {
  const asks = (statement: string) => ({ kept: [], documents: [], questions: [{ slug: 'q', line: 4, statement, name: 'Cache', domain: null }] });
  const none = { turns: new Map(), sent: new Map(), answered: [], stamp: '' };
  folder.read.mockResolvedValue(asks('Shared?'));
  const hook = renderHook(({ stamp, inHand }: { stamp: number; inHand: { slug: string; statement: string } | null }) => ({ rows: useVaultRows('/v', stamp, 0, none, inHand), change: useAnswerDrafts()[1] }), {
    initialProps: { stamp: 1, inHand: null as { slug: string; statement: string } | null },
    wrapper: ({ children }) => <IntlProvider locale="en" messages={{}}>{children}</IntlProvider>,
  });
  const statements = () => {
    const { rows } = hook.result.current;
    return rows.status === 'ready' ? rows.rows.map((row) => ('statement' in row ? row.statement : '')) : null;
  };
  await vi.waitFor(() => expect(statements()).toEqual(['Shared?']));
  const type = (text: string) => act(() => hook.result.current.change((drafts) => ({ ...drafts, [answerDraftKey('/v', { slug: 'q', statement: 'Shared?' })]: text })));
  type('Yes, one for');
  folder.read.mockResolvedValue(asks('Is it shared?'));
  hook.rerender({ stamp: 2, inHand: null });
  await vi.waitFor(() => expect(statements()).toEqual(['Is it shared?', 'Shared?']));
  // Its document is read for it, though no question of its own may be left there.
  expect(folder.read).toHaveBeenLastCalledWith('/v', 'en', ['q']);
  // Clearing the field to write it anew leaves its item under the cursor, until the person leaves it.
  hook.rerender({ stamp: 2, inHand: { slug: 'q', statement: 'Shared?' } });
  type('');
  expect(statements()).toEqual(['Is it shared?', 'Shared?']);
  hook.rerender({ stamp: 2, inHand: null });
  expect(statements()).toEqual(['Is it shared?']);
});

describe('words typed for a question that is gone', () => {
  const goneRow: ForYouQuestionRow = { ...row, left: true, gone: 'words' };

  it('move whole to another question, and come back after a discard without taking what was typed since', () => {
    const { result: page } = answers();
    act(() => page.current.onDraft(goneRow, 'Yes, one for all.'));
    act(() => page.current.onMove(goneRow, other));
    expect([page.current.draftOf(goneRow), page.current.draftOf(other)]).toEqual(['', 'Yes, one for all.']);
    act(() => page.current.onDiscard(other));
    expect(page.current.draftOf(other)).toBe('');
    act(() => page.current.onRestore(other, 'Yes, one for all.'));
    expect(page.current.draftOf(other)).toBe('Yes, one for all.');
    act(() => page.current.onDraft(other, 'Newer words.'));
    act(() => page.current.onRestore(other, 'Older words.'));
    expect(page.current.draftOf(other)).toBe('Older words.\n\nNewer words.');
    act(() => page.current.onDiscard(other));
  });

  it('are let go of with the hold on their item, which the field takes', () => {
    const { result: page, onInHand } = answers();
    act(() => page.current.onEnterField(row));
    expect(onInHand).toHaveBeenLastCalledWith({ rootPath: '/v', question: { slug: row.slug, statement: row.statement } });
    for (const step of [() => page.current.onDiscard(goneRow), () => page.current.onMove(goneRow, other), () => page.current.onSend(row), () => page.current.onDone(row)]) {
      onInHand.mockClear();
      act(step);
      expect(onInHand).toHaveBeenCalledExactlyOnceWith(null);
    }
  });
});

describe('sending from Needs you', () => {
  it.each(['unread', 'working', 'stopped', 'noAgent'] as const)('keeps the reason when the answer did not go: %s', async (result) => {
    panel.send.mockResolvedValue(result);
    const { result: page } = answers();
    await act(async () => page.current.onSend(row));
    expect(page.current.refusedOf?.(row)).toBe(result);
    expect(page.current.refusedOf?.(other)).toBeNull();
    act(() => page.current.onDraft(row, 'Then no.'));
    expect(page.current.refusedOf?.(row)).toBeNull();
  });

  it('says a question left its document, and holds no reason for one that went', async () => {
    const { result: page, onGone } = answers();
    panel.send.mockResolvedValue('gone');
    await act(async () => page.current.onSend(row));
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(page.current.refusedOf?.(row)).toBeNull();
  });

  it('drops a reason once the folder itself shows it, so it does not outlast the agent', async () => {
    panel.send.mockResolvedValue('working');
    const { result: page, rerender } = answers();
    await act(async () => page.current.onSend(row));
    panel.folder = 'working';
    rerender();
    panel.folder = 'free';
    rerender();
    expect(page.current.refusedOf?.(row)).toBeNull();
  });

  it('drops the reason of a command that has ended', async () => {
    panel.send.mockResolvedValue('running');
    const { result: page, rerender } = answers();
    await act(async () => page.current.onSend(row));
    expect(page.current.refusedOf?.(row)).toBe('running');
    panel.left = { work: 'running' };
    rerender();
    expect(page.current.leftCommand).toEqual({ work: 'running' });
    panel.left = null;
    rerender();
    expect(page.current.refusedOf?.(row)).toBeNull();
  });

  it('offers no other answer until the finished one was read back from its document', () => {
    for (const [phase, folder] of [['reading', 'working'], ['settled', 'free']] as const) {
      const { result: page, unmount } = answers(turnOf({ phase }));
      expect(page.current.folder).toBe(folder);
      unmount();
    }
  });
});

describe('a result the person leaves on the page', () => {
  /** The page with its answer's row open, and another beside it. */
  const page = (next: Partial<AnswerTurn> = {}) => {
    const turn = turnOf(next);
    panel.turns = new Map([[turn.key, turn]]);
    return renderHook(
      ({ selected }: { selected: ForYouQuestionRow }) => useAnswers({ rootPath: '/v', turns: panel.turns as Map<string, AnswerTurn>, selectedKey: questionKey(selected), open: vi.fn(), onGone: vi.fn(), onInHand: vi.fn() }),
      { initialProps: { selected: row }, wrapper: ({ children }) => <IntlProvider locale="en" messages={{}}>{children}</IntlProvider> },
    );
  };

  it('waits for them, whatever became of the answer and wherever they went', () => {
    for (const outcome of ['written', 'keptOpen', 'lost', 'partly', null] as const) {
      const { result, rerender, unmount } = page({ outcome });
      act(() => result.current.onOpenDocument({ ...row, asSent: row, left: true }));
      // Another row picked by hand is no "next item".
      rerender({ selected: other });
      unmount();
    }
    expect(panel.forget).not.toHaveBeenCalled();
  });

  it('goes with them once they moved on from it, unless they came back to it', () => {
    const { result, rerender, unmount } = page();
    act(() => result.current.onMoveOn(row));
    rerender({ selected: other });
    rerender({ selected: row });
    unmount();
    expect(panel.forget).not.toHaveBeenCalled();
    const again = page();
    act(() => again.result.current.onMoveOn(row));
    again.rerender({ selected: other });
    expect(panel.forget).not.toHaveBeenCalled();
    again.unmount();
    expect(panel.forget.mock.calls).toEqual([['q:Shared?']]);
  });

  it('stays when it came after they moved on, or its undo still runs', () => {
    for (const next of [{ phase: 'writing', endedAt: null, outcome: null }, { undo: 'running' }] as const) {
      const { result, rerender, unmount } = page(next);
      act(() => result.current.onMoveOn(row));
      rerender({ selected: other });
      unmount();
    }
    expect(panel.forget).not.toHaveBeenCalled();
  });
});

describe('Done on a result', () => {
  it('lets it go at once, and never one still running or being undone', () => {
    for (const [next, gone] of [[{}, true], [{ outcome: 'partly' }, true], [{ phase: 'writing', outcome: null }, false], [{ phase: 'reading', outcome: null }, false], [{ undo: 'running' }, false]] as const) {
      const { result, unmount } = answers(turnOf(next));
      act(() => result.current.onDone(row));
      expect(panel.forget.mock.calls).toEqual(gone ? [['q:Shared?']] : []);
      unmount();
      panel.forget.mockClear();
    }
  });
});

describe('the door to an answer\'s conversation', () => {
  const withRun = (next: Partial<AnswerTurn> = {}) => {
    workRuns.beginTurn({ folder: 'f', folderName: 'f', owner: 'dock', runtimeId: 'claude', agent: 'Claude Code', door: 'answer', request: '', startedAt: 1, stop: null });
    return answers(turnOf(next));
  };

  it('is shut while anything else works or waits here, and opens again after it', () => {
    const { result, rerender, open } = withRun();
    for (const folder of ['working', 'stopped']) {
      panel.folder = folder;
      rerender();
      expect(result.current.conversationDoorOf(row)).toBeNull();
    }
    panel.folder = 'free';
    rerender();
    act(() => result.current.conversationDoorOf(row)!());
    expect(panel.show).toHaveBeenCalledWith('q:Shared?');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens nothing for a press that comes after another turn began, before the page drew it', () => {
    const { result, open } = withRun();
    const door = result.current.conversationDoorOf(row)!;
    panel.folder = 'working';
    act(() => door());
    panel.folder = 'free';
    panel.turns = new Map([...panel.turns, ['r:Shared?', turnOf({ key: 'r:Shared?', slug: 'r', phase: 'connecting', outcome: null })]]);
    act(() => door());
    expect(panel.show).not.toHaveBeenCalled();
    expect(workRuns.read().turnDoor).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('stays open to the answer still being written, which is what works here', () => {
    panel.folder = 'working';
    const { result, open } = withRun({ phase: 'writing', endedAt: null, outcome: null });
    act(() => result.current.conversationDoorOf(row)!());
    expect(open).toHaveBeenCalledTimes(1);
  });
});
