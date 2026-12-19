import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The conversation beside the map runs no tracked run, so its waits reach the attention watcher
 * only through the requests the panel publishes. A fake agent asks twice in one turn while the
 * window is in the background; the app's notification commands are recorded, not sent.
 */
const bridge = vi.hoisted(() => ({
  sent: [] as Array<Record<string, unknown>>,
  listener: null as ((line: string) => void) | null,
}));

vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  prepareAcpAdapter: async () => 'ready',
  startAcpSession: async () => 'acp-1-999',
  sendAcpLine: async (_id: string, line: string) => {
    bridge.sent.push(JSON.parse(line));
  },
  stopAcpSession: async () => {},
  acpPermissionVerdict: async () => 'ask',
  listenToAcpSession: async (_id: string, handlers: { onMessage?: (line: string) => void }) => {
    bridge.listener = handlers.onMessage ?? null;
    return () => {
      bridge.listener = null;
    };
  },
}));

vi.mock('use-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useFormatter: () => ({ dateTime: (value: Date) => value.toISOString() }),
}));

// The watcher reads the open folder's log and identity; this panel test opens no folder.
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/entities/vault-session')>(),
  useLocalVaultState: () => ({ agentActivityLog: { kind: 'absent' }, handle: null }),
  useVaultSessionIdentityScope: () => 'local:launch',
}));

const app = vi.hoisted(() => ({ notified: [] as Array<{ title: string; body: string }> }));
vi.mock('@/features/agent-attention/model/attention-bridge', () => ({
  attentionBridgeAvailable: () => true,
  windowFocused: async () => false,
  readAttentionReadiness: async () => ({ platform: 'macos', notifications: 'available' }),
  sendNotification: async (title: string, body: string) => {
    app.notified.push({ title, body });
    return true;
  },
  requestWindowAttention: async () => true,
}));

import { AgentAttentionWatcher } from '@/features/agent-attention';
import { workRuns } from '@/features/work-run';
import { AcpChatPanel } from './AcpChatPanel';

function emit(payload: unknown) {
  act(() => bridge.listener?.(JSON.stringify(payload)));
}

function replyTo(method: string, result: unknown) {
  const call = [...bridge.sent].reverse().find((message) => message.method === method);
  emit({ jsonrpc: '2.0', id: call?.id, result });
}

const ask = (id: number) => ({
  jsonrpc: '2.0', id, method: 'session/request_permission',
  params: {
    sessionId: 's-1',
    options: [{ kind: 'reject_once', name: 'Deny', optionId: 'reject' }, { kind: 'allow_once', name: 'Allow', optionId: 'allow' }],
    toolCall: { toolCallId: `edit-${id}`, title: 'Edit', kind: 'edit', rawInput: { file_path: '/Users/probe/launch/wiki/a.md' } },
  },
});

async function bootPanel() {
  render(
    <>
      <AgentAttentionWatcher runs={workRuns} />
      <AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot="/Users/probe/launch" mcpServers={[{ name: 'atlas-vault' }]} />
    </>,
  );
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(true));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/new')).toBe(true));
  replyTo('session/new', { sessionId: 's-1' });
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Tidy the wiki.' } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(true));
}

beforeEach(() => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  bridge.sent = [];
  bridge.listener = null;
  app.notified = [];
  workRuns.reset();
});

describe('a wait in the conversation beside the map', () => {
  it('tells the person once per request, naming only the agent and the folder', async () => {
    await bootPanel();
    emit(ask(901));
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    await waitFor(() => expect(app.notified).toHaveLength(1));
    expect(app.notified[0]).toEqual({
      title: 'waiting.title:{"agent":"Claude Agent"}',
      body: 'waiting.body:{"folder":"launch"}',
    });

    fireEvent.click(screen.getByTestId('acp-permission-reject'));
    await waitFor(() => expect(bridge.sent.find((message) => message.id === 901)).toBeDefined());
    await waitFor(() => expect(screen.queryByTestId('acp-permission-card')).toBeNull());
    expect(app.notified).toHaveLength(1);

    emit(ask(902));
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    await waitFor(() => expect(app.notified).toHaveLength(2));
  });
});
