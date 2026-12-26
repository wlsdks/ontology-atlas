import { act, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { bridge, replyTo, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { AcpChatPanel } from '@/widgets/acp-chat-panel/ui/AcpChatPanel';
import { AcpChatPanelKeeper } from '@/widgets/acp-chat-panel/ui/AcpChatPanelKeeper';

import { askedQuestions } from './panel-questions';
import { usePanelQuestion } from './use-panel-question';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});

const REQUEST = { text: 'question', nonce: 5, scopeKey: 'k', investigation: { runtimeId: 'claude-acp', revalidate: async () => true } };
const MANUAL = { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Manual', _meta: { kind: 'standard' } }] };

function Host() {
  const ask = usePanelQuestion('/vault', () => {});
  return <>
    <output>{ask.run ? `${ask.run.state}, ${ask.run.onStop ? 'Stop' : 'no Stop'}` : 'none'}</output>
    <AcpChatPanelKeeper />
    <AcpChatPanel
      keepKey="map-question:/vault" kept parksTurns="chosen" runtimeId="claude-acp" runtimeLabel="C" vaultRoot="/vault"
      mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} openingRequest={ask.nonce === null ? null : REQUEST} requestScopeKey="k"
      onOpeningRequestRejected={ask.refuse} {...ask.reports!}
    />
  </>;
}

const asked = (method: string) => bridge.sent.filter((message) => message.method === method);

it('follows a question whose agent needed a second start', async () => {
  render(<Host />);
  act(() => askedQuestions.ask({ nonce: 5, vaultPath: '/vault', text: 'question', sourceRoot: '/code', label: 'Refund', title: 'Check · Refund', refused: 'It did not start.', record: null }, { feature: 'lamp', about: 'finding' }));
  await waitFor(() => expect(asked('initialize')).toHaveLength(1));
  act(() => bridge.exit?.(1));
  await waitFor(() => expect(asked('initialize')).toHaveLength(2));
  expect(screen.getByText('running, no Stop')).toBeInTheDocument();
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(asked('session/new')).not.toHaveLength(0));
  replyTo('session/new', { sessionId: 's-1', modes: MANUAL });
  await waitFor(() => expect(asked('session/prompt')).toHaveLength(1));
  await waitFor(() => expect(screen.getByText('running, Stop')).toBeInTheDocument());
});
