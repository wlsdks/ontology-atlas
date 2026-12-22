import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { keptPanels } from '../kept-panels';
import { useOrganizationAgent } from './use-organization-agent';

const said = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/shared/ui', () => ({ useToast: () => said }));
vi.mock('../use-vault-agent-runtime', () => ({
  useVaultAgentRuntime: () => ({ route: 'agent', runtime: { id: 'claude', label: 'Claude' }, runtimes: [], setRuntimeId: () => {}, mcpServers: [] }),
}));

const KEY = 'organization:/acme:claude';

function pressed() {
  const screen = renderHook(() => useOrganizationAgent('/acme'));
  act(() => screen.result.current.start('Read the sources in /acme.', 'Read 2 sources'));
  return { ...screen, nonce: screen.result.current.openingRequest!.nonce };
}

afterEach(() => {
  keptPanels.reset();
  said.show.mockReset();
});

describe('a request of an organization screen', () => {
  it('is new to the conversation kept from an earlier visit', () => {
    const first = pressed();
    keptPanels.sentReporter(KEY)(first.nonce);
    first.unmount();
    expect(pressed().nonce).not.toBe(first.nonce);
  });

  it('is given back in words when the screen goes before the agent took it', () => {
    pressed().unmount();
    expect(said.show.mock.calls).toEqual([['connectStopped.body', 'error', undefined, { description: 'Read 2 sources' }]]);
  });

  it('is given back when another folder opens on the screen', () => {
    const screen = renderHook((root: string) => useOrganizationAgent(root), { initialProps: '/acme' });
    act(() => screen.result.current.start('Read the sources in /acme.', 'Read 2 sources'));
    screen.rerender('/other');
    expect(screen.result.current.openingRequest).toBeNull();
    expect(said.show).toHaveBeenCalledOnce();
  });

  it('is not given back once it was sent or taken back', () => {
    const sent = pressed();
    keptPanels.sentReporter(KEY)(sent.nonce);
    sent.unmount();
    const withdrawn = pressed();
    act(() => withdrawn.result.current.withdraw(withdrawn.nonce));
    withdrawn.unmount();
    expect(said.show).not.toHaveBeenCalled();
  });
});
