/**
 * A pressed request is sent once, whichever conversation its screen shows it to next. The fake agent
 * and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import enMessages from '../../../../messages/en.json';
import { bridge, replyTo, resetPanelHarness, undo, waitFor } from '@/tests/helpers/acp-chat-panel-harness';

import { keptPanels } from '../model/kept-panels';
import { nextRequestNonce } from '../model/request-nonce';
import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';
import type { OpeningRequest } from './chat-panel/chat-panel-props';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});


const sentOf = (method: string) => bridge.sent.filter((message) => message.method === method);

async function connect(times: number) {
  await waitFor(() => expect(sentOf('initialize')).toHaveLength(times));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(sentOf('session/new')).toHaveLength(times));
  replyTo('session/new', { sessionId: `s-${times}` });
}

afterEach(() => {
  resetPanelHarness();
  keptPanels.reset();
});

const request = () => ({ text: 'Write the wiki pages.', nonce: nextRequestNonce() });
const app = (tool: string | null, openingRequest: OpeningRequest, onUnsent?: () => void) => (
  <>
    <AcpChatPanelKeeper />
    {tool ? <AcpChatPanel
      key={tool}
      keepKey={`project:/vault:${tool}`}
      runtimeId={tool}
      runtimeLabel={tool}
      vaultRoot="/vault"
      mcpServers={[{ name: 'atlas-vault' }]}
      resumeLatest={false}
      openingRequest={openingRequest}
      onOpeningRequestUnsent={onUnsent}
    /> : null}
  </>
);
const status = (value: string) => waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', value));

async function connectCodex() {
  await connect(2);
  await waitFor(() => expect(sentOf('session/set_mode')).toHaveLength(1));
  replyTo('session/set_mode', {});
}

it('does not send a finished request again to the tool the person switches to', async () => {
  const pressed = request();
  const view = render(app('claude-acp', pressed));
  await connect(1);
  await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
  act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
  await status('ready');

  view.rerender(app(null, pressed));
  await waitFor(() => expect(bridge.stopped).toHaveLength(1));
  view.rerender(app('codex-acp', pressed));
  await connectCodex();
  await status('ready');
  expect(sentOf('session/prompt')).toHaveLength(1);
});

it('sends a request the switch cut off to the tool the person switches to', async () => {
  const pressed = request();
  const view = render(app('claude-acp', pressed));
  await connect(1);
  await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
  await status('thinking');
  act(() => keptPanels.toolPicker('project:/vault:claude-acp')('codex-acp'));
  view.rerender(app('codex-acp', pressed));
  await connectCodex();
  await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(2));
  expect(bridge.stopped).toHaveLength(1);
});

it('sends it from the tool picked before the first agent heard it, whatever that one says late', async () => {
  let taken = () => {};
  undo.snapshot = new Promise((resolve) => {
    taken = () => resolve({ ready: false, reason: 'store-unavailable' });
  });
  const pressed = request();
  const unsent = vi.fn();
  const view = render(app('claude-acp', pressed, unsent));
  await connect(1);
  await status('thinking');
  act(() => keptPanels.toolPicker('project:/vault:claude-acp')('codex-acp'));
  view.rerender(app('codex-acp', pressed, unsent));
  await waitFor(() => expect(bridge.stopped).toHaveLength(1));
  await act(async () => taken());
  await connectCodex();
  await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
  expect(unsent).not.toHaveBeenCalled();
});

it('does not send a request again that the person stopped, though its agent has yet to end it', async () => {
  const pressed = request();
  const view = render(app('claude-acp', pressed));
  await connect(1);
  await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
  await status('thinking');
  fireEvent.click(screen.getByTestId('acp-chat-stop'));
  await waitFor(() => expect(sentOf('session/cancel')).toHaveLength(1));
  await status('thinking');
  act(() => keptPanels.toolPicker('project:/vault:claude-acp')('codex-acp'));
  view.rerender(app('codex-acp', pressed));
  await connectCodex();
  await status('ready');
  expect(sentOf('session/prompt')).toHaveLength(1);
});

it('says why Enter sends nothing while the agent answers, and keeps the words', async () => {
  render(app('claude-acp', request()));
  await connect(1);
  await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
  await status('thinking');
  const field = screen.getByRole('textbox');
  act(() => field.focus());
  expect(screen.getByTestId('acp-chat-hint')).toHaveTextContent(enMessages.acpChat.composerWaits);
  fireEvent.change(field, { target: { value: 'And then?' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(screen.getByTestId('acp-chat-send-waits')).toHaveTextContent(enMessages.acpChat.composerWaits);
  expect(field).toHaveValue('And then?');
  expect(sentOf('session/prompt')).toHaveLength(1);
});
