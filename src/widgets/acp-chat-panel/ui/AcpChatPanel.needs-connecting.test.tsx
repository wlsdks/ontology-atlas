import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bridge, replyTo, resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

import { keptPanels } from '../model/kept-panels';
import { AcpChatPanel } from './AcpChatPanel';

/** A chat whose folder has no Claude sign-in: it leads to Agents, and the typed words wait for the person. */

vi.mock('@/shared/lib/desktop-shell/native-invoke', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/desktop-shell/native-invoke')>(),
  nativeInvoke: () => async () => null,
}));

afterEach(() => {
  resetPanelHarness();
  keptPanels.reset();
});

const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const count = (method: string) => bridge.sent.filter((message) => message.method === method).length;

async function refused(raw = 'sign-in-needed') {
  bridge.refuseStart = raw;
  render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot="/vault" suggestions={[{ kind: 'check', params: { count: 80 } }]} />);
  return screen.findByTestId('acp-chat-needs-connecting');
}

describe('a chat with no Claude sign-in of its own', () => {
  it.each(['sign-in-needed', 'isolation-failed:sign-in-needed:the keychain kept it'])(
    'leads to Agents, offers no sign-in and keeps Send off (%s)', async (raw) => {
      const notice = await refused(raw);
      expect(notice.querySelectorAll('a, button')).toHaveLength(1);
      expect(screen.getByTestId('connect-in-agents')).toHaveAttribute('href', '/agents/?tab=agents');
      expect(screen.queryByTestId('acp-chat-error')).toBeNull();
      expect(document.querySelector('[data-acp-status-badge]')).toBeNull();
      fireEvent.change(box(), { target: { value: 'What is a refund?' } });
      expect(screen.getByTestId('acp-chat-send')).toBeDisabled();
    },
  );

  it('opens once signed in on Agents with the words still there, and sends them only when Send is pressed', async () => {
    await refused();
    fireEvent.change(box(), { target: { value: 'What is a refund?' } });
    bridge.refuseStart = null;
    act(() => announceAcpRuntimesChanged('claude-acp'));
    await waitFor(() => expect(count('initialize')).toBe(1));
    await act(async () => replyTo('initialize', { protocolVersion: 1 }));
    await waitFor(() => expect(count('session/new')).toBe(1));
    await act(async () => replyTo('session/new', { sessionId: 's-1' }));
    await waitFor(() => expect(screen.getByTestId('acp-chat-send')).toBeEnabled());
    expect(screen.queryByTestId('acp-chat-needs-connecting')).toBeNull();
    expect(box().value).toBe('What is a refund?');
    expect(count('session/prompt')).toBe(0);
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(count('session/prompt')).toBe(1));
  });
});
