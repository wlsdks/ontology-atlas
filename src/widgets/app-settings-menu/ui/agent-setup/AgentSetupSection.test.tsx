import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import { AgentSetupSection } from './AgentSetupSection';


const vaultStatus = { current: 'idle' as 'idle' | 'loaded' };
const serverState = { launch: null as null | { command: string; args: string[] } };

vi.mock('@/entities/vault-session/model/vault-provider/LocalVaultProvider', async (importOriginal) => {
  const readVault = () => ({ status: vaultStatus.current, manifest: null });
  return {
    ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/LocalVaultProvider')>()),
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});
vi.mock('@/entities/vault-session/model/use-agent-server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session/model/use-agent-server')>()),
  useAgentServer: () => ({ launch: serverState.launch }),
}));
vi.mock('./VaultAgentSetupPanel', () => ({
  VaultAgentSetupPanel: ({ openerLabel }: { openerLabel: string }) => <div data-testid="vault-agent-setup-panel">{openerLabel}</div>,
}));

function renderSection() {
  return render(
    <IntlProvider
      locale="ko"
      messages={{}}
      onError={() => undefined}
      getMessageFallback={({ key }) => key}
    >
      <AgentSetupSection openerLabel="Check connections again" />
    </IntlProvider>,
  );
}

describe('AgentSetupSection', () => {
  it('draws nothing while no folder is open, since its caller asks for one', () => {
    vaultStatus.current = 'idle';
    const { container } = renderSection();
    expect(container).toBeEmptyDOMElement();
  });

  it('draws the connection check under its caller\'s label once a folder is open', () => {
    vaultStatus.current = 'loaded';
    renderSection();
    expect(screen.getByTestId('vault-agent-setup-panel')).toHaveTextContent('Check connections again');
  });
});
