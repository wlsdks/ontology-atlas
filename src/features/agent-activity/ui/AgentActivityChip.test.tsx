import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { useAgentActivityFeed } from '../model/use-agent-activity-feed';
import { AgentActivityChip as Chip } from './AgentActivityChip';

const session = vi.hoisted(() => ({ log: { kind: 'absent' } as { kind: string; entries?: [] }, work: { kind: 'absent' } as { kind: string; [told: string]: unknown }, heartbeat: 'absent', beat: null as Record<string, unknown> | null }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => ({ agentActivityLog: session.log, agentActivityStatus: { kind: session.heartbeat }, agentWork: session.work, manifest: null, status: 'idle' }),
  freshHeartbeat: () => session.beat,
  useVaultIdentityScope: () => 'test',
  heldFolderOf: () => null,
}));

function AgentActivityChip({ liveWork = null, toldElsewhere = null, ...rest }: Omit<Parameters<typeof Chip>[0], 'feed'>) {
  return <Chip feed={useAgentActivityFeed(liveWork, toldElsewhere !== null)} liveWork={liveWork} toldElsewhere={toldElsewhere} {...rest} />;
}

const WORKING = { rawAgentName: 'codex', phase: 'planning', summary: 'Reading the cart', targetSlug: null, lastTool: null, updatedAt: Date.now() } as const;

const WORKING_CLAUDE = { ...WORKING, rawAgentName: 'claude-acp' } as const;

describe('the row of the work under way', () => {
  const openStatus = (onOpenWork?: () => void) => {
    render(
      <IntlProvider locale="en" messages={en} timeZone="UTC">
        <AgentActivityChip liveWork={WORKING} onOpenWork={onOpenWork} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId('agent-activity-status-trigger'));
    return screen.getByTestId('agent-activity-current-work');
  };

  it('opens its conversation and closes the list', () => {
    const onOpenWork = vi.fn();
    openStatus(onOpenWork);
    fireEvent.click(screen.getByRole('button', { name: /Codex.*Reading the cart/ }));
    expect(onOpenWork).toHaveBeenCalledOnce();
    expect(screen.getByTestId('agent-activity-status-trigger')).toHaveAttribute('aria-expanded', 'false');
  });

  it('is only read for an agent that has no conversation in this app', () => {
    const work = openStatus();
    expect(work).toHaveTextContent('Reading the cart');
    expect(screen.queryByTestId('agent-activity-open-work')).not.toBeInTheDocument();
  });
});

describe('the status of an agent another place on the screen tells of', () => {
  const end = Date.now();
  const beatAt = (ms: number) => ({ agent: 'codex', state: 'planning', summary: 'Outside', concept: null, files: [], nextStep: null, lastTool: null, updatedAt: new Date(ms).toISOString() });
  const isStatusDrawn = (told: { isAtWork: boolean; agent: string | null; lastEndMs: number | null }, liveWork: typeof WORKING | typeof WORKING_CLAUDE | null = null) => {
    render(
      <IntlProvider locale="en" messages={en} timeZone="UTC">
        <AgentActivityChip liveWork={liveWork} toldElsewhere={told} />
      </IntlProvider>,
    );
    return screen.queryByTestId('agent-activity-status-trigger') !== null;
  };

  it.each([
    ['leaves while this app\'s own talk works', { isAtWork: true, agent: 'codex', lastEndMs: null }, null, WORKING, false],
    ['stays for an agent outside this app', { isAtWork: false, agent: null, lastEndMs: null }, beatAt(end), null, true],
    ['does not come back for what the own talk wrote before it ended', { isAtWork: false, agent: null, lastEndMs: end }, beatAt(end - 1), null, false],
    ['stays for an agent outside that wrote after it', { isAtWork: false, agent: null, lastEndMs: end - 1 }, beatAt(end), null, true],
    ['stays for an agent outside while the own talk works', { isAtWork: true, agent: 'claude-acp', lastEndMs: null }, beatAt(end), WORKING_CLAUDE, true],
    ['leaves with the heartbeat the own talk writes', { isAtWork: true, agent: 'codex', lastEndMs: null }, beatAt(end), WORKING, false],
  ] as const)('%s', (_, told, beat, liveWork, drawn) => {
    session.beat = beat;
    expect(isStatusDrawn(told, liveWork)).toBe(drawn);
    session.beat = null;
  });
});
