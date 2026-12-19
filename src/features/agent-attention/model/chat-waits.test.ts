import { afterEach, describe, expect, it } from 'vitest';

import { chatWaits, type ChatWait } from './chat-waits';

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
