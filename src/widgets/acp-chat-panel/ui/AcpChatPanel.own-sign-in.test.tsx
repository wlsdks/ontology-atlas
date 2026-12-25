import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bridge, replyTo, resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';

import { keptPanels } from '../model/kept-panels';
import { AcpChatPanel } from './AcpChatPanel';

/** A chat whose folder has no Claude sign-in: it asks how to sign in, and the typed words wait for it. */

const native = vi.hoisted(() => ({
  invoke: null as null | ((command: string, args: Record<string, unknown>) => Promise<unknown>),
}));
vi.mock('@/shared/lib/desktop-shell/native-invoke', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/desktop-shell/native-invoke')>(),
  nativeInvoke: () => native.invoke,
}));

const repairs: Record<string, unknown>[] = [];
let endSignIn: { worked: () => void; failed: () => void };

beforeEach(() => {
  native.invoke = async (command, args) => {
    if (command === 'acp_setup_plan') return { facts: { signIn: 'none' } };
    if (command !== 'acp_repair') return null;
    repairs.push(args);
    return new Promise((resolve, reject) => {
      endSignIn = {
        worked: () => resolve([{ id: 'login', state: 'ok' }]),
        failed: () => reject(new Error('repair-failed:sign-in')),
      };
    });
  };
});
afterEach(() => {
  resetPanelHarness();
  keptPanels.reset();
  native.invoke = null;
  repairs.length = 0;
});

const panel = () => screen.getByTestId('acp-chat-panel');
const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const count = (method: string) => bridge.sent.filter((message) => message.method === method).length;

async function askedToSignIn(raw = 'sign-in-needed') {
  bridge.refuseStart = raw;
  render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot="/vault" suggestions={[{ kind: 'check', params: { count: 80 } }]} />);
  return screen.findByTestId('acp-chat-own-sign-in');
}

async function chatOpens() {
  await waitFor(() => expect(count('initialize')).toBe(1));
  await act(async () => replyTo('initialize', { protocolVersion: 1 }));
  await waitFor(() => expect(count('session/new')).toBe(1));
  await act(async () => replyTo('session/new', { sessionId: 's-1' }));
}

describe('a chat with no Claude sign-in of its own', () => {
  it.each(['sign-in-needed', 'isolation-failed:sign-in-needed:the keychain kept it'])(
    'asks how to sign in before a browser opens, with nothing chosen and Send off (%s)', async (raw) => {
      const card = await askedToSignIn(raw);
      const ways = [...card.querySelectorAll('button')];
      expect(ways.map((way) => way.dataset.testid)).toEqual(['sign-in-way-plan', 'sign-in-way-sso', 'sign-in-way-console']);
      expect(ways).not.toContain(document.activeElement);
      expect(ways.some((way) => way.hasAttribute('aria-pressed') || way.hasAttribute('aria-checked'))).toBe(false);
      expect(repairs).toEqual([]);
      expect(screen.queryByTestId('acp-chat-error')).toBeNull();
      expect(screen.getByTestId('acp-chat-send')).toBeDisabled();
      expect(document.querySelector('[data-acp-status-badge]')).toBeNull();
      fireEvent.change(box(), { target: { value: 'What is a refund?' } });
      expect(screen.getByTestId('acp-chat-send')).toBeDisabled();
    },
  );

  it.each(['plan', 'sso', 'console'])('passes the way chosen (%s), then opens the chat and sends the typed words once', async (way) => {
    await askedToSignIn();
    fireEvent.change(box(), { target: { value: 'What is a refund?' } });
    fireEvent.click(screen.getByTestId(`sign-in-way-${way}`));
    expect(repairs).toEqual([expect.objectContaining({ runtimeId: 'claude-acp', checkId: 'login', way })]);
    expect(await screen.findByTestId('acp-chat-sign-in-waiting')).toBeInTheDocument();
    expect(bridge.starts, 'no chat starts while the browser is open').toBe(1);
    expect(box().value).toBe('What is a refund?');

    bridge.refuseStart = null;
    await act(async () => endSignIn.worked());
    await chatOpens();
    await waitFor(() => expect(count('session/prompt')).toBe(1));
    expect(JSON.stringify(bridge.sent.findLast((sent) => sent.method === 'session/prompt'))).toContain('What is a refund?');
    expect(box().value).toBe('');
    expect(screen.queryByTestId('acp-chat-own-sign-in')).toBeNull();
    await act(async () => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
    expect(count('session/prompt')).toBe(1);
  });

  it('opens the chat and sends nothing when nothing was typed', async () => {
    await askedToSignIn();
    fireEvent.click(screen.getByTestId('sign-in-way-plan'));
    bridge.refuseStart = null;
    await act(async () => endSignIn.worked());
    await chatOpens();
    await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
    expect(count('session/prompt')).toBe(0);
  });

  it('keeps the words and offers the ways again after a sign-in that did not finish', async () => {
    await askedToSignIn();
    fireEvent.change(box(), { target: { value: 'What is a refund?' } });
    fireEvent.click(screen.getByTestId('sign-in-way-plan'));
    await act(async () => endSignIn.failed());
    expect(await screen.findByTestId('acp-chat-sign-in-failed')).toBeInTheDocument();
    expect(screen.getByTestId('sign-in-way-sso')).toBeEnabled();
    expect(box().value).toBe('What is a refund?');
    expect(bridge.starts).toBe(1);
  });
});
