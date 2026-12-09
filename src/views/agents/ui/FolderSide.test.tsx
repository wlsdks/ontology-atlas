import { render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import type { VaultConnectorsState } from '@/features/mcp-connectors';
import { FolderSide } from './FolderSide';

vi.mock('@/widgets/app-settings-menu', () => ({
  AgentSetupSection: () => null,
  buildMcpFirstCallsPacket: () => 'packet',
}));
vi.mock('@/features/docs-vault-local', () => ({ OpenVaultCta: () => null }));
vi.mock('@/features/mcp-connectors', () => ({ ConnectorsPanel: () => <div data-testid="connectors-panel" /> }));

const handle = { name: 'atlas-vault' } as FileSystemDirectoryHandle;

function connectorsIn(status: VaultConnectorsState['status'], count = 0): VaultConnectorsState {
  return {
    setup: null,
    status,
    connectors: Array.from({ length: count }, (_, index) => ({ id: `c${index}` })),
  } as unknown as VaultConnectorsState;
}

function renderSide(connectors: VaultConnectorsState) {
  render(
    <IntlProvider locale="ko" messages={ko}>
      <FolderSide handle={handle} connectors={connectors} connectedCount={0} lastReadAt={null} server={{ state: 'ready', reason: null }} />
    </IntlProvider>,
  );
  return screen.getByRole('heading', { name: ko.agents.board.connectors.title }).parentElement!;
}

describe('connectors card', () => {
  it.each(['loading', 'malformed', 'unavailable'] as const)('offers no add press and no count while the store is %s', (status) => {
    const head = renderSide(connectorsIn(status, 2));
    expect(screen.queryByTestId('connectors-add-open')).toBeNull();
    expect(within(head).queryByText('2')).toBeNull();
  });

  it('counts the listed servers in its heading and offers the add press beside them', () => {
    const head = renderSide(connectorsIn('ready', 2));
    expect(within(head).getByText('2')).toBeInTheDocument();
    expect(within(head).getByTestId('connectors-add-open')).toHaveTextContent(ko.connectors.addOpen);
  });

  it('leaves adding the first server to the empty list, so the heading holds only the zero', () => {
    const head = renderSide(connectorsIn('ready', 0));
    expect(within(head).getByText('0')).toBeInTheDocument();
    expect(screen.queryByTestId('connectors-add-open')).toBeNull();
  });
});
