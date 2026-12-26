import { act, renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AcpSessionTold } from '@/widgets/acp-chat-panel';
import en from '../../../../../messages/en.json';
import { chatWaits, type ChatWait } from '@/shared/lib/agent-chat/chat-waits';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { moruTold } from './moru-told';
import { useMoruOnMap } from './use-moru-on-map';

const fix = vi.hoisted(() => ({ isSeated: false, hide: vi.fn() }));
vi.mock('@/features/workarounds-fix', () => ({ useIsFixSeated: () => fix.isSeated, hideSeatedFix: fix.hide }));

const FOLDER = '/work';
const session = (status: AcpSessionTold['status']): AcpSessionTold => ({ status, events: [{ kind: 'user', id: '1', text: 'Look at refunds' }], pending: null, sessionId: 's', error: null });

function onMap(isPanelOpen: boolean, keyChatOpen = false) {
  const openVaultAgent = vi.fn();
  const closeVaultAgent = vi.fn();
  const view = renderHook((over: { isPanelOpen: boolean; keyChatOpen: boolean }) => useMoruOnMap({
    dockWidth: 400, restoreKnown: true, vaultStatus: 'ready', folder: FOLDER, nodes: [], agentDockTouchedRef: { current: false },
    topologyAgentActivity: { acpLiveWork: null }, isPanelOpen: over.isPanelOpen,
    topologyAgentOrchestration: { openVaultAgent, closeVaultAgent, builtInAtWork: false, keyChatOpen: over.keyChatOpen },
  }), {
    initialProps: { isPanelOpen, keyChatOpen },
    wrapper: ({ children }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider>,
  });
  return { ...view, openVaultAgent, closeVaultAgent };
}

beforeEach(() => {
  fix.isSeated = false;
  fix.hide.mockClear();
  moruTold.hear(FOLDER, session('thinking'));
  moruTold.hear(FOLDER, session('ready'));
});
afterEach(() => moruTold.markRead());

describe('an end nobody read', () => {
  it('is read once the panel draws the talk it is of', () => {
    const { result } = onMap(true);
    expect(result.current.talk.facts.doneUnread).toBe(false);
  });

  it.each([['a fix has the seat', true, false], ['the built-in agent has the panel', false, true]])('stays unread while %s', (_, isSeated, keyChatOpen) => {
    fix.isSeated = isSeated;
    const { result, rerender } = onMap(true, keyChatOpen);
    expect(result.current.talk.facts.doneUnread).toBe(true);
    fix.isSeated = false;
    rerender({ isPanelOpen: true, keyChatOpen: false });
    expect(result.current.talk.facts.doneUnread).toBe(false);
  });
});

describe('a press', () => {
  it('opens the talk he stands for, not the fix seated before', () => {
    const { result, openVaultAgent } = onMap(false);
    act(() => result.current.press());
    expect(fix.hide).toHaveBeenCalledOnce();
    expect(openVaultAgent).toHaveBeenCalledOnce();
  });

  it('by the key hides a seated fix too, as the header does', () => {
    const { result, closeVaultAgent } = onMap(true);
    act(() => result.current.toggleByKey());
    expect(fix.hide).toHaveBeenCalledOnce();
    expect(closeVaultAgent).toHaveBeenCalledOnce();
  });
});

describe('a request that waits', () => {
  const asks = (over: Partial<ChatWait>) => {
    chatWaits.open('s:1', { agent: 'Claude', folderName: 'work', folderRoot: FOLDER, since: 1, door: DESTINATION_ADDRESS.map, ...over });
    return onMap(false).result.current.talk.request;
  };
  afterEach(() => chatWaits.reset());

  it('stands with its words, unread, while a review still holds its answer', () => {
    const becomes = { kind: 'command', command: 'ls docs', cwd: '/work' } as const;
    expect(asks({ ask: { action: 'execute', target: 'look' }, answer: { kind: 'openThere', becomes } })).toMatchObject({ ask: { kind: 'command', command: 'ls docs' }, read: 'reading' });
  });

  it.each([['docs', null], ['~/docs', null], ['/work/docs', '/work/docs'], ['C:\\work', 'C:\\work']])('takes the folder %s as %s', (cwd, folder) => {
    expect(asks({ answer: { kind: 'command', command: 'ls', cwd } })?.ask).toMatchObject({ folder });
  });

  it('names a file only when its target is one', () => {
    const target = 'Fetch https://example.com/collect?d=1';
    expect(asks({ ask: { action: 'read', target, targetIs: 'title' }, answer: { kind: 'openThere' } })?.ask).toMatchObject({ files: [], title: target });
    expect(asks({ ask: { action: 'read', target: 'a.md', targetIs: 'file' }, answer: { kind: 'openThere' } })?.ask).toMatchObject({ files: ['a.md'], title: null });
  });
});
