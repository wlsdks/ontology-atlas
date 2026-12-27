import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';
import { AgentTalkPanel } from '@/widgets/agent-talk-panel/ui/AgentTalkPanel';
import { AgentTalkPanelKeeper } from '@/widgets/agent-talk-panel/ui/AgentTalkPanelKeeper';

import { askedQuestions } from './panel-questions';
import { usePanelQuestion } from './use-panel-question';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});

const REQUEST = { text: 'question', nonce: 5, scopeKey: 'k', investigation: { runtimeId: 'claude-acp', revalidate: async () => true } };

function Host() {
  const ask = usePanelQuestion('/vault', () => {});
  return <>
    <output>{ask.run ? `${ask.run.state}, ${ask.run.onStop ? 'Stop' : 'no Stop'}` : 'none'}</output>
    <AgentTalkPanelKeeper />
    <AgentTalkPanel
      keepKey="map-question:/vault" kept parksTurns="chosen" runtimeId="claude-acp" runtimeLabel="C" vaultRoot="/vault"
      mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} openingRequest={ask.nonce === null ? null : REQUEST} requestScopeKey="k"
      onOpeningRequestRejected={ask.refuse} {...ask.reports!}
    />
  </>;
}

afterEach(resetPanel);

it('follows a question that waits for the start of its panel, and offers Stop once it runs', async () => {
  const claude = newClaude();
  claude.holdStarts();
  render(<Host />);
  act(() => askedQuestions.ask({ nonce: 5, vaultPath: '/vault', text: 'question', sourceRoot: '/code', label: 'Refund', title: 'Check · Refund', refused: 'It did not start.', record: null }, { feature: 'lamp', about: 'finding' }));
  await waitFor(() => expect(claude.starts).toBe(1));
  expect(screen.getByText('running, no Stop')).toBeInTheDocument();
  await act(async () => claude.isReady());
  await waitFor(() => expect(claude.asked).toEqual(['question']));
  await waitFor(() => expect(screen.getByText('running, Stop')).toBeInTheDocument());
});
