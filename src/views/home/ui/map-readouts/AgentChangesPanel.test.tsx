import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';

const session = vi.hoisted(() => ({
  vault: { agentActivityLog: { kind: 'absent' }, agentActivityStatus: { kind: 'absent' }, agentWork: { kind: 'absent' }, manifest: null, status: 'idle' } as Record<string, unknown>,
  beat: null as Record<string, unknown> | null,
}));
vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<object>()),
  useLocalVaultState: () => session.vault,
  freshHeartbeat: () => session.beat,
  useVaultIdentityScope: () => 'test',
  heldFolderOf: () => null,
}));

import { useAgentActivityFeed } from '@/features/agent-activity';
import { AgentChangesPanel } from './AgentChangesPanel';

const NOTHING = { agentActivityLog: { kind: 'absent' }, agentActivityStatus: { kind: 'absent' }, agentWork: { kind: 'absent' } };
const HOUR = 3_600_000;
const doors = { onOpenConversation: vi.fn(), onOpenTidyList: vi.fn(), onOpenConcept: vi.fn(), onChooseTurn: vi.fn(), onClose: vi.fn() };

function Panel({ turnId = null }: { turnId?: string | null }) {
  return <AgentChangesPanel isOpen feed={useAgentActivityFeed()} turnId={turnId} {...doors} />;
}

function panelOver(vault: Record<string, unknown>, turnId?: string) {
  session.vault = { ...session.vault, ...NOTHING, ...vault };
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><Panel turnId={turnId} /></IntlProvider>);
  return screen.getByTestId('agent-changes-panel');
}

const writtenAt = Date.now() - HOUR;
const removals = Array.from({ length: 5 }, (_, index) => ({
  at: new Date(writtenAt + index).toISOString(), tool: 'remove_relation', target: 'capabilities/a', summary: `remove capabilities/a --depends_on--> elements/x${index}`, agent: 'claude-code', why: null,
}));
const decided = { id: 'd', updatedAt: new Date(writtenAt).toISOString(), agent: 'claude-acp', request: 'Tidy the cart', tool: 'remove_relation', decision: 'allowed', result: 'completed', items: 5, appliedWithoutReview: false };

afterEach(() => {
  session.beat = null;
  localStorage.clear();
  vi.clearAllMocks();
});

describe('what the agent changes say when a record is short', () => {
  it.each([
    ['the log could not be read', { agentActivityLog: { kind: 'unreadable' } }, en.agentActivity.activityLogUnreadable],
    ['a line of the log is damaged', { agentActivityLog: { kind: 'read', entries: removals, newer: 0, damaged: 1 } }, en.agentActivity.activityLogUnreadable],
    ['the work log could not be read', { agentWork: { kind: 'unreadable' } }, en.agentActivity.activityLogUnreadable],
    ['a newer Atlas wrote some of the work', { agentWork: { kind: 'read', decisions: [], newer: 3, damaged: 0 } }, '3 lines of .ontology-atlas/acp-work.jsonl were written by a newer Atlas'],
    ['a newer Atlas wrote the heartbeat', { agentActivityStatus: { kind: 'newer' } }, en.agentActivity.newerHeartbeat],
  ])('says so when %s', (_, vault, words) => {
    expect(panelOver(vault)).toHaveTextContent(words);
  });
});

describe('a waiting agent outside this app', () => {
  it('stands first, by its name, its question and where to answer it', () => {
    session.beat = { agent: 'codex-mcp-client', state: 'blocked', summary: 'Delete the cart?', concept: null, byAtlas: false, files: [], nextStep: null, lastTool: null, updatedAt: new Date().toISOString() };
    panelOver({});
    expect(screen.getByTestId('agent-changes-waiting')).toHaveTextContent('Codex is asking for permissionDelete the cart?Answer it in Codex');
  });
});

describe('an opened turn', () => {
  it('shows three lines of a kind until the rest is asked for', () => {
    panelOver({ agentActivityLog: { kind: 'read', entries: removals } }, `task:${writtenAt}`);
    const group = within(screen.getByTestId('agent-changes-group'));
    expect(group.getAllByTestId('agent-changes-line')).toHaveLength(3);
    fireEvent.click(group.getByRole('button', { name: '2 more' }));
    expect(group.getAllByTestId('agent-changes-line')).toHaveLength(5);
  });

  it('leads to the conversation only when one of this app made it', () => {
    panelOver({ agentActivityLog: { kind: 'read', entries: removals } }, `task:${writtenAt}`);
    expect(screen.queryByTestId('agent-changes-open-conversation')).not.toBeInTheDocument();
  });

  it('counts the answers of the conversation that made it', () => {
    panelOver({ agentActivityLog: { kind: 'read', entries: removals }, agentWork: { kind: 'read', decisions: [decided], newer: 0, damaged: 0 } }, `task:${writtenAt}`);
    expect(screen.getByTestId('agent-changes-row')).toHaveTextContent('1 allowed');
    fireEvent.click(screen.getByTestId('agent-changes-open-conversation'));
    expect(doors.onOpenConversation).toHaveBeenCalledOnce();
  });
});

describe('marking everything seen', () => {
  it('leaves with the last unseen turn', () => {
    panelOver({ agentActivityLog: { kind: 'read', entries: removals } });
    fireEvent.click(screen.getByTestId('agent-changes-mark-seen'));
    expect(screen.queryByTestId('agent-changes-mark-seen')).not.toBeInTheDocument();
    expect(screen.getByTestId('agent-changes-row')).toBeInTheDocument();
  });
});
