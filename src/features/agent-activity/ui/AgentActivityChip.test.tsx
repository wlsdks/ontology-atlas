import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { AgentActivityChip } from './AgentActivityChip';

const session = vi.hoisted(() => ({ log: { kind: 'absent' } as { kind: string; entries?: [] }, newerLines: 0, heartbeat: 'absent' }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => ({ agentActivityLog: session.log, agentActivityStatus: { kind: session.heartbeat }, acpWork: { receipts: [], newerLines: session.newerLines }, manifest: null, status: 'idle' }),
  freshHeartbeat: () => null,
  useVaultIdentityScope: () => 'test',
  heldFolderOf: () => null,
}));

const chip = () => (
  <IntlProvider locale="en" messages={en} timeZone="UTC">
    <AgentActivityChip />
  </IntlProvider>
);

describe('the bell over an activity log', () => {
  it('is not drawn for a quiet folder', () => {
    session.log = { kind: 'absent' };
    render(chip());
    expect(screen.queryByTestId('agent-activity-bell')).not.toBeInTheDocument();
  });

  it('is drawn, unmarked, for a log that could not be read, and opens on the sentence that says so', () => {
    session.log = { kind: 'unreadable' };
    localStorage.setItem('atlas.agentActivity.tab', 'todo');
    render(chip());
    expect(screen.queryByTestId('agent-activity-unread')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('agent-activity-bell'));
    expect(screen.getByTestId('agent-activity-inbox')).toHaveTextContent(en.agentActivity.activityLogUnreadable);
    localStorage.clear();
  });

  it('is drawn for work a newer Atlas wrote, and opens on how many lines that is', () => {
    session.log = { kind: 'absent' };
    session.newerLines = 3;
    render(chip());
    fireEvent.click(screen.getByTestId('agent-activity-bell'));
    expect(screen.getByTestId('agent-activity-inbox')).toHaveTextContent('3 lines of .ontology-atlas/acp-work.jsonl were written by a newer Atlas');
    session.newerLines = 0;
  });

  it('is drawn for a heartbeat of a newer Atlas, and opens on who may be missing', () => {
    session.heartbeat = 'newer';
    render(chip());
    fireEvent.click(screen.getByTestId('agent-activity-bell'));
    expect(screen.getByTestId('agent-activity-inbox')).toHaveTextContent(en.agentActivity.newerHeartbeat);
    session.heartbeat = 'absent';
  });
});
