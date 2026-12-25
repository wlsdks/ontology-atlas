/**
 * The chat panel's fake agent and boot helpers, shared by its `AcpChatPanel.*.test.tsx` files.
 * Imported before the panel, so the mocks are registered before the panel and its dependencies load.
 *
 * A fake bridge imitates the protocol round trip with no real process. `emit` is a line the agent
 * sent and `bridge.sent` holds the lines we sent, so a check measures what the screen draws and what
 * we answer the agent together: the permission card is a checkpoint only when those two interlock.
 */
import { cleanup, fireEvent, render, screen, waitFor as domWaitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { expect, vi } from 'vitest';

import { AcpChatPanel } from '@/widgets/acp-chat-panel/ui/AcpChatPanel';

import { agentsEnded } from './agents-ended';

const bridge = vi.hoisted(() => ({
  sent: [] as Array<Record<string, unknown>>,
  listener: null as ((line: string) => void) | null,
  verdict: 'ask' as 'ask' | 'allow-inside-vault',
  verdictCalls: [] as Array<{ sessionId: string; filePath: string | null }>,
  stopped: [] as string[],
  /** Whether a command the agent started still runs; null where the app cannot tell. */
  leftRunning: false as boolean | null,
  /** Holds the end of an agent process; null ends it at once. */
  stopping: null as Promise<void> | null,
  /** So a test can make the adapter process die. */
  exit: null as ((code: number | null) => void) | null,
  /** Notices from the Rust side — the first-download indicator arrives this way. */
  notice: null as ((message: string) => void) | null,
  /** stderr diagnostics — the clues to a corrupt npx cache arrive this way (measured). */
  stderr: null as ((line: string) => void) | null,
  activeSessionId: null as string | null,
  /** How many times the panel asked for an agent process (`acp_start`). */
  starts: 0,
  /** `acp_start` never settles — an agent launch that hangs. */
  hangStart: false,
  /** What `acp_start` refuses the next starts with, as Rust sends it. */
  refuseStart: null as string | null,
}));

/** Not ready, as the stub ships: every case that expects a card keeps it unless it says otherwise. */
const undo = vi.hoisted(() => ({
  ready: false,
  tracked: true,
  /** The snapshot a turn waits for before its prompt goes out; none is taken while null. */
  snapshot: null as Promise<{ ready: false; reason: 'store-unavailable' }> | null,
}));

vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  prepareAcpAdapter: async () => 'ready',
  startAcpSession: () => {
    bridge.starts += 1;
    if (bridge.refuseStart) return Promise.reject(bridge.refuseStart);
    return bridge.hangStart ? new Promise<string>(() => {}) : Promise.resolve('acp-1-999');
  },
  sendAcpLine: async (_id: string, line: string) => {
    bridge.sent.push(JSON.parse(line));
  },
  stopAcpSession: async (id: string) => {
    bridge.stopped.push(id);
    await bridge.stopping;
  },
  /** A fix's agent starts in a mode of its own; none here. */
  acpFixAgentStart: async () => null,
  acpPermissionVerdict: async (sessionId: string, filePath: string | null) => {
    bridge.verdictCalls.push({ sessionId, filePath });
    return bridge.verdict;
  },
  listenToAcpSession: async (
    _id: string,
    handlers: {
      onMessage?: (line: string) => void;
      onExit?: (code: number | null) => void;
      onNotice?: (message: string) => void;
      onStderr?: (line: string) => void;
    },
  ) => {
    bridge.listener = handlers.onMessage ?? null;
    bridge.exit = handlers.onExit ?? null;
    bridge.notice = handlers.onNotice ?? null;
    bridge.stderr = handlers.onStderr ?? null;
    return () => {
      // The next panel may listen already.
      if (bridge.listener !== (handlers.onMessage ?? null)) return;
      bridge.listener = null;
      bridge.exit = null;
      bridge.notice = null;
      bridge.stderr = null;
    };
  },
}));

vi.mock('@/shared/lib/work-status/agent-left-running', () => ({
  agentLeftRunning: async () => bridge.leftRunning,
}));

vi.mock('use-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => Object.assign(
    (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key),
    { has: () => false },
  ),
  // The permission card reads a write guard's epoch through the locale's own date format. A mock
  // missing this throws inside the card, so every case that renders one fails on a blank body
  // rather than on what it was asserting.
  useFormatter: () => ({
    dateTime: (value: Date) => value.toISOString(),
    number: (value: number) => String(value),
  }),
}));

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

// The real turn hooks, with readiness set by each case and no app runtime to snapshot in.
vi.mock('@/shared/lib/agent-undo', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/agent-undo')>(), isAgentUndoAvailable: () => undo.snapshot !== null,
  beginUndoTurn: () => undo.snapshot,
  isUndoReady: () => undo.ready,
  isTrackedByUndo: async () => undo.tracked,
}));

export { bridge, undo };

/*
 * A frame is the next task rather than jsdom's 16 ms tick. The answer's typewriter reveal still runs
 * frame by frame under normal motion, as these checks expect, but a streamed line no longer costs a
 * real second of frames before its text can be read.
 */
window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 0);
window.cancelAnimationFrame = (id) => window.clearTimeout(id);

/**
 * Testing Library's condition wait, polling every millisecond. Most of what these files wait for is
 * a line the panel sends the fake agent, which changes no DOM, so the default 50 ms poll was the
 * whole wait: about a third of a boot sat idle between polls.
 */
export const waitFor: typeof domWaitFor = (callback, options) =>
  domWaitFor(callback, { interval: 1, ...options });

/** The agent sends one line. */
export function emit(payload: unknown) {
  const message = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown> : null;
  const params = message?.params && typeof message.params === 'object' && !Array.isArray(message.params)
    ? message.params as Record<string, unknown> : null;
  if (message?.method === 'session/update' && params
    && !Object.prototype.hasOwnProperty.call(params, 'sessionId') && bridge.activeSessionId) {
    bridge.listener?.(JSON.stringify({ ...message, params: { ...params, sessionId: bridge.activeSessionId } }));
    return;
  }
  bridge.listener?.(JSON.stringify(payload));
}

/** Answer the last request we sent with that method. */
export function replyTo(method: string, result: unknown) {
  const call = [...bridge.sent].reverse().find((m) => m.method === method);
  if ((method === 'session/new' || method === 'session/load') && result && typeof result === 'object'
    && !Array.isArray(result) && typeof (result as Record<string, unknown>).sessionId === 'string') {
    bridge.activeSessionId = (result as Record<string, unknown>).sessionId as string;
  }
  emit({ jsonrpc: '2.0', id: call?.id, result });
}

/** A request is answered by the screen only inside a turn the person sent. */
export async function sendTurn(text = 'Write the wiki pages.') {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
}

/** `mcpServers` must be passed: vault tool auto-allow switches on only when it is wired in. */
export async function bootSession(
  props: Partial<ComponentProps<typeof AcpChatPanel>> = {},
  modes?: Record<string, unknown>,
) {
  const baseProps = {
    runtimeId: 'claude-acp',
    runtimeLabel: 'Claude Code',
    vaultRoot: '/vault',
    mcpServers: [{ name: 'atlas-vault' }],
    resumeLatest: false,
  } satisfies ComponentProps<typeof AcpChatPanel>;
  const view = render(
    <AcpChatPanel
      {...baseProps}
      {...props}
    />,
  );
  await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
  replyTo('session/new', { sessionId: 's-1', ...(modes ? {modes} : {}) });
  await waitFor(() =>
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
  );
  return {
    rerenderPanel(nextProps: Partial<ComponentProps<typeof AcpChatPanel>>) {
      view.rerender(<AcpChatPanel {...baseProps} {...nextProps} />);
    },
  };
}

export function permissionRequest(filePath: string, id = 77, kind = 'edit') {
  return {
    jsonrpc: '2.0',
    id,
    method: 'session/request_permission',
    params: {
      sessionId: 's-1',
      options: [
        { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
        { kind: 'allow_once', name: 'Allow Once', optionId: 'allow' },
        { kind: 'allow_always', name: 'Always', optionId: 'allow_always' },
      ],
      toolCall: { toolCallId: 'tc1', title: `Write ${filePath}`, kind, rawInput: { file_path: filePath } },
    },
  };
}

/** An MCP tool call has no `file_path`; the absent-input case needs its own test. */
export function mcpPermissionRequest(
  toolName: string,
  id = 78,
  rawInput: Record<string, unknown> = { summary: true },
) {
  return {
    jsonrpc: '2.0',
    id,
    method: 'session/request_permission',
    params: {
      sessionId: 's-1',
      options: [
        { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
        { kind: 'allow_once', name: 'Allow Once', optionId: 'allow' },
      ],
      // Exactly as measured: `rawInput` has no path and the name arrives in `title`.
      toolCall: { toolCallId: 'tc9', title: toolName, kind: 'other', rawInput },
    },
  };
}

export function answerFor(id: number) {
  const answer = bridge.sent.find((m) => m.id === id && 'result' in m);
  return (answer?.result as { outcome?: { outcome?: string; optionId?: string } })?.outcome;
}

export async function startUserTurn(text: string) {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await waitFor(() =>
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'thinking'),
  );
}

/** Each file's `afterEach`: unmount, forget stored preferences and reset the fake agent. */
export async function resetPanelHarness() {
  cleanup();
  await agentsEnded();
  window.localStorage.clear();
  bridge.sent = [];
  bridge.listener = null;
  bridge.verdictCalls = [];
  bridge.exit = null;
  bridge.notice = null;
  bridge.stderr = null;
  bridge.verdict = 'ask';
  bridge.stopped = [];
  bridge.stopping = null;
  bridge.leftRunning = false;
  bridge.activeSessionId = null;
  bridge.starts = 0;
  bridge.hangStart = false;
  bridge.refuseStart = null;
  undo.snapshot = null;
}
