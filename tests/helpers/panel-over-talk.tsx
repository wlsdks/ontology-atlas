/**
 * The chat panel over the stand-in talk, for its `AcpChatPanel.*.test.tsx` files. Imported before the
 * panel, so the mocks are registered before the panel and what it needs load.
 */
import { act, cleanup, fireEvent, render, screen, waitFor as domWaitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { expect, vi } from 'vitest';

import { AcpChatPanel } from '@/widgets/acp-chat-panel/ui/AcpChatPanel';
import { keptPanels } from '@/widgets/acp-chat-panel/model/kept-panels';
import { loadPanelBody } from '@/widgets/acp-chat-panel/ui/panel-body';

import { agentsEnded } from './agents-ended';
import { claudeInTalk, type ClaudeInTalk } from './claude-in-talk';

const now = vi.hoisted(() => ({
  claude: null as ClaudeInTalk | null,
  /** The snapshot a message waits for before it goes out; none is taken while null. */
  snapshot: null as Promise<{ ready: false; reason: 'store-unavailable' }> | null,
}));

vi.mock('@/widgets/acp-chat-panel/model/panel-engine', async (original) => {
  const { panelNameOf } = await original<typeof import('@/widgets/acp-chat-panel/model/panel-engine')>();
  return { panelEngineOf: () => 'talk', panelNameOf: (runtimeId: string, label: string) => panelNameOf(runtimeId, label, 'talk') };
});
vi.mock('@/features/acp-session/model/talk/page-talk-wire', async () => {
  const { wireTo } = await import('@/tests/helpers/talk-through-standin');
  return { pageTalkWire: wireTo(() => now.claude!.wire) };
});
vi.mock('@tauri-apps/api/core', async (original) => {
  const core = await original<typeof import('@tauri-apps/api/core')>();
  const { talkActs } = await import('@/tests/helpers/talk-through-standin');
  const { invokeOf } = await import('@/tests/helpers/fake-operations');
  const acts = talkActs(() => now.claude!.wire);
  class Channel {
    onmessage: unknown;
    constructor(onmessage: unknown) {
      this.onmessage = onmessage;
    }
  }
  return { ...core, Channel, invoke: (name: string, input?: unknown) => invokeOf(acts, (other, given) => core.invoke(other, given as never))(name, input) };
});
vi.mock('@/features/terminal', () => ({
  openTerminal: () => ({ focus: () => {}, close: () => {} }),
  TerminalPane: ({ name }: { name: string }) => <div data-testid="standin-terminal">{name}</div>,
}));
vi.mock('use-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => {
    const t = (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key);
    return Object.assign(t, { has: () => false, rich: t });
  },
  useFormatter: () => ({ dateTime: (value: Date) => value.toISOString(), number: (value: number) => String(value) }),
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@/shared/lib/agent-undo', async (original) => ({
  ...await original<typeof import('@/shared/lib/agent-undo')>(), isAgentUndoAvailable: () => now.snapshot !== null, beginUndoTurn: () => now.snapshot,
}));

// A frame is the next task, not jsdom's 16 ms tick, so an answer is drawn whole at once.
window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 0);
window.cancelAnimationFrame = (id) => window.clearTimeout(id);

// Fetched by the first panel otherwise, so a file's first case alone would draw no box at once.
await loadPanelBody();

export { now as talkNow };

/** Polls every millisecond: most of what is waited for changes nothing on the page. */
export const waitFor: typeof domWaitFor = (callback, options) => domWaitFor(callback, { interval: 1, ...options });

/** Claude Code of this test, which a panel drawn from now on talks to. */
export function newClaude(does: Parameters<typeof claudeInTalk>[0] = {}): ClaudeInTalk {
  return (now.claude = claudeInTalk(does));
}

export type PanelProps = ComponentProps<typeof AcpChatPanel>;
export const PANEL = { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }], resumeLatest: false } satisfies PanelProps;

export const panel = () => screen.getByTestId('acp-chat-panel');
export const box = () => screen.getByRole('textbox', { name: 'composerLabel' }) as HTMLTextAreaElement;
export const stands = (status: string) => waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', status));
export const transcript = () => screen.getByTestId('acp-chat-transcript').textContent;
export const userRows = () => [...document.querySelectorAll('[data-acp-entry="user"]')].map((row) => row.textContent);

export function write(text: string) {
  fireEvent.change(box(), { target: { value: text } });
}
export function press(text?: string) {
  if (text !== undefined) write(text);
  fireEvent.click(screen.getByTestId('acp-chat-send'));
}

export async function openPanel(props: Partial<PanelProps> = {}, claude = newClaude()) {
  const view = render(<AcpChatPanel {...PANEL} {...props} />);
  await stands('ready');
  return { claude, talk: claude.talk, view, shows: (next: Partial<PanelProps>) => view.rerender(<AcpChatPanel {...PANEL} {...next} />) };
}

/** A panel whose Claude Code works on `text`. */
export async function working(text = 'Tidy the notes.', props: Partial<PanelProps> = {}, claude = newClaude()) {
  const opened = await openPanel(props, claude);
  await say(claude, text);
  return opened;
}

/** The person sends `text`, and Claude Code begins to work on it. */
export async function say(claude: ClaudeInTalk, text: string) {
  const before = claude.asked.length;
  press(text);
  await waitFor(() => expect(claude.asked).toHaveLength(before + 1));
  await stands('thinking');
}

/** Does something in Claude Code, and lets the page draw it. */
export const inTalk = (does: () => void) => act(async () => does());

export async function resetPanel() {
  cleanup();
  await agentsEnded();
  keptPanels.reset();
  window.localStorage.clear();
  now.claude = null;
  now.snapshot = null;
}
