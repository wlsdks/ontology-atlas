import { act, fireEvent, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../messages/ko.json';
import type { HarnessReport } from '@/entities/agent-files';
import type { HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const state = {
  mode: 'local' as 'local' | 'no-folder',
  docs: [] as Array<{
    slug: string;
    title: string;
    excerpt: string;
    description?: string;
    frontmatter: Record<string, unknown>;
  }>,
  report: null as null | {
    status: string;
    sourceRoot?: string;
    report?: HarnessReport;
    progress?: { stage: string; done: number; total: number | null } | null;
    code?: string | null;
    message?: string;
  },
  /** The reread counter the page last asked the report for. */
  reloadNonce: 0,
  /** Whether the page runs in the app, where Improve's bridge exists. */
  app: false,
  improve: null as null | HarnessImproveState,
  /** The repository the page last asked Improve to read. */
  improveRoot: null as string | null,
};
const noticeShown = vi.fn(() => Promise.resolve());
const pickSourceDirectory = vi.fn<(title?: string) => Promise<string | null>>();

vi.mock('@/entities/vault-session', () => {
  const readVault = () => ({ status: 'loaded', handle: {}, manifest: { docs: state.docs } });
  return {
    useDataSourceMode: () => state.mode,
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
    useOpenFolderManifest: () => ({ docs: state.docs }),
  };
});
// The report sits behind its feature's public API, so this mock names the slice, not the file.
vi.mock('@/features/harness-report', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/harness-report')>()),
  useHarnessReport: (_handle: unknown, _slugs: unknown, reloadNonce = 0) => {
    state.reloadNonce = reloadNonce;
    return state.report ?? { status: 'unsupported' };
  },
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-project-source', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-project-source')>()),
  pickTauriSourceDirectory: (title?: string) => pickSourceDirectory(title),
}));
vi.mock('@/shared/lib/harness-improve/tauri-harness-improve', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/harness-improve/tauri-harness-improve')>()),
  harnessImproveAvailable: () => state.app,
}));
vi.mock('@/entities/harness-improve', () => ({
  useHarnessImprove: (root: string | null) => {
    state.improveRoot = root;
    const noop = () => Promise.resolve();
    return {
      load: root === null || state.improve === null ? { status: 'unavailable' } : { status: 'ready', state: state.improve },
      actions: {
        keep: noop,
        undo: noop,
        dismiss: noop,
        restore: noop,
        chooseMemoryFolder: noop,
        checkNow: noop,
        noticeShown,
        reload: () => undefined,
      },
    };
  },
}));
vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: null, error: null }),
}));
/* The blueprint is a whole workbench with its own bridge reads; this file is about the shell. */
vi.mock('./ArchitecturePage', () => ({
  ArchitecturePage: ({
    embedded,
    harnessIdentity,
    harnessSwitcher,
  }: {
    embedded?: boolean;
    harnessIdentity?: React.ReactNode;
    harnessSwitcher?: React.ReactNode;
  }) => (
    <div
      data-testid="architecture-page"
      data-embedded={String(embedded)}
      data-has-identity={String(harnessIdentity != null)}
      data-has-switcher={String(harnessSwitcher != null)}
    >
      {harnessIdentity}
      {harnessSwitcher}
    </div>
  ),
}));
const { HarnessPage } = await import('./HarnessPage');
const { harnessSearch } = await import('@/shared/lib/navigation/screen-searches');
const { renderScreenInRouter } = await import('@/tests/helpers/app-router');
const { improveStateFixture } = await import('./improve/improve-state.fixture');

/** Walks past the threshold that holds the wait screen back, so the read is genuinely slow. */
function waitPastProgressThreshold() {
  act(() => {
    vi.advanceTimersByTime(1000);
  });
}

/** Mounts the page at the address the window shows, its query read through the route as the app reads it. */
function mount() {
  return renderScreenInRouter(
    (search) => (
      <IntlProvider locale="ko" messages={koMessages}>
        <HarnessPage search={search} />
      </IntlProvider>
    ),
    { validateSearch: harnessSearch },
  );
}

function fakeReport(overrides: Partial<HarnessReport> = {}): HarnessReport {
  return {
    analysis: {
      records: [],
      checks: {
        claudeAgentsBridge: { status: 'ok' },
        skillCopy: { status: 'ok', comparedFiles: 2, divergedFiles: 0, oneSidedFiles: 0, sharedSkills: [], claudeOnlySkills: [], agentsOnlySkills: [] },
        agentCopy: { status: 'ok', comparedFiles: 1, divergedFiles: 0, oneSidedFiles: 0 },
        atRefs: { status: 'ok', refsChecked: 0, missingRefs: 0, unverifiedRefs: 0 },
        agentLanguage: { status: 'ok', scannedFiles: 0, flaggedFiles: 0, codePoints: 0 },
        mcpGrants: { status: 'ok', briefsChecked: 0, grantsChecked: 0, undeclaredServers: [], unparseableConfigs: [] },
        codexSizeCap: { status: 'ok', agentsMdBytes: 12132, nestedFiles: 9, worstNestedPath: 'src/AGENTS.md', worstCaseBytes: 13080, capBytes: 32768 },
      },
      drift: [],
      summary: { files: 0, byTool: {}, byKind: {}, driftCount: 0, checkStatuses: {} },
    } as unknown as HarnessReport['analysis'],
    hookGroups: [],
    declarations: [],
    gitHookFiles: [],
    workflowFiles: [],
    contents: new Map(),
    checkScripts: new Array(57).fill('x'),
    topLevelFolders: [],
    ...overrides,
  };
}

beforeEach(() => {
  state.mode = 'local';
  state.docs = [];
  state.report = null;
  state.app = false;
  state.improve = null;
  state.improveRoot = null;
  noticeShown.mockClear();
  pickSourceDirectory.mockReset();
  /* Only the wait-screen tests fake timers; they must not leak into the arrival's count-up. */
  vi.useRealTimers();
  window.history.replaceState(null, '', '/ko/architecture/');
});

describe('the destination identity', () => {
  it('names the destination with the harness heading on every view', async () => {
    await mount();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('하네스');
  });

  it('opens on Setup, which lists what the agent reads, what stops it and what checks it', async () => {
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.getByTestId('harness-setup')).toBeInTheDocument();
    expect(screen.queryByTestId('architecture-page')).toBeNull();
  });

  it('arrives on Setup before a repository is connected, where it is connected', async () => {
      state.report = { status: 'no-source' };
    await mount();
    expect(screen.getByTestId('harness-unread-stage')).toHaveAttribute('data-harness-unread', 'no-source');
    expect(screen.queryByTestId('architecture-page')).toBeNull();
  });

  it('lets the rail through, which carries ?focus=main on every link', async () => {
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    window.history.replaceState(null, '', '/ko/architecture/?focus=main');
    await mount();
    expect(screen.getByTestId('harness-setup')).toBeInTheDocument();
  });

  it('keeps one tab set above the panel, never inside it', async () => {
    /* One tab set in the shell above every panel: a stacked header cost the canvas a role, and tabs inside the workbench vanish when it returns early. */
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    window.history.replaceState(null, '', '/ko/architecture/?view=architecture');
    await mount();
    expect(screen.getByTestId('architecture-page')).toHaveAttribute('data-embedded', 'true');
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByTestId('architecture-page')).toHaveAttribute('data-has-identity', 'false');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('offers one harness tab beside the blueprint when no reading can exist', async () => {
    // Before a source is connected the three harness views draw the same example, so they share one tab.
    state.report = { status: 'no-source' };
    window.history.replaceState(null, '', '/ko/architecture/?view=coverage');
    await mount();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'harness-tabpanel-overview');
  });

  it('offers Setup and Architecture with a reading, and arrives on the first', async () => {
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.id)).toEqual(['harness-tab-overview', 'harness-tab-architecture']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
  });
});

describe('Improve', () => {
  const NEVER_CHECKED = { kind: 'never', done: 0, total: 0, checkedAtMs: null } as const;

  it('adds Improve after the blueprint for a connected repository in the app', async () => {
    state.app = true;
    state.improve = improveStateFixture();
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.getAllByRole('tab').map((tab) => tab.id)).toEqual([
      'harness-tab-overview',
      'harness-tab-architecture',
      'harness-tab-improve',
    ]);
    expect(state.improveRoot).toBe('/repo');
    fireEvent.click(document.querySelector('#harness-tab-improve')!);
    expect(await screen.findByTestId('harness-improve')).toBeInTheDocument();
    expect(window.location.search).toBe('?view=improve');
  });

  it('keeps one harness tab beside the blueprint before a repository is connected, and lands its address on Setup', async () => {
    state.app = true;
    state.report = { status: 'no-source' };
    window.history.replaceState(null, '', '/ko/architecture/?view=improve');
    await mount();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'harness-tabpanel-overview');
    expect(screen.getByTestId('harness-unread-stage')).toBeInTheDocument();
    expect(state.improveRoot).toBeNull();
  });

  it('offers no Improve outside the app, where nothing can check', async () => {
    state.improve = improveStateFixture();
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    window.history.replaceState(null, '', '/ko/architecture/?view=improve');
    await mount();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByTestId('harness-setup')).toBeInTheDocument();
  });

  it('shows the first-check notice above Setup and Improve, and reports it rendered once', async () => {
    state.app = true;
    state.improve = improveStateFixture({ status: NEVER_CHECKED, noticeShown: false, proposals: [] });
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.getByTestId('harness-improve-notice')).toBeInTheDocument();
    fireEvent.click(document.querySelector('#harness-tab-improve')!);
    expect(await screen.findByTestId('harness-improve')).toBeInTheDocument();
    expect(screen.getAllByTestId('harness-improve-notice')).toHaveLength(1);
    expect(noticeShown).toHaveBeenCalledOnce();
  });

  it('keeps the notice off the blueprint and away once the first check has ended', async () => {
    state.app = true;
    state.improve = improveStateFixture({ status: NEVER_CHECKED, noticeShown: true, proposals: [] });
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    window.history.replaceState(null, '', '/ko/architecture/?view=architecture');
    await mount();
    expect(screen.queryByTestId('harness-improve-notice')).toBeNull();
    expect(noticeShown).not.toHaveBeenCalled();
  });
});

describe('the segmented control', () => {
  it('moves between the two views and writes the view into the address', async () => {
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    fireEvent.click(document.querySelector('#harness-tab-architecture')!);
    expect(await screen.findByTestId('architecture-page')).toBeInTheDocument();
    expect(window.location.search).toBe('?view=architecture');

    fireEvent.click(document.querySelector('#harness-tab-overview')!);
    expect(await screen.findByTestId('harness-setup')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('selects the tab a key moves focus to in the same render', async () => {
    /* A tab focused before the router hands the screen its new query reads as unselected to a screen reader. */
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    const overview = document.querySelector<HTMLElement>('#harness-tab-overview')!;
    overview.focus();
    fireEvent.keyDown(overview, { key: 'ArrowRight' });
    expect(document.activeElement).toHaveAttribute('id', 'harness-tab-architecture');
    expect(document.activeElement).toHaveAttribute('aria-selected', 'true');
  });

  it('follows the address when history moves under it', async () => {
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    const { history } = await mount();
    expect(screen.getByTestId('harness-setup')).toBeInTheDocument();
    act(() => {
      history.replace('/ko/architecture/?view=architecture');
    });
    // The address and the screen must name the same view; that is what putting it in the URL is for.
    expect(await screen.findByTestId('architecture-page')).toBeInTheDocument();
  });

  it('writes a retired view back as the view that replaced it, keeping the keys it does not own', async () => {
    window.history.replaceState(null, '', '/ko/architecture/?view=guides&guides=off');
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.getByTestId('harness-setup')).toBeInTheDocument();
    expect(window.location.search).toBe('?view=overview&guides=off');
  });

  it('opens the blueprint for an address that carries a role but names no view', async () => {
    /* `?role=` exists only on the blueprint, so old deep links without `?view=` still open it. */
    window.history.replaceState(null, '', '/ko/architecture/?role=views');
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.getByTestId('architecture-page')).toBeInTheDocument();
  });

  it('shows the passes it is actually running rather than a word on a black screen', async () => {
    /* The wait names each pass and fills a bar only with a known denominator. */
    window.history.replaceState(null, '', '/ko/architecture/?view=overview');
    state.report = {
      status: 'loading',
      sourceRoot: '/repo',
      progress: { stage: 'hooks', done: 1, total: 2 },
    };
    vi.useFakeTimers();
    await mount();
    waitPastProgressThreshold();
    const panel = screen.getByTestId('harness-scan-progress');
    expect(panel).toHaveTextContent('훅 설정');
    expect(panel.querySelector('[data-harness-stage="hooks"]')).toHaveAttribute(
      'data-harness-stage-state',
      'running',
    );
    expect(panel.querySelector('[data-harness-stage="roots"]')).toHaveAttribute(
      'data-harness-stage-state',
      'done',
    );
  });

  it('shows no wait screen at all for a read that finishes inside the threshold', async () => {
    /* A fast read flashes nothing: the panel is held back for the anti-flash delay. This assertion is the gate on that threshold. */
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/ko/architecture/?view=overview');
    state.report = {
      status: 'loading',
      sourceRoot: '/repo',
      progress: { stage: 'roots', done: 2, total: 7 },
    };
    await mount();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.queryByTestId('harness-scan-progress')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId('harness-scan-progress')).toBeInTheDocument();
  });

  it('swaps the panel for the result in one commit when a read lands just past the threshold', async () => {
    /* A read finishing near the threshold shows an unfinished entrance and is removed: deliberate, since holding the panel would delay the answer. */
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/ko/architecture/?view=overview');
    state.report = {
      status: 'loading',
      sourceRoot: '/repo',
      progress: { stage: 'nested', done: 0, total: null },
    };
    const view = await mount();
    waitPastProgressThreshold();
    expect(screen.getByTestId('harness-scan-progress')).toBeInTheDocument();

    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    view.rerender();
    expect(screen.queryByTestId('harness-scan-progress')).toBeNull();
    expect(screen.getByTestId('harness-setup')).toBeInTheDocument();
  });

  it('never invents a denominator for a pass whose length it cannot know', async () => {
    window.history.replaceState(null, '', '/ko/architecture/?view=overview');
    state.report = {
      status: 'loading',
      sourceRoot: '/repo',
      progress: { stage: 'nested', done: 0, total: null },
    };
    vi.useFakeTimers();
    await mount();
    waitPastProgressThreshold();
    const panel = screen.getByTestId('harness-scan-progress');
    expect(panel).toHaveTextContent('세는 중');
    expect(panel.querySelector('.motion-work-sweep')).not.toBeNull();
    expect(panel.textContent).not.toMatch(/%/);
  });
});

describe('honest degradation', () => {
  it('says no repository is connected rather than guessing which one was meant', async () => {
    window.history.replaceState(null, '', '/ko/architecture/?view=overview');
    state.report = { status: 'no-source' };
    await mount();
    expect(screen.getByTestId('harness-unread-stage')).toHaveAttribute('data-harness-unread', 'no-source');
  });

  it('says the source could not be read, in words, instead of counting an empty harness', async () => {
    state.report = { status: 'failed', sourceRoot: '/repo', code: 'harness-source-missing', message: '.: harness-source-missing' };
    await mount();
    const reason = screen.getByTestId('harness-failed-reason');
    expect(reason).toHaveTextContent('/repo');
    expect(reason.textContent).not.toMatch(/harness-source-missing/);
    expect(reason).toHaveAttribute('data-failure-code', 'harness-source-missing');
    expect(screen.getByTestId('harness-retry')).toBeInTheDocument();
  });

  it('offers choosing the bound code folder, not a retry, when the app may not read it', async () => {
    state.report = { status: 'failed', sourceRoot: '/Users/probe/storefront', code: 'source-root-not-granted', message: '.: source-root-not-granted' };
    await mount();
    expect(screen.getByTestId('harness-unread-stage')).toHaveAttribute('data-harness-unread', 'not-granted');
    expect(screen.getByTestId('harness-grant-path')).toHaveTextContent('/Users/probe/storefront');
    expect(screen.queryByTestId('harness-failed-stage')).toBeNull();
    expect(screen.queryByTestId('harness-retry')).toBeNull();
    expect(screen.getByTestId('harness-grant-pick')).toHaveTextContent('storefront');
  });

  it('reads again once the code folder is chosen, and names the bound folder after a pick of another', async () => {
    state.report = { status: 'failed', sourceRoot: '/Users/probe/storefront', code: 'source-root-not-granted', message: '.: source-root-not-granted' };
    pickSourceDirectory.mockResolvedValue('/Users/probe/elsewhere');
    await mount();
    const before = state.reloadNonce;
    await act(async () => {
      fireEvent.click(screen.getByTestId('harness-grant-pick'));
    });
    expect(pickSourceDirectory).toHaveBeenCalledTimes(1);
    expect(state.reloadNonce).toBe(before + 1);
    const other = await screen.findByTestId('harness-grant-other');
    expect(other).toHaveTextContent('/Users/probe/elsewhere');
    expect(other).toHaveTextContent('/Users/probe/storefront');
  });

  it('reads nothing again when the picker is cancelled', async () => {
    state.report = { status: 'failed', sourceRoot: '/Users/probe/storefront', code: 'source-root-not-granted', message: '.: source-root-not-granted' };
    pickSourceDirectory.mockResolvedValue(null);
    await mount();
    const before = state.reloadNonce;
    await act(async () => {
      fireEvent.click(screen.getByTestId('harness-grant-pick'));
    });
    expect(state.reloadNonce).toBe(before);
    expect(screen.queryByTestId('harness-grant-other')).toBeNull();
  });

  it('names the platform when the app cannot read a connected folder on it', async () => {
    state.report = { status: 'failed', sourceRoot: '/repo', code: 'harness-unsupported-platform', message: '.: harness-unsupported-platform' };
    await mount();
    expect(screen.getByTestId('harness-failed-reason')).toHaveTextContent('macOS');
  });
});
