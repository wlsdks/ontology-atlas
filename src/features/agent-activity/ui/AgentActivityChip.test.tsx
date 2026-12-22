import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { AgentActivityChip } from './AgentActivityChip';

const session = vi.hoisted(() => ({ log: { kind: 'absent' } as { kind: string; entries?: [] } }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => ({ agentActivityLog: session.log, agentActivityStatus: null, acpWorkReceipts: [], manifest: null, status: 'idle' }),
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
});
