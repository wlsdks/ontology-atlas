// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { chatWaits, usePublishChatWait, type ChatWait, type ChatWaitResponder, type PublishedChatWait } from './chat-waits';

const wait = (extra: Partial<Omit<ChatWait, 'since'>> = {}): Omit<ChatWait, 'since'> => ({
  agent: 'Claude Agent',
  folderName: 'launch',
  folderRoot: '/Users/me/launch',
  ask: { action: 'execute', target: 'pnpm test' },
  request: 'Fix the failing check',
  door: { to: '/$locale/unknowns/' },
  ...extra,
});

afterEach(() => chatWaits.reset());

describe('chatWaits.hold', () => {
  it('opens a request with what it asks, the request behind it and the screen that holds its card', () => {
    chatWaits.hold('s-1:7', wait(), 1_000);

    expect(chatWaits.read().get('s-1:7')).toEqual({ ...wait(), since: 1_000 });
  });

  it('tells no one when a render names the same request again, a freshly written door included', () => {
    chatWaits.hold('s-1:7', wait(), 1_000);
    let told = 0;
    const stop = chatWaits.subscribe(() => (told += 1));
    chatWaits.hold('s-1:7', wait({ door: { to: '/$locale/unknowns/' } }), 5_000);
    stop();

    expect(told).toBe(0);
    expect(chatWaits.read().get('s-1:7')?.since).toBe(1_000);
  });

  it('rewrites a changed door in place and keeps the age; another request starts its own', () => {
    chatWaits.hold('s-1:7', wait(), 1_000);
    chatWaits.hold('s-1:7', wait({ door: { to: '/$locale/library/' } }), 5_000);
    expect(chatWaits.read().get('s-1:7')).toMatchObject({ since: 1_000, door: { to: '/$locale/library/' } });

    chatWaits.close('s-1:7');
    chatWaits.hold('s-1:8', wait(), 6_000);
    expect([...chatWaits.read()]).toEqual([['s-1:8', { ...wait(), since: 6_000 }]]);
  });
});

describe('chatWaits.respond', () => {
  const published = (requestId: string, target = 'git push origin HEAD'): PublishedChatWait => ({
    key: 's-1:7',
    ...wait({ ask: { action: 'execute', target }, answer: { kind: 'command', command: target, cwd: null } }),
    request: requestId,
  });
  const publishing = (first: PublishedChatWait | null, responder?: ChatWaitResponder) =>
    renderHook(({ shown, answer }: { shown: PublishedChatWait | null; answer?: ChatWaitResponder }) => usePublishChatWait(shown, answer), {
      initialProps: { shown: first, answer: responder },
    });

  it('sends once per press: the press answers, and a second press finds it answered', () => {
    const responder = vi.fn<ChatWaitResponder>();
    publishing(published('r-1'), responder);

    expect(chatWaits.read().get('s-1:7')?.answer).toEqual({ kind: 'command', command: 'git push origin HEAD', cwd: null });
    expect(chatWaits.respond('s-1:7', 'reject_once')).toBe('sent');
    expect(chatWaits.respond('s-1:7', 'allow_once')).toBe('answeredThere');
    expect(responder.mock.calls).toEqual([['reject_once']]);
  });

  it('keeps the request and both answers when the send throws', () => {
    const responder = vi.fn<ChatWaitResponder>().mockImplementationOnce(() => {
      throw new Error('the conversation ended');
    });
    publishing(published('r-1'), responder);

    expect(chatWaits.respond('s-1:7', 'allow_once')).toBe('failed');
    expect(chatWaits.read().get('s-1:7')?.answer?.kind).toBe('command');
    expect(chatWaits.respond('s-1:7', 'allow_once')).toBe('sent');
    expect(responder).toHaveBeenCalledTimes(2);
  });

  it('answers nothing for a withdrawn request, and a request opened again under its key never reaches the old responder', () => {
    const old = vi.fn<ChatWaitResponder>();
    const hook = publishing(published('r-1'), old);
    hook.rerender({ shown: null, answer: old });

    expect(chatWaits.respond('s-1:7', 'allow_once')).toBe('answeredThere');

    const next = vi.fn<ChatWaitResponder>();
    hook.rerender({ shown: published('r-2', 'git push origin main'), answer: next });
    expect(chatWaits.respond('s-1:7', 'allow_once')).toBe('sent');
    expect(old).not.toHaveBeenCalled();
    expect(next.mock.calls).toEqual([['allow_once']]);
  });

  it('sends a request replaced in place under the same key only to its own responder', () => {
    const old = vi.fn<ChatWaitResponder>();
    const next = vi.fn<ChatWaitResponder>();
    const hook = publishing(published('r-1'), old);
    hook.rerender({ shown: published('r-2', 'git push origin main'), answer: next });

    expect(chatWaits.read().get('s-1:7')?.request).toBe('r-2');
    expect(chatWaits.respond('s-1:7', 'reject_once')).toBe('sent');
    expect(old).not.toHaveBeenCalled();
    expect(next.mock.calls).toEqual([['reject_once']]);
  });

  it('answers nothing for a request published without a responder', () => {
    publishing(published('r-1'));

    expect(chatWaits.respond('s-1:7', 'allow_once')).toBe('answeredThere');
  });

  it('never sends allow_always: the type refuses it, and so does the store', () => {
    const responder = vi.fn<ChatWaitResponder>();
    publishing(published('r-1'), responder);

    // @ts-expect-error Only allow_once and reject_once may be answered from another screen.
    expect(chatWaits.respond('s-1:7', 'allow_always')).toBe('failed');
    expect(responder).not.toHaveBeenCalled();
    expect(chatWaits.respond('s-1:7', 'allow_once')).toBe('sent');
  });
});
