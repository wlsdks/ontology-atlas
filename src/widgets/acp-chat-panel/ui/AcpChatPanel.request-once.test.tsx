/**
 * A pressed request is sent once, whichever conversation its screen shows it to next. The fake agent
 * and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { bridge, replyTo, resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';

import { keptPanels } from '../model/kept-panels';
import { nextRequestNonce } from '../model/request-nonce';
import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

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

it('does not send a finished request again to the tool the person switches to', async () => {
  const request = { text: 'Write the wiki pages.', nonce: nextRequestNonce() };
  const app = (tool: string | null) => (
    <>
      <AcpChatPanelKeeper />
      {tool ? <AcpChatPanel
        key={tool}
        keepKey={`library:/vault:${tool}`}
        parksTurns="chosen"
        runtimeId={tool}
        runtimeLabel={tool}
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        resumeLatest={false}
        openingRequest={request}
      /> : null}
    </>
  );
  const view = render(app('claude-acp'));
  await connect(1);
  await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
  act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));

  view.rerender(app(null));
  await waitFor(() => expect(bridge.stopped).toHaveLength(1));
  view.rerender(app('codex-acp'));
  await connect(2);
  await waitFor(() => expect(sentOf('session/set_mode')).toHaveLength(1));
  replyTo('session/set_mode', {});
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  expect(sentOf('session/prompt')).toHaveLength(1);
});
