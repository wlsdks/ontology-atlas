import { act, render as rtlRender, screen } from '@testing-library/react';
import { Profiler, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Risk path — `LocalVaultProvider`'s "single source of truth" contract.
 *
 * A real bug before this provider existed: calling the vault hook directly from eight places left
 * two or three hook instances alive per page mount, rehydrating the same IDB key N times and running a
 * full FS walk over the same vault N times. The provider is the only thing preventing that, so "the
 * inner hook mounts exactly once no matter how many consumers there are" is this layer's structural
 * safety contract. It also never permits a silent fallback (an empty stub state) when called outside
 * the provider — in an app where the vault is the source of truth, an immediate throw is safer than a
 * quiet stub that makes "the write went nowhere" look like success.
 */

const internalMocks = vi.hoisted(() => ({
  useLocalVaultInternal: vi.fn(),
}));

vi.mock('../local-vault/use-local-vault', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../local-vault/use-local-vault')>();
  return {
    ...actual,
    useLocalVaultInternal: internalMocks.useLocalVaultInternal,
  };
});

// The provider also mounts VaultDiffToaster and TauriVaultWatchBridge. They are not this test's
// concern, so they are replaced with headless no-ops to cut the noise.
vi.mock('./VaultDiffToaster', () => ({ VaultDiffToaster: () => null }));
vi.mock('./TauriVaultWatchBridge', () => ({ TauriVaultWatchBridge: () => null }));

import en from '../../../../../messages/en.json';
import type { AgentActivityLogRead } from '@/shared/lib/agent-activity/agent-activity-log';
import { LocalVaultProvider, useLocalVault, useLocalVaultActions, useLocalVaultState } from './LocalVaultProvider';

const render = (ui: ReactElement) => rtlRender(ui, {
  wrapper: ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en} timeZone="UTC">{children}</IntlProvider>,
});

function mockVaultValue(overrides: Record<string, unknown> = {}) {
  return {
    status: 'idle',
    handle: null,
    manifest: null,
    agentConfigStatus: null,
    agentActivityStatus: { hasActivity: false },
    recentVaults: [],
    fileHandles: new Map(),
    imageHandles: new Map(),
    errorMessage: null,
    lastLoadedAt: null,
    restoreAttempted: true,
    open: vi.fn(),
    openRecent: vi.fn(),
    forgetRecent: vi.fn(),
    close: vi.fn(),
    refresh: vi.fn(),
    requestPermission: vi.fn(),
    saveDoc: vi.fn(),
    createDoc: vi.fn(),
    deleteDoc: vi.fn(),
    renameDoc: vi.fn(),
    scaffoldOntology: vi.fn(),
    ensureAgentConfigs: vi.fn(),
    updateFrontmatter: vi.fn(),
    ...overrides,
  };
}

function Consumer({ testId }: { testId: string }) {
  const vault = useLocalVault('status');
  return <div data-testid={testId}>{vault.status}</div>;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LocalVaultProvider / useLocalVault', () => {
  it('throws immediately, with no silent fallback, when the vault is read outside the Provider', () => {
    // Suppress console error noise (React logs render errors) — it does not affect the assertion.
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Consumer testId="lone" />)).toThrow(
      /read outside <LocalVaultProvider>/,
    );
    consoleSpy.mockRestore();
  });

  it('calls the internal hook (useLocalVaultInternal) exactly once however many consumers there are', () => {
    internalMocks.useLocalVaultInternal.mockReturnValue(mockVaultValue({ status: 'loaded' }));

    render(
      <LocalVaultProvider>
        <Consumer testId="a" />
        <Consumer testId="b" />
        <Consumer testId="c" />
      </LocalVaultProvider>,
    );

    expect(internalMocks.useLocalVaultInternal).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('a')).toHaveTextContent('loaded');
    expect(screen.getByTestId('b')).toHaveTextContent('loaded');
    expect(screen.getByTestId('c')).toHaveTextContent('loaded');
  });

  it('shares one state object across all consumers, staying in sync on re-render', () => {
    internalMocks.useLocalVaultInternal.mockReturnValue(mockVaultValue({ status: 'permission-needed' }));

    render(
      <LocalVaultProvider>
        <Consumer testId="x" />
        <Consumer testId="y" />
      </LocalVaultProvider>,
    );

    expect(screen.getByTestId('x')).toHaveTextContent('permission-needed');
    expect(screen.getByTestId('y')).toHaveTextContent('permission-needed');
  });

  it('renders a consumer again only when a field it names changes, and keeps every action the same', () => {
    let tick: (next: number) => void = () => {};
    internalMocks.useLocalVaultInternal.mockImplementation(() => {
      const [log, setLog] = useState(0);
      tick = setLog;
      return mockVaultValue({ status: 'loaded', handle: null, agentActivityLog: { kind: 'read', entries: [{ at: String(log) }] } as AgentActivityLogRead });
    });
    const renders = { handle: 0, log: 0 };
    const countRender = (id: string) => {
      renders[id as keyof typeof renders] += 1;
    };
    const opens = new Set<unknown>();
    function HandleReader() {
      const { handle } = useLocalVaultState('handle');
      const { open } = useLocalVaultActions();
      useEffect(() => {
        opens.add(open);
      });
      return <div data-testid="handle">{String(handle)}</div>;
    }
    function LogReader() {
      const { agentActivityLog } = useLocalVaultState('agentActivityLog');
      return <div data-testid="log">{agentActivityLog.kind === 'read' ? agentActivityLog.entries.map((entry) => entry.at).join(',') : ''}</div>;
    }

    render(
      <LocalVaultProvider>
        <Profiler id="handle" onRender={countRender}>
          <HandleReader />
        </Profiler>
        <Profiler id="log" onRender={countRender}>
          <LogReader />
        </Profiler>
      </LocalVaultProvider>,
    );
    act(() => tick(1));
    act(() => tick(2));

    expect(screen.getByTestId('log')).toHaveTextContent('2');
    expect(renders).toEqual({ handle: 1, log: 3 });
    expect(opens.size).toBe(1);
    const latestOpen = internalMocks.useLocalVaultInternal.mock.results.at(-1)!.value.open;
    void ([...opens][0] as () => void)();
    expect(latestOpen).toHaveBeenCalledTimes(1);
  });
});
