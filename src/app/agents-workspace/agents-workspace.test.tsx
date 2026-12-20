import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../messages/en.json';

/** `/agents` and every door to it open Harness › Setup on a codebase folder, and the Agents page elsewhere. */

const vault = vi.hoisted(() => ({ state: { example: false, restoreAttempted: true, manifest: null as unknown } }));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Navigate: ({ to, search }: { to: string; search: Record<string, string> }) => (
    <p data-testid="navigated" data-search={JSON.stringify(search)}>{to}</p>
  ),
}));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLocalVaultState: () => vault.state,
}));
vi.mock('@/views/agents', () => ({
  AgentsPage: ({ inHarness }: { inHarness?: boolean }) => <p data-testid="agents-page">{inHarness ? 'setup' : 'page'}</p>,
}));

import { AgentsWorkspace } from './index';

const folder = (shape: { map: boolean; wiki: boolean; organization: boolean }) => ({ docs: [], contents: { shape } });
const CODEBASE = folder({ map: true, wiki: false, organization: false });
const WIKI = folder({ map: false, wiki: true, organization: false });
const ORGANIZATION = folder({ map: false, wiki: false, organization: true });

function open(search: Record<string, string>) {
  render(
    <IntlProvider locale="en" messages={enMessages}>
      <AgentsWorkspace search={search} />
    </IntlProvider>,
  );
}

afterEach(cleanup);

describe('the Agents address by folder', () => {
  it.each([
    [{}, { view: 'setup' }],
    [{ tab: 'models' }, { view: 'setup', tab: 'models' }],
    [{ tab: 'mcp', mcp: 'connectors', install: 'x' }, { view: 'setup', tab: 'mcp', mcp: 'connectors', install: 'x' }],
    [{ tab: 'models', returnTo: 'changes' }, { view: 'setup', tab: 'models', returnTo: 'changes' }],
  ])('opens Harness › Setup on the section %j names in a codebase folder', (search, setup) => {
    vault.state = { example: false, restoreAttempted: true, manifest: CODEBASE };
    open(search);
    expect(screen.getByTestId('navigated')).toHaveTextContent('/$locale/architecture/');
    expect(JSON.parse(screen.getByTestId('navigated').dataset.search!)).toEqual(setup);
  });

  it.each([
    ['a wiki folder', { example: false, restoreAttempted: true, manifest: WIKI }],
    ['an organization folder', { example: false, restoreAttempted: true, manifest: ORGANIZATION }],
    ['no folder', { example: false, restoreAttempted: true, manifest: null }],
    ['the example', { example: true, restoreAttempted: true, manifest: CODEBASE }],
  ])('keeps the Agents page in %s', (_name, state) => {
    vault.state = state;
    open({ tab: 'models' });
    expect(screen.queryByTestId('navigated')).toBeNull();
    expect(screen.getByTestId('agents-page')).toHaveTextContent('page');
  });
});
