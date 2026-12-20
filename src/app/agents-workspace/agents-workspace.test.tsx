import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** `/agents` is Agent setup on every folder, a codebase folder included: no address sends it to Harness. */

const vault = vi.hoisted(() => ({ state: { example: false, restoreAttempted: true, manifest: null as unknown } }));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Navigate: ({ to }: { to: string }) => <p data-testid="navigated">{to}</p>,
}));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLocalVaultState: () => vault.state,
}));
vi.mock('@/views/agents', () => ({
  AgentsPage: ({ search }: { search: Record<string, string> }) => <p data-testid="agents-page">{JSON.stringify(search)}</p>,
}));

import { AgentsWorkspace } from './index';

const folder = (shape: { map: boolean; wiki: boolean; organization: boolean }) => ({ docs: [], contents: { shape } });

afterEach(cleanup);

describe('the Agents address', () => {
  it.each([
    ['a codebase folder', folder({ map: true, wiki: false, organization: false })],
    ['an empty folder', folder({ map: false, wiki: false, organization: false })],
    ['a wiki folder', folder({ map: false, wiki: true, organization: false })],
    ['an organization folder', folder({ map: false, wiki: false, organization: true })],
    ['no folder', null],
  ])('opens Agent setup on the section it names in %s', (_name, manifest) => {
    vault.state = { example: false, restoreAttempted: true, manifest };
    for (const search of [{ tab: 'mcp' }, { tab: 'mcp', mcp: 'connectors', install: 'x' }, { tab: 'models', returnTo: 'changes' }]) {
      render(<AgentsWorkspace search={search as never} />);
      expect(screen.queryByTestId('navigated')).toBeNull();
      expect(JSON.parse(screen.getByTestId('agents-page').textContent!)).toEqual(search);
      cleanup();
    }
  });
});
