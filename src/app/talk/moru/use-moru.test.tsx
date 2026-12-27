import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTalkScreens, type TalkSessionTold, type TalkView } from '@/widgets/agent-talk-panel';
import { talkOffer } from '@/tests/helpers/talk-offer';
import en from '../../../../messages/en.json';
import { chatWaits, type ChatWait } from '@/shared/lib/agent-chat/chat-waits';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { requestIdOf, seenRequest } from '@/features/moru';
import { moruTold } from './moru-told';
import { useMoru } from './use-moru';

const FOLDER = '/work';
const session = (status: TalkSessionTold['status']): TalkSessionTold => ({ status, events: [{ kind: 'user', id: '1', text: 'Look at refunds' }], pending: null, sessionId: 's', error: null });

const viewOf = (over: Partial<TalkView['offer']>, isBuiltInOpen = false): TalkView => ({
  offer: talkOffer(FOLDER, { nodes: [], usesRuntime: !isBuiltInOpen, ...over }),
  doors: { talkPanelOpen: false, vaultAgentOpen: isBuiltInOpen, talkDockFrameOpen: false } as TalkView['doors'],
  runtimes: { chatWidth: { width: 400 } } as TalkView['runtimes'],
});
function onScreen(view: TalkView, isOnShow = true) {
  const screens = createTalkScreens();
  return { screens, ...renderHook((props: { view: TalkView; isOnShow: boolean }) => useMoru({ ...props, screens }), {
    initialProps: { view, isOnShow },
    wrapper: ({ children }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider>,
  }) };
}
const FIX = { key: 'fix', label: '', hide: () => {}, panel: null };

beforeEach(() => {
  moruTold.hear(FOLDER, session('thinking'));
  moruTold.hear(FOLDER, session('ready'));
});
afterEach(() => moruTold.markRead());

describe('an end nobody read', () => {
  it('is read once the panel draws the talk it is of', () => {
    const { result, screens } = onScreen(viewOf({ isPanelOpen: true }));
    expect(result.current.talk.facts.doneUnread).toBe(false);
    expect(screens.told()).toMatchObject({ facts: { doneUnread: false }, own: { isAtWork: false, lastEndMs: expect.any(Number) } });
  });

  it.each([
    ['a fix has the seat', viewOf({ isPanelOpen: true, own: FIX }), true],
    ['the built-in agent has the panel', viewOf({ isPanelOpen: true }, true), true],
    ['the panel is open behind another screen', viewOf({ isPanelOpen: true }), false],
  ])('stays unread while %s', (_, view, isOnShow) => {
    const { result, rerender } = onScreen(view, isOnShow);
    expect(result.current.talk.facts.doneUnread).toBe(true);
    rerender({ view: viewOf({ isPanelOpen: true }), isOnShow: true });
    expect(result.current.talk.facts.doneUnread).toBe(false);
  });
});

describe('a request that waits', () => {
  const asks = (over: Partial<ChatWait>) => {
    chatWaits.open('s:1', { agent: 'Claude', folderName: 'work', folderRoot: FOLDER, since: 1, door: DESTINATION_ADDRESS.map, ...over });
    return onScreen(viewOf({})).result.current.talk.request;
  };
  afterEach(() => chatWaits.reset());

  it('stands with its words, unread, while a review still holds its answer', () => {
    const becomes = { kind: 'command', command: 'ls docs', cwd: '/work' } as const;
    expect(asks({ ask: { action: 'execute', target: 'look' }, answer: { kind: 'openThere', becomes } })).toMatchObject({ ask: { kind: 'command', command: 'ls docs' }, read: 'reading' });
  });

  it.each([['docs', null], ['~/docs', null], ['/work/docs', '/work/docs'], ['C:\\work', 'C:\\work']])('takes the folder %s as %s', (cwd, folder) => {
    expect(asks({ answer: { kind: 'command', command: 'ls', cwd } })?.ask).toMatchObject({ folder });
  });

  it('is seen only where the panel draws the talk it is of', () => {
    asks({});
    const id = requestIdOf({ key: 's:1', openedAt: 1 });
    onScreen(viewOf({ isPanelOpen: true, own: FIX }));
    onScreen(viewOf({ isPanelOpen: true }, true));
    onScreen(viewOf({ isPanelOpen: true }), false);
    expect(seenRequest.is(id)).toBe(false);
    onScreen(viewOf({ isPanelOpen: true }));
    expect(seenRequest.is(id)).toBe(true);
  });

  it('names a file only when its target is one', () => {
    const target = 'Fetch https://example.com/collect?d=1';
    expect(asks({ ask: { action: 'read', target, targetIs: 'title' }, answer: { kind: 'openThere' } })?.ask).toMatchObject({ files: [], title: target });
    expect(asks({ ask: { action: 'read', target: 'a.md', targetIs: 'file' }, answer: { kind: 'openThere' } })?.ask).toMatchObject({ files: ['a.md'], title: null });
  });
});
