import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

/** `/agents` is Agent setup on every folder, a codebase folder included: no address sends it to Harness. */

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Navigate: ({ to }: { to: string }) => <p data-testid="navigated">{to}</p>,
}));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLocalVaultState: () => ({
    example: false,
    restoreAttempted: true,
    manifest: { docs: [], contents: { shape: { map: true, wiki: false, organization: false } } },
  }),
}));
vi.mock('@/views/agents', () => ({
  AgentsPage: ({ search }: { search: Record<string, string> }) => <p data-testid="agents-page">{JSON.stringify(search)}</p>,
}));

import { AgentsWorkspace } from './index';

it('opens Agent setup at the section the address names, on a codebase folder too', () => {
  const search = { tab: 'mcp', mcp: 'connectors', install: 'x' };
  render(<AgentsWorkspace search={search as never} />);
  expect(screen.queryByTestId('navigated')).toBeNull();
  expect(JSON.parse(screen.getByTestId('agents-page').textContent!)).toEqual(search);
});
