import { act, renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AnswerTurn } from '@/widgets/acp-chat-panel';

import type { ForYouQuestionRow } from './for-you-row';
import { questionKey } from './for-you-row';
import { useAnswers } from './use-answers';

const panel = vi.hoisted(() => ({ send: vi.fn(), forget: vi.fn(), folder: 'free', turns: new Map<string, unknown>() }));
vi.mock('@/widgets/acp-chat-panel', () => ({
  answerTurnKey: (_root: string, slug: string, statement: string) => `${slug}:${statement}`,
  answerTurns: { read: () => panel.turns, subscribe: () => () => undefined, send: panel.send, forget: panel.forget, cancel: vi.fn(), stop: vi.fn(), undo: vi.fn() },
  useFolderAgents: () => panel.folder,
  useUnverifiedConversation: () => ({ route: 'agent', runtime: { label: 'Claude Code' } }),
}));

afterEach(() => {
  panel.folder = 'free';
  panel.turns = new Map();
  vi.clearAllMocks();
});

const row: ForYouQuestionRow = { kind: 'question', slug: 'q', line: 4, statement: 'Shared?', name: null, domain: null, document: null };
const other: ForYouQuestionRow = { ...row, slug: 'r' };
const turnOf = (next: Partial<AnswerTurn>): AnswerTurn => ({
  key: 'q:Shared?', rootPath: '/v', slug: 'q', statement: 'Shared?', typed: 'Yes.', agent: 'Claude Code', from: 'forYou', phase: 'settled', startedAt: 10, endedAt: 20,
  waitKey: null, undoable: true, steps: [], outcome: 'written', passage: null, said: null, undo: 'ready', undoFiles: [], ...next,
});

function answers(turn?: AnswerTurn) {
  const turns = new Map(turn ? [[turn.key, turn]] : []);
  panel.turns = turns;
  const onGone = vi.fn();
  const open = vi.fn();
  const hook = renderHook(() => useAnswers({ rootPath: '/v', turns, selectedKey: questionKey(row), open, onGone }), {
    wrapper: ({ children }) => <IntlProvider locale="en" messages={{}}>{children}</IntlProvider>,
  });
  return { ...hook, onGone, open };
}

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

  it('offers no other answer until the finished one was read back from its document', () => {
    for (const [phase, folder] of [['reading', 'working'], ['settled', 'free']] as const) {
      const { result: page, unmount } = answers(turnOf({ phase }));
      expect(page.current.folder).toBe(folder);
      unmount();
    }
  });
});

describe('a result the person has seen', () => {
  const seen = (outcome: AnswerTurn['outcome'], left: boolean) => {
    const page = answers(turnOf({ outcome }));
    return { ...page, asked: { ...row, asSent: row, left } };
  };

  it('is let go when they leave the page', () => {
    seen('lost', true).unmount();
    expect(panel.forget).toHaveBeenCalledWith('q:Shared?');
  });

  it('waits, their words beside it, when they leave to check the document it sends them to', () => {
    for (const outcome of ['lost', 'partly', null] as const) {
      const { result: page, unmount, asked, open } = seen(outcome, true);
      act(() => page.current.onOpenDocument(asked));
      expect(open).toHaveBeenCalledTimes(1);
      unmount();
      expect(panel.forget, String(outcome)).not.toHaveBeenCalled();
    }
    const { result: page, unmount, asked } = seen('written', true);
    act(() => page.current.onOpenDocument(asked));
    unmount();
    expect(panel.forget).toHaveBeenCalledTimes(1);
  });
});
