import { act, fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { noteOpenedProject } from '@/shared/lib/vault-folder/project-vault-dir';
import { subscribeAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import koMessages from '../../../../messages/ko.json';
import { harnessReportOf, type HarnessReport } from '@/entities/agent-files';
import type { useHarnessExperiments } from '@/features/harness-report';
import type { HarnessConflictsRead } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import type { RulesListUnread, SavedRules } from '@/shared/contract/new-tasks';
import { twoVersions } from '@/shared/lib/started-work/started-work.fixture';
import type { ExperimentRecord, ExperimentRecords, ExperimentText } from '@/shared/lib/project-source/tauri-harness-experiments';
import type { HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';

import { reportOf } from '../../../../tests/helpers/agent-file-scan-program';
import { improveStateFixture } from './improve/improve-state.fixture';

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
    isOwnFolder?: boolean;
    report?: HarnessReport;
    progress?: { stage: string; done: number; total: number | null } | null;
    projectSlug?: string;
    goneProject?: string | null;
    code?: string | null;
    message?: string;
  },
  /** Where the open folder is on disk; without it nothing can be connected. */
  vaultPath: undefined as string | undefined,
  /** The reread counter the page last asked the report for. */
  reloadNonce: 0,
  /** Whether an agent on this computer can take a request. */
  agentReady: false,
  /** Whether the page runs in the app, where Improve's bridge exists. */
  app: false,
  improve: null as null | HarnessImproveState,
  /** The repository the page last asked Improve to read. */
  improveRoot: null as string | null,
  /** What the comparison of the repository's branches last answered. */
  conflicts: { answer: null, count: null, drawn: false } as { answer: HarnessConflictsRead | null; count: number | null; drawn: boolean },
  /** The repository the page last asked to compare. */
  conflictsRoot: null as string | null,
  /** What Experiments' own read of the repository last answered. */
  experiments: { status: 'off' } as ReturnType<typeof useHarnessExperiments>['state'],
};
const readExperimentText = vi.fn<(file: string) => Promise<ExperimentText>>();
const noticeShown = vi.fn(() => Promise.resolve());
const pickSourceDirectory = vi.fn<(title?: string) => Promise<string | null>>();
const measureSource = vi.fn<(question: { projectSlug: string; rootPath: string | null }) => Promise<{ kind: string }>>();

vi.mock('@/entities/vault-session', async (importOriginal) => {
  // One handle for the page's life, as an open folder has: the reads are keyed by it.
  const handle = {};
  const readVault = () => ({ status: 'loaded', handle, manifest: { docs: state.docs } });
  return {
    ...(await importOriginal<typeof import('@/entities/vault-session')>()),
    useDataSourceMode: () => state.mode,
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
    useOpenFolderManifest: () => ({ docs: state.docs }),
  };
});
// The report sits behind its feature's public API, so this mock names the slice, not the file.
vi.mock('@/features/harness-report', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/features/harness-report')>();
  return {
    ...original,
    useHarnessReport: (_handle: unknown, _slugs: unknown, reloadNonce = 0) => {
      state.reloadNonce = reloadNonce;
      return state.report ?? { status: 'unsupported' };
    },
    useHarnessExperiments: () => {
      const held = original.heldList(state.experiments);
      return {
        state: state.experiments,
        drawn: held !== null && original.declaresAny(held.list),
        readText: state.experiments.status === 'off' ? null : readExperimentText,
      };
    },
  };
});
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-project-source', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-project-source')>()),
  pickTauriSourceDirectory: (title?: string) => pickSourceDirectory(title),
  measureTauriProjectSource: (question: { projectSlug: string; rootPath: string | null }) => measureSource(question),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: (handle: { root?: string }) => handle.root ?? state.vaultPath,
}));
vi.mock('@/shared/lib/agent-chat/agent-runtimes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/agent-chat/agent-runtimes')>()),
  detectAgentRuntimes: () => Promise.resolve(state.agentReady ? [{ id: 'claude-acp', state: 'ready', verified: true }] : []),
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
const saved = vi.hoisted(() => ({ rules: null as SavedRules | null | undefined, project: null as string | null, whyUnread: null as RulesListUnread | null }));
vi.mock('@/shared/lib/started-work/saved-rules', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSavedRules: (project: string | null) => {
    saved.project = project;
    return project === null ? null : saved.rules;
  },
  useWhyRulesUnread: () => saved.whyUnread,
}));
const compareAgain = vi.fn();
vi.mock('@/entities/harness-conflicts', () => ({
  useHarnessConflicts: (root: string | null) => {
    state.conflictsRoot = root;
    return { ...state.conflicts, last: null, refused: false, again: false, compareAgain };
  },
}));
vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: null, error: null }),
}));
const { HarnessPage } = await import('./HarnessPage');
const { harnessSearch } = await import('@/shared/lib/navigation/screen-searches');
const { renderScreenInRouter } = await import('@/tests/helpers/app-router');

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
    gitHookTexts: new Map(),
    workflowTexts: new Map(),
    checkScriptCommands: new Map(),
    checkProgramsFile: null,
    contents: new Map(),
    skillDescriptions: new Map(),
    checkScripts: new Array(57).fill('x'),
    topLevelFolders: [],
    skipped: [],
    ...overrides,
  };
}

beforeEach(() => {
  state.mode = 'local';
  state.docs = [];
  state.report = null;
  state.vaultPath = undefined;
  state.agentReady = false;
  state.app = false;
  state.improve = null;
  state.improveRoot = null;
  state.conflicts = { answer: null, count: null, drawn: false };
  state.conflictsRoot = null;
  state.experiments = { status: 'off' };
  readExperimentText.mockReset();
  readExperimentText.mockImplementation((file) => Promise.resolve({ file, text: `# ${file}\n`, bytes: 0, followUps: [] }));
  noticeShown.mockClear();
  pickSourceDirectory.mockReset();
  measureSource.mockReset().mockResolvedValue({ kind: 'measured' });
  /* Only the wait-screen tests fake timers; they must not leak into the arrival's count-up. */
  vi.useRealTimers();
  window.history.replaceState(null, '', '/ko/architecture/');
});

describe('the destination identity', () => {
  it('names the destination with the harness heading on every view', async () => {
    await mount();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('하네스');
  });

  it('draws the connect door and no tab bar before a repository is connected', async () => {
    state.report = { status: 'no-source', goneProject: null };
    await mount();
    expect(screen.getByTestId('harness-unread-stage')).toHaveAttribute('data-harness-unread', 'no-source');
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('keeps one tab set above the panel, never inside it', async () => {
    /* One tab set in the shell above every panel: a stacked header cost the canvas a role. */
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    const tabs = screen.getByRole('tablist');
    const panel = screen.getByRole('tabpanel');
    expect(panel).not.toContainElement(tabs);
    expect(tabs.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('arrives on Start here, before the three section tabs, and offers no Setup', async () => {
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.id)).toEqual(['harness-tab-start', 'harness-tab-context', 'harness-tab-guardrails', 'harness-tab-checks']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('lands a link to the retired blueprint on Context, and writes it back as Context', async () => {
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    window.history.replaceState(null, '', '/ko/architecture/?view=architecture&role=views');
    await mount();
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'harness-tabpanel-context');
    expect(screen.getByTestId('harness-section')).toHaveAttribute('data-harness-section', 'context');
    expect(window.location.search).toBe('?view=context&role=views');
  });
});

describe('Improve', () => {
  const NEVER_CHECKED = { kind: 'never', done: 0, total: 0, checkedAtMs: null } as const;

  it('puts Improve after Hooks & CI for a connected repository in the app, and opens it on a press', async () => {
    state.app = true;
    state.improve = improveStateFixture();
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.getAllByRole('tab').map((tab) => tab.id)).toEqual([
      'harness-tab-start',
      'harness-tab-context',
      'harness-tab-guardrails',
      'harness-tab-checks',
      'harness-tab-improve',
    ]);
    expect(state.improveRoot).toBe('/repo');
    fireEvent.click(screen.getByTestId('harness-start-review'));
    expect(await screen.findByTestId('harness-improve')).toBeInTheDocument();
  });

  it('offers the first check on Start here while nothing was measured, and a calm list once it read nothing', async () => {
    state.app = true;
    state.improve = improveStateFixture({ status: NEVER_CHECKED, proposals: [] });
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    const page = await mount();
    expect(screen.getByTestId('harness-start-hero')).toHaveAttribute('data-hero', 'unmeasured');
    page.unmount();
    const fixture = improveStateFixture({ proposals: [] });
    state.improve = { ...fixture, read: { ...fixture.read, sessions: 0, subagents: 0, notes: 0 } };
    await mount();
    expect(screen.queryByTestId('harness-start-hero')).toBeNull();
    expect([...screen.getByTestId('harness-start').querySelectorAll<HTMLElement>('[data-start-row]')].map((row) => row.dataset.startRow), 'no versions can be saved here').toEqual(['context', 'guardrails', 'checks', 'improve', 'conflicts']);
  });

  it('opens a missing guard from Start here on its own row', async () => {
    state.report = {
      status: 'ready',
      sourceRoot: '/repo',
      report: await reportOf({
        '.claude/settings.json': JSON.stringify({ hooks: { PreToolUse: [
          { matcher: 'Bash', hooks: [{ type: 'command', command: '.claude/hooks/there.sh' }] },
          { matcher: 'Bash', hooks: [{ type: 'command', command: '.claude/hooks/gone.sh' }] },
        ] } }),
        '.claude/hooks/there.sh': 'exit 2',
      }),
    };
    await mount();
    expect(screen.getByTestId('harness-start-hero')).toHaveAttribute('data-hero', 'fault');
    fireEvent.click(screen.getByTestId('harness-start-show-fault'));
    expect(await screen.findByTestId('harness-section')).toHaveAttribute('data-harness-section', 'guardrails');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('gone.sh');
  });

  it.each([
    ['another folder', '/maps/shop', '/repo', true],
    ['its own folder', '/repo', '/repo', false],
    ['a project not connected yet', '/repo/atlas', '', true],
  ])('a repair request from a map in %s says which repository its paths are of', async (_name, vaultPath, sourceRoot, isNamed) => {
    noteOpenedProject('/repo/atlas', '/repo');
    state.agentReady = true;
    state.vaultPath = vaultPath;
    state.report = {
      status: 'ready',
      sourceRoot,
      report: await reportOf({ '.claude/settings.json': JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '.claude/hooks/gone.sh' }] }] } }) }),
    };
    const asked: string[] = [];
    const stop = subscribeAgentChatIntent((_runtime, prompt) => { asked.push(prompt ?? ''); return true; });
    await mount();
    fireEvent.click(await screen.findByTestId('harness-start-ask'));
    stop();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('.claude/hooks/gone.sh');
    expect(asked[0]!.includes('`/repo`')).toBe(isNamed);
    expect(screen.queryAllByTestId('harness-start-repository')).toHaveLength(vaultPath === '/repo/atlas' ? 0 : 1);
  });

  it('stays on Improve when the first check ends there having read nothing, and shows that result', async () => {
    state.app = true;
    const fixture = improveStateFixture({ proposals: [] });
    const nothing = { ...fixture, read: { ...fixture.read, sessions: 0, subagents: 0, notes: 0, folders: [], memoryPath: null } };
    state.improve = { ...nothing, status: { ...nothing.status, checkedAtMs: null } };
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    window.history.replaceState(null, '', '/ko/architecture/?view=improve');
    const { history } = await mount();
    expect(document.querySelector('#harness-tab-improve')).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('harness-lead')).toBeNull();
    state.improve = nothing;
    // Any render draws the check's end; the address the rail carries names no view.
    act(() => {
      history.replace('/ko/architecture/?focus=main');
    });
    const empty = await screen.findByTestId('harness-improve-empty');
    expect(empty).toHaveTextContent(koMessages.harnessImprove.empty.bodyNowhere);
    expect(document.querySelector('#harness-tab-improve')).toHaveAttribute('aria-selected', 'true');
  });

  it('draws no tab bar before a repository is connected, and lands Improve’s address on the door', async () => {
    state.app = true;
    state.report = { status: 'no-source', goneProject: null };
    window.history.replaceState(null, '', '/ko/architecture/?view=improve');
    await mount();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByTestId('harness-unread-stage')).toBeInTheDocument();
    expect(state.improveRoot).toBeNull();
  });

  it('offers no Improve outside the app, where nothing can check', async () => {
    state.improve = improveStateFixture();
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    window.history.replaceState(null, '', '/ko/architecture/?view=improve');
    await mount();
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(screen.getByTestId('harness-start')).toBeInTheDocument();
  });

  it('shows the first-check notice once on Start here and once on Improve, and reports it rendered once', async () => {
    state.app = true;
    state.improve = improveStateFixture({ status: NEVER_CHECKED, noticeShown: false, proposals: [] });
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.getByTestId('harness-improve-notice')).toHaveTextContent('숫자만 남기고 보내지 않아요');
    fireEvent.click(document.querySelector('#harness-tab-improve')!);
    expect(await screen.findByTestId('harness-improve')).toBeInTheDocument();
    expect(screen.getAllByTestId('harness-improve-notice')).toHaveLength(1);
    expect(noticeShown).toHaveBeenCalledOnce();
  });

  it('reports the notice rendered only once, however often it is drawn', async () => {
    state.app = true;
    state.improve = improveStateFixture({ status: NEVER_CHECKED, noticeShown: true, proposals: [] });
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.getByTestId('harness-improve-notice')).toBeInTheDocument();
    expect(noticeShown).not.toHaveBeenCalled();
  });

  it('holds Auto check and Check now in the header once a first check has ended', async () => {
    state.app = true;
    state.improve = improveStateFixture();
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    window.history.replaceState(null, '', '/ko/architecture/?view=improve');
    await mount();
    expect(await screen.findByTestId('harness-improve')).toBeInTheDocument();
    const header = screen.getByTestId('harness-improve-check-now').closest('header') ?? document.body;
    expect(within(header).getByTestId('harness-improve-interval')).toBeInTheDocument();
    expect(screen.queryByTestId('harness-tool-chip')).toBeNull();
  });

  it('keeps the notice away once the first check has ended', async () => {
    state.app = true;
    state.improve = improveStateFixture({ noticeShown: false });
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.queryByTestId('harness-improve-notice')).toBeNull();
  });
});

describe('the segmented control', () => {
  /* Improve's tab exists only for a connected repository in the app. */
  const withImprove = () => {
    state.app = true;
    state.improve = improveStateFixture();
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
  };

  it('moves between the views and writes every pressed view into the address', async () => {
    withImprove();
    await mount();
    fireEvent.click(document.querySelector('#harness-tab-guardrails')!);
    expect(await screen.findByTestId('harness-section')).toHaveAttribute('data-harness-section', 'guardrails');
    expect(window.location.search).toBe('?view=guardrails');

    fireEvent.click(document.querySelector('#harness-tab-improve')!);
    expect(await screen.findByTestId('harness-improve')).toBeInTheDocument();
    expect(window.location.search).toBe('?view=improve');
  });

  it('selects the tab a key moves focus to in the same render', async () => {
    /* A tab focused before the router hands the screen its new query reads as unselected to a screen reader. */
    withImprove();
    await mount();
    const improve = document.querySelector<HTMLElement>('#harness-tab-improve')!;
    improve.focus();
    fireEvent.keyDown(improve, { key: 'ArrowLeft' });
    expect(document.activeElement).toHaveAttribute('id', 'harness-tab-checks');
    expect(document.activeElement).toHaveAttribute('aria-selected', 'true');
  });

  it('follows the address when history moves under it', async () => {
    withImprove();
    const { history } = await mount();
    expect(await screen.findByTestId('harness-start')).toBeInTheDocument();
    act(() => {
      history.replace('/ko/architecture/?view=checks');
    });
    // The address and the screen must name the same view; that is what putting it in the URL is for.
    expect(await screen.findByTestId('harness-section')).toHaveAttribute('data-harness-section', 'checks');
  });

  it('writes a retired view back as the view that replaced it, keeping the keys it does not own', async () => {
    window.history.replaceState(null, '', '/ko/architecture/?view=guides&guides=off');
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.getByTestId('harness-section')).toHaveAttribute('data-harness-section', 'context');
    expect(window.location.search).toBe('?view=context&guides=off');
  });

  it('shows the passes it is actually running rather than a word on a black screen', async () => {
    /* The wait names each pass and fills a bar only with a known denominator. */
    window.history.replaceState(null, '', '/ko/architecture/?view=context');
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
    window.history.replaceState(null, '', '/ko/architecture/?view=context');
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
    window.history.replaceState(null, '', '/ko/architecture/?view=context');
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
    expect(screen.getByTestId('harness-section')).toBeInTheDocument();
  });

  it('never invents a denominator for a pass whose length it cannot know', async () => {
    window.history.replaceState(null, '', '/ko/architecture/?view=context');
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

describe('a map with no code folder connected, by its own agent files', () => {
  const ownReport = (files: Record<string, string>) =>
    harnessReportOf({
      files: Object.entries(files).map(([path, text]) => ({ path, text, bytes: text.length })),
      hookGroups: [], checkScripts: [], declarations: [], gitHooks: [], workflows: [], checkPrograms: null, topLevelFolders: [], skipped: [],
    });
  const GUIDES = { 'AGENTS.md': '# The guide\n', 'CLAUDE.md': '@AGENTS.md\n', '.mcp.json': '{"mcpServers":{"ontology-atlas":{}}}' };
  const own = (files: Record<string, string>) => ({ status: 'ready', sourceRoot: '', projectSlug: '', isOwnFolder: true, report: ownReport(files) });
  const option = (name: RegExp) => screen.getByRole('option', { name });

  beforeEach(() => {
    state.docs = [{ slug: 'shop', title: 'Shop', excerpt: '', frontmatter: { kind: 'project', title: 'Shop' } }];
    state.vaultPath = '/shop/atlas';
    state.app = true;
  });

  it('lists the files with what each does, reads the first', async () => {
    state.report = own(GUIDES);
    window.history.replaceState(null, '', '/ko/architecture/?view=context');
    await mount();
    expect(screen.queryByTestId('harness-unread-stage')).toBeNull();
    expect(screen.getAllByRole('tab').map((tab) => tab.id), 'Context alone holds files').toEqual(['harness-tab-start', 'harness-tab-context']);
    expect(option(/^AGENTS\.md/)).toHaveAttribute('aria-selected', 'true');
    expect(option(/^AGENTS\.md/)).toHaveTextContent('세션을 시작할 때마다 읽어요');
    expect(option(/^CLAUDE\.md/)).toHaveTextContent('Claude Code를 AGENTS.md로 보내요');
    expect(option(/^\.mcp\.json/)).toHaveTextContent('Claude Code에 이 지도를 연결해요');
    expect(within(screen.getByTestId('harness-item-detail')).getByRole('heading', { level: 2 })).toHaveTextContent('AGENTS.md');
    const facts = document.querySelector('[data-harness-facts]')!;
    expect(within(facts as HTMLElement).getAllByRole('listitem')[0]).toHaveTextContent('Claude CodeCLAUDE.md를 거쳐 읽어요');
    expect(state.improveRoot, 'nothing is checked in a folder that is no repository').toBeNull();
    expect(state.conflictsRoot).toBeNull();
  });

  it('arrives on the way to a code folder, with what each tab would then answer', async () => {
    state.report = own(GUIDES);
    await mount();
    expect(screen.getByTestId('harness-start-hero')).toHaveAttribute('data-hero', 'connect');
    expect(screen.getByTestId('harness-start-hero'), 'nothing says there is no repository while one is looked for').toHaveTextContent('이 폴더가 들어 있는 코드 저장소를 찾고 있어요');
    expect(screen.getByTestId('harness-start').querySelectorAll('[data-start-row]')).toHaveLength(6);
  });

  it('moves along the files with the arrow keys, and holds the chosen one for a return', async () => {
    state.report = own(GUIDES);
    window.history.replaceState(null, '', '/ko/architecture/?view=context');
    const page = await mount();
    fireEvent.keyDown(option(/^AGENTS\.md/), { key: 'ArrowDown' });
    expect(option(/^CLAUDE\.md/)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByRole('option').filter((row) => row.tabIndex === 0)).toHaveLength(1);
    page.unmount();
    await mount();
    expect(option(/^CLAUDE\.md/)).toHaveAttribute('aria-selected', 'true');
  });

  it('draws the tabs that hold a file, and lands an address of one that holds none on Start here', async () => {
    state.report = own({ ...GUIDES, '.claude/settings.json': '{"permissions":{"deny":["a"]}}' });
    window.history.replaceState(null, '', '/ko/architecture/?view=checks');
    await mount();
    expect(screen.getAllByRole('tab').map((tab) => tab.id)).toEqual(['harness-tab-start', 'harness-tab-context', 'harness-tab-guardrails']);
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'harness-tabpanel-start');
  });
});

describe('honest degradation', () => {
  it('says no repository is connected rather than guessing which one was meant', async () => {
    window.history.replaceState(null, '', '/ko/architecture/?view=context');
    state.report = { status: 'no-source', goneProject: null };
    await mount();
    expect(screen.getByTestId('harness-unread-stage')).toHaveAttribute('data-harness-unread', 'no-source');
  });

  it('says the source could not be read, in words, instead of counting an empty harness', async () => {
    state.report = { status: 'failed', sourceRoot: '/repo', projectSlug: 'shop', code: 'harness-source-missing', message: '.: harness-source-missing' };
    await mount();
    const reason = screen.getByTestId('harness-failed-reason');
    expect(reason).toHaveTextContent('/repo');
    expect(reason.textContent).not.toMatch(/harness-source-missing/);
    expect(reason).toHaveAttribute('data-failure-code', 'harness-source-missing');
    expect(screen.getByTestId('harness-retry')).toBeInTheDocument();
  });

  it('tells a folder that cannot be opened from one that is gone', async () => {
    state.report = { status: 'failed', sourceRoot: 'Z:\\repo', projectSlug: 'shop', code: 'harness-source-unavailable', message: 'harness-source-unavailable' };
    await mount();
    expect(screen.getByTestId('harness-failed-reason')).toHaveTextContent(koMessages.harness.failedUnavailable.replace('{path}', 'Z:\\repo'));
  });

  it('names the opened folder where its own files could not be read', async () => {
    state.vaultPath = '/Users/probe/shop';
    state.report = { status: 'failed', sourceRoot: '', projectSlug: '', code: 'harness-read-failed', message: 'read' };
    await mount();
    expect(screen.getByTestId('harness-failed-reason').textContent).toMatch(/^\/.+ 안의 일부/);
  });

  it('offers choosing the bound code folder, not a retry, when the app may not read it', async () => {
    state.report = { status: 'failed', sourceRoot: '/Users/probe/storefront', projectSlug: 'shop', code: 'source-root-not-granted', message: '.: source-root-not-granted' };
    await mount();
    expect(screen.getByTestId('harness-unread-stage')).toHaveAttribute('data-harness-unread', 'not-granted');
    expect(screen.getByTestId('harness-grant-path')).toHaveTextContent('/Users/probe/storefront');
    expect(screen.queryByTestId('harness-failed-stage')).toBeNull();
    expect(screen.queryByTestId('harness-retry')).toBeNull();
    expect(screen.getByTestId('harness-grant-pick')).toHaveTextContent('storefront');
  });

  it('says a newer Atlas wrote the chosen code folders when that is why it may not read one', async () => {
    state.report = { status: 'failed', sourceRoot: '/Users/probe/storefront', projectSlug: 'shop', code: 'source-root-not-granted', message: 'granted-by-newer-atlas' };
    await mount();
    expect(screen.getByTestId('harness-unread-stage')).toHaveTextContent(/더 새 버전의 Atlas/);
    expect(screen.getByTestId('harness-grant-pick')).toHaveTextContent('storefront');
  });

  it('reads again once the code folder is chosen, and names the bound folder after a pick of another', async () => {
    state.report = { status: 'failed', sourceRoot: '/Users/probe/storefront', projectSlug: 'shop', code: 'source-root-not-granted', message: '.: source-root-not-granted' };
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

  it('connects the other folder picked, or any other, in place of the one the app may not read', async () => {
    state.vaultPath = '/Users/probe/shop/atlas';
    state.report = { status: 'failed', sourceRoot: '/Users/probe/storefront', projectSlug: 'shop', code: 'source-root-not-granted', message: '.: source-root-not-granted' };
    pickSourceDirectory.mockResolvedValueOnce('/Users/probe/elsewhere').mockResolvedValueOnce('/Users/probe/third');
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('harness-grant-pick')); });
    const instead = within(await screen.findByTestId('harness-grant-other')).getByRole('button', { name: 'elsewhere 폴더로 바꿔 연결' });
    const before = state.reloadNonce;
    await act(async () => { fireEvent.click(instead); });
    expect(measureSource).toHaveBeenLastCalledWith(expect.objectContaining({ projectSlug: 'shop', rootPath: '/Users/probe/elsewhere' }));
    expect(state.reloadNonce).toBe(before + 1);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: koMessages.codeFolder.chooseOther })); });
    expect(measureSource).toHaveBeenLastCalledWith(expect.objectContaining({ projectSlug: 'shop', rootPath: '/Users/probe/third' }));
  });

  it('offers another folder beside a retry when the connected one cannot be read', async () => {
    state.vaultPath = '/Users/probe/shop/atlas';
    state.report = { status: 'failed', sourceRoot: '/repo', projectSlug: 'shop', code: 'harness-read-failed', message: 'harness-read-failed' };
    pickSourceDirectory.mockResolvedValue('/Users/probe/shop');
    await mount();
    expect(screen.getByTestId('harness-retry')).toBeInTheDocument();
    const before = state.reloadNonce;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: koMessages.codeFolder.chooseOther })); });
    expect(measureSource).toHaveBeenCalledWith(expect.objectContaining({ projectSlug: 'shop', rootPath: '/Users/probe/shop' }));
    expect(state.reloadNonce).toBe(before + 1);
  });

  it('reads nothing again when the picker is cancelled', async () => {
    state.report = { status: 'failed', sourceRoot: '/Users/probe/storefront', projectSlug: 'shop', code: 'source-root-not-granted', message: '.: source-root-not-granted' };
    pickSourceDirectory.mockResolvedValue(null);
    await mount();
    const before = state.reloadNonce;
    await act(async () => {
      fireEvent.click(screen.getByTestId('harness-grant-pick'));
    });
    expect(state.reloadNonce).toBe(before);
    expect(screen.queryByTestId('harness-grant-other')).toBeNull();
  });

  it.each(['harness-binding-invalid', 'harness-binding-changed', 'harness-binding-ambiguous'])(
    'offers checking the connection on the map, with no retry and no Improve, when the app refuses the connection record (%s)',
    async (code) => {
      state.app = true;
      state.improve = improveStateFixture();
      state.report = { status: 'failed', sourceRoot: '/Users/probe/storefront', projectSlug: 'shop', code, message: `.: ${code}` };
      await mount();
      const stage = screen.getByTestId('harness-unread-stage');
      expect(stage).toHaveAttribute('data-harness-unread', 'binding-refused');
      expect(stage).toHaveAttribute('data-failure-code', code);
      expect(screen.getByTestId('harness-rebind-path')).toHaveTextContent('/Users/probe/storefront');
      expect(stage).not.toHaveTextContent(koMessages.harness.failedBody.split('{path}')[1]!.trim());
      expect(screen.queryByTestId('harness-failed-stage')).toBeNull();
      expect(screen.queryByTestId('harness-retry')).toBeNull();
      expect(screen.queryByRole('tablist')).toBeNull();
      expect(screen.getByRole('link', { name: koMessages.harness.connectionOnMap })).toHaveAttribute('href', '/topology/?p=project%3Ashop');
      expect(state.improveRoot).toBeNull();
      expect(state.conflictsRoot).toBeNull();
    },
  );

  it('says the connection record was not read, never that no folder is connected or that part of one failed', async () => {
    state.app = true;
    state.improve = improveStateFixture();
    state.docs = [{ slug: 'shop', title: 'Shop', excerpt: '', frontmatter: { kind: 'project' } }];
    state.report = { status: 'failed', sourceRoot: '', projectSlug: '', code: 'harness-binding-unreadable', message: 'malformed' };
    await mount();
    expect(screen.getByTestId('harness-failed-reason')).toHaveTextContent(new RegExp(`^${koMessages.harness.failedRecord}$`));
    expect(screen.queryByTestId('harness-unread-stage')).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(state.improveRoot).toBeNull();
    expect(screen.getByRole('link', { name: koMessages.harness.failedRecordReason })).toHaveAttribute('href', '/topology/?p=project%3Ashop');
    const before = state.reloadNonce;
    fireEvent.click(screen.getByTestId('harness-retry'));
    expect(state.reloadNonce).toBe(before + 1);
  });

  it('names the files it could not read in one line and still draws the tabs', async () => {
    const skipped = [
      { path: '.claude/skills/review/logo.png', reason: 'not-text' as const },
      { path: 'src/AGENTS.md', reason: 'not-allowed' as const },
    ];
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport({ skipped }) };
    await mount();
    const line = screen.getByTestId('harness-skipped');
    expect(line).toHaveTextContent('src/AGENTS.md');
    expect(line).toHaveTextContent('.claude/skills/review/logo.png');
    expect(screen.queryByTestId('harness-failed-stage')).toBeNull();
    expect(screen.getAllByRole('tab').length).toBeGreaterThanOrEqual(3);
  });

  it('draws no unread line when every file was read', async () => {
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    await mount();
    expect(screen.queryByTestId('harness-skipped')).toBeNull();
  });

  it('says why a file was left out on Windows', async () => {
    const skipped: HarnessReport['skipped'] = [{ path: 'CLAUDE.md', reason: 'link' }, { path: '.claude/rules/a.md', reason: 'in-the-cloud' }];
    state.report = { status: 'ready', sourceRoot: '/repo', report: { ...fakeReport(), skipped } };
    await mount();
    const { link, inTheCloud } = koMessages.harness.skipped.reason;
    expect(screen.getByTestId('harness-skipped')).toHaveTextContent(`CLAUDE.md (${link}) · .claude/rules/a.md (${inTheCloud})`);
  });

  it('says the disk gives no answer where the folder is not known yet', async () => {
    vi.useFakeTimers();
    state.report = { status: 'loading', sourceRoot: '', projectSlug: '', progress: null };
    await mount();
    waitPastProgressThreshold();
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(screen.getByTestId('harness-no-answer')).toHaveTextContent(koMessages.harness.noAnswerYet);
  });

  it('names a folder that gives no answer for twenty seconds and reads it again on a press', async () => {
    vi.useFakeTimers();
    state.report = { status: 'loading', sourceRoot: '/mnt/share/repo', projectSlug: 'shop', progress: null };
    await mount();
    waitPastProgressThreshold();
    act(() => {
      vi.advanceTimersByTime(19_900);
    });
    expect(screen.queryByTestId('harness-no-answer')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId('harness-no-answer')).toHaveTextContent('/mnt/share/repo');
    const before = state.reloadNonce;
    fireEvent.click(screen.getByTestId('harness-no-answer-retry'));
    expect(state.reloadNonce).toBe(before + 1);
    expect(screen.queryByTestId('harness-no-answer')).toBeNull();
  });
});

describe('the Conflicts tab', () => {
  const connect = () => {
    state.app = true;
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
  };

  it('is last once the repository is known to have two worktrees, with its pairs in its name', async () => {
    connect();
    state.conflicts = { answer: { state: 'failed', repository: 'repo' }, count: 2, drawn: true };
    await mount();
    expect(state.conflictsRoot).toBe('/repo');
    expect(screen.getAllByRole('tab').at(-1)).toHaveAccessibleName('충돌 2, 충돌하는 브랜치 쌍');
  });

  it('hides a count of zero: no pair to settle is nothing to act on', async () => {
    connect();
    state.conflicts = { answer: { state: 'failed', repository: 'repo' }, count: 0, drawn: true };
    await mount();
    expect(screen.getAllByRole('tab').at(-1)).toHaveAccessibleName('충돌');
  });

  it('is not drawn before that is known, and reads nothing without a connected repository', async () => {
    state.report = { status: 'no-source', goneProject: null };
    await mount();
    expect(state.conflictsRoot).toBeNull();
    expect(screen.queryByText('충돌')).toBeNull();
  });

  it('names its panel itself when an address opens it without a tab', async () => {
    connect();
    state.conflicts = { answer: { state: 'oneWorktree' }, count: null, drawn: false };
    window.history.replaceState(null, '', '/ko/architecture/?view=conflicts');
    await mount();
    expect(screen.getAllByRole('tab').map((tab) => tab.id)).not.toContain('harness-tab-conflicts');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('충돌');
    expect(screen.getByTestId('harness-conflicts-title')).toHaveTextContent('이 저장소에는 워크트리가 하나예요');
  });
});

describe('the Experiments tab', () => {
  const record = (file: string, overrides: Partial<ExperimentRecord> = {}): ExperimentRecord => ({
    file,
    title: file,
    date: file.slice(0, 10),
    verdict: { kind: 'none' },
    subjects: [],
    metrics: [],
    links: [],
    followedUp: null,
    cites: [],
    citedBy: [],
    ...overrides,
  });
  const list = (records: ExperimentRecord[], rest: Partial<ExperimentRecords> = {}): ExperimentRecords => ({
    records,
    notRead: [],
    moreNotRead: 0, inTheCloud: 0,
    ...rest,
  });
  const READ_AT = Date.UTC(2026, 11, 20, 9, 30);
  const connect = () => {
    state.app = true;
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    state.conflicts = { answer: { state: 'failed', repository: 'repo' }, count: 0, drawn: true };
  };
  const tabIds = () => screen.getAllByRole('tab').map((tab) => tab.id);

  it('costs a repository without records nothing: today\'s six tabs, and its address shows the empty state', async () => {
    connect();
    state.experiments = { status: 'ready', list: list([]), readAtMs: READ_AT };
    window.history.replaceState(null, '', '/ko/architecture/?view=experiments');
    await mount();
    expect(tabIds()).toEqual([
      'harness-tab-start',
      'harness-tab-context',
      'harness-tab-guardrails',
      'harness-tab-checks',
      'harness-tab-improve',
      'harness-tab-conflicts',
    ]);
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('실험 기록');
    expect(screen.getByTestId('harness-experiments-empty')).toHaveTextContent(koMessages.harnessExperiments.empty.title);
  });

  it('is drawn last, with no number, once one record is declared, even one that could not be read', async () => {
    connect();
    state.experiments = {
      status: 'ready',
      list: list([], { notRead: [{ file: 'no-date.md', reason: 'noDate', value: null }] }),
      readAtMs: READ_AT,
    };
    await mount();
    const last = screen.getAllByRole('tab').at(-1)!;
    expect(last.id).toBe('harness-tab-experiments');
    expect(last).toHaveAccessibleName('실험 기록');
    fireEvent.click(last);
    await vi.waitFor(() => expect(window.location.search).toBe('?view=experiments'));
    expect(await screen.findByTestId('harness-experiments-skipped')).toHaveTextContent(
      `no-date.md (${koMessages.harnessExperiments.reason.noDate})`,
    );
  });

  it('says how many files there are only in the cloud, naming none', async () => {
    connect();
    window.history.replaceState(null, '', '/ko/architecture/?view=experiments');
    state.experiments = { status: 'ready', list: list([], { inTheCloud: 2 }), readAtMs: READ_AT };
    await mount();
    expect(await screen.findByTestId('harness-experiments-skipped')).toHaveTextContent(koMessages.harnessExperiments.inTheCloud.replace('{count}', '2'));
  });

  it('lists newest first and keeps the Tested filter in the address', async () => {
    connect();
    state.experiments = {
      status: 'ready',
      list: list([
        record('2026-12-20-rerun.md', { subjects: ['code-reviewer'], verdict: { kind: 'adopted' } }),
        record('2026-12-19-round-1.md', { subjects: ['code-reviewer', 'qa-tester'], followedUp: '2026-12-19' }),
        record('2026-12-19-audit.md', { subjects: ['lead'] }),
      ]),
      readAtMs: READ_AT,
    };
    window.history.replaceState(null, '', '/ko/architecture/?view=experiments');
    await mount();
    const rows = () => screen.getAllByTestId('harness-experiments-row').map((row) => row.dataset.file);
    expect(rows()).toEqual(['2026-12-20-rerun.md', '2026-12-19-round-1.md', '2026-12-19-audit.md']);
    expect(screen.getAllByTestId('harness-experiments-row')[1]).toHaveTextContent('2026-12-19 후속 기록 있음');

    fireEvent.click(screen.getByRole('combobox', { name: koMessages.harnessExperiments.filter.label }));
    fireEvent.click(await screen.findByRole('option', { name: 'code-reviewer (2)' }));
    await vi.waitFor(() => expect(new URLSearchParams(window.location.search).get('subject')).toBe('code-reviewer'));
    expect(rows()).toEqual(['2026-12-20-rerun.md', '2026-12-19-round-1.md']);
  });

  it('says when a filter matches nothing, and clears it', async () => {
    connect();
    state.experiments = { status: 'ready', list: list([record('2026-12-20-a.md', { subjects: ['lead'] })]), readAtMs: READ_AT };
    window.history.replaceState(null, '', '/ko/architecture/?view=experiments&subject=nobody');
    await mount();
    const none = screen.getByTestId('harness-experiments-filter-none');
    expect(none).toHaveTextContent('시험 대상이 nobody인 실험이 없어요.');
    fireEvent.click(within(none).getByRole('button'));
    await vi.waitFor(() => expect(new URLSearchParams(window.location.search).get('subject')).toBeNull());
    expect(screen.getAllByTestId('harness-experiments-row')).toHaveLength(1);
  });

  it('shows numbers as written, quotes a Follow-up and names a target that was not read', async () => {
    connect();
    state.experiments = {
      status: 'ready',
      list: list([
        record('2026-12-19-round-1.md', {
          verdict: { kind: 'unknown', value: 'promising' },
          metrics: [
            { name: 'ratio_vs_single', written: '18.80', number: true },
            { name: 'samples', written: '', number: false },
          ],
          links: ['https://example.com/pull/1', 'docs/specs/x.md'],
          followedUp: '2026-12-20',
          cites: ['2026-12-18-older.md'],
        }),
        record('2026-12-18-older.md', { citedBy: ['2026-12-19-round-1.md'] }),
      ]),
      readAtMs: READ_AT,
    };
    const line = 'Follow-up (2026-12-20): rescored [round 2](2026-12-20-round-2.md).';
    readExperimentText.mockImplementation((file) =>
      Promise.resolve({ file, text: `# ${file}\n\n${line}\n`, bytes: 0, followUps: [{ date: '2026-12-20', line, target: '2026-12-20-round-2.md' }] }),
    );
    window.history.replaceState(null, '', '/ko/architecture/?view=experiments');
    await mount();
    const detail = screen.getByTestId('harness-experiments-detail');
    expect(screen.getByTestId('harness-experiments-verdict')).toHaveTextContent('판정 없음 (파일에는 promising)');
    const metrics = within(detail).getByTestId('harness-experiments-metrics');
    expect(metrics).toHaveTextContent('18.80');
    expect(metrics.querySelector('[data-number="false"]')).toHaveTextContent(koMessages.harnessExperiments.detail.metricNotNumber);
    expect(within(detail).getByRole('link', { name: 'https://example.com/pull/1' })).toHaveAttribute('href', 'https://example.com/pull/1');
    expect(within(detail).queryByRole('link', { name: 'docs/specs/x.md' })).toBeNull();
    expect(await within(detail).findByTestId('harness-experiments-follow-up')).toHaveTextContent(line);
    expect(within(detail).getByTestId('harness-experiments-follow-up-missing')).toHaveTextContent('2026-12-20-round-2.md');
    expect(within(detail).queryByRole('button', { name: /에이전트/ })).toBeNull();

    fireEvent.click(within(detail).getByTestId('harness-experiments-cite'));
    expect(screen.getByTestId('harness-experiments-detail')).toHaveAttribute('data-file', '2026-12-18-older.md');
    expect(screen.getByTestId('harness-experiments-cited-by')).toHaveTextContent('2026-12-19-round-1.md');
  });

  it('shows eight numbers with Show all for the rest, and the filtered subject first in each row', async () => {
    connect();
    const metrics = Array.from({ length: 11 }, (_, index) => ({ name: `m${index + 1}`, written: String(index + 1), number: true }));
    state.experiments = {
      status: 'ready',
      list: list([record('2026-12-20-a.md', { subjects: ['lead', 'implementer', 'qa-tester', 'code-reviewer'], metrics })]),
      readAtMs: READ_AT,
    };
    window.history.replaceState(null, '', '/ko/architecture/?view=experiments&subject=code-reviewer');
    await mount();
    expect(screen.getByTestId('harness-experiments-row')).toHaveTextContent('code-reviewer, lead, implementer 외 1개');
    const numbers = screen.getByTestId('harness-experiments-metrics');
    expect(numbers.querySelectorAll('dt')).toHaveLength(8);
    const toggle = within(numbers).getByTestId('harness-experiments-metrics-toggle');
    expect(toggle).toHaveTextContent(koMessages.harness.checks.showAll.replace('{count}', '11'));
    fireEvent.click(toggle);
    expect(numbers.querySelectorAll('dt')).toHaveLength(11);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('says on one quiet line when the selected file\'s text could not be read', async () => {
    connect();
    state.experiments = { status: 'ready', list: list([record('2026-12-20-a.md')]), readAtMs: READ_AT };
    readExperimentText.mockImplementation(() => Promise.reject(new Error('harness-read-failed')));
    window.history.replaceState(null, '', '/ko/architecture/?view=experiments');
    await mount();
    expect(await screen.findByTestId('harness-experiments-text-failed')).toHaveTextContent(
      `docs/experiments/2026-12-20-a.md (${koMessages.harness.skipped.reason.unreadable})`,
    );
  });

  it('keeps the earlier list under the failure, and shows a fresh one once reading works again', async () => {
    connect();
    const earlier = list([record('2026-12-19-a.md')]);
    state.experiments = { status: 'ready', list: earlier, readAtMs: READ_AT };
    window.history.replaceState(null, '', '/ko/architecture/?view=experiments');
    await mount();
    expect(screen.getAllByTestId('harness-experiments-row')).toHaveLength(1);

    state.experiments = { status: 'failed', code: null, reason: 'Permission denied (os error 13)', held: { list: earlier, readAtMs: READ_AT } };
    fireEvent.click(screen.getByTestId('harness-overview-retry'));
    expect(await screen.findByTestId('harness-experiments-error-kept')).toHaveTextContent('Permission denied (os error 13)');
    expect(screen.getAllByTestId('harness-experiments-row')).toHaveLength(1);

    state.experiments = { status: 'ready', list: list([record('2026-12-20-b.md'), record('2026-12-19-a.md')]), readAtMs: READ_AT + 60_000 };
    fireEvent.click(screen.getByTestId('harness-overview-retry'));
    expect(await screen.findAllByTestId('harness-experiments-row')).toHaveLength(2);
    expect(screen.queryByTestId('harness-experiments-error-kept')).toBeNull();
  });

  it('names a first read that failed and offers reading it again', async () => {
    connect();
    state.experiments = { status: 'failed', code: null, reason: 'Permission denied (os error 13)', held: null };
    window.history.replaceState(null, '', '/ko/architecture/?view=experiments');
    await mount();
    const failed = screen.getByTestId('harness-experiments-failed');
    expect(failed).toHaveTextContent('Permission denied (os error 13)');
    const before = state.reloadNonce;
    fireEvent.click(within(failed).getByTestId('harness-experiments-retry'));
    expect(state.reloadNonce).toBe(before + 1);
  });
});

describe('the versions of the rules', () => {
  const said = koMessages.ruleVersions;
  const tabIds = () => screen.getAllByRole('tab').map(({ id }) => id);
  const connect = (rules: SavedRules | null | undefined, view: string) => {
    state.app = true;
    state.report = { status: 'ready', sourceRoot: '/repo', report: fakeReport() };
    saved.rules = rules;
    saved.whyUnread = null;
    window.history.replaceState(null, '', `/ko/architecture/?view=${view}`);
  };

  it('has no tab before anything is saved, and Context offers the first save', async () => {
    connect({ ...twoVersions, versions: [], next: 1 }, 'context');
    await mount();
    expect(saved.project).toBe('/repo');
    expect(tabIds()).not.toContain('harness-tab-versions');
    expect(screen.getByTestId('harness-rules-save')).toHaveTextContent('규칙 v1 저장');
  });

  it('saves the rules of the project a map stands in, where no code folder is connected', async () => {
    connect({ ...twoVersions, versions: [], next: 1 }, 'context');
    state.vaultPath = '/repo/atlas';
    state.report = { status: 'ready', sourceRoot: '', report: fakeReport() };
    await mount();
    expect(saved.project).toBe('/repo/atlas');
    expect(screen.getByTestId('harness-rules-save')).toBeVisible();
  });

  it('says why the versions cannot be read in the place of the save', async () => {
    connect(null, 'context');
    saved.whyUnread = 'damaged';
    await mount();
    expect(screen.getByTestId('harness-rules-unread')).toHaveTextContent(said.listNotRead.damaged);
    expect(screen.queryByTestId('harness-rules-save')).toBeNull();
  });

  it('stands last once a version is saved', async () => {
    connect(twoVersions, 'versions');
    await mount();
    expect(tabIds().at(-1)).toBe('harness-tab-versions');
    expect(screen.getByText(said.onlyHere, { exact: false })).toBeVisible();
  });

  it('saves changed rules where the versions are, without saying there is only one', async () => {
    connect({ ...twoVersions, versions: twoVersions.versions.slice(0, 1), folder: { kind: 'new' } }, 'versions');
    await mount();
    expect(screen.getByTestId('harness-rules-save')).toBeEnabled();
    expect(screen.queryByText(said.onlyOne.replace('{number}', String(twoVersions.versions[0]!.number)))).toBeNull();
  });

  it('answers its address with Start here where no version is left', async () => {
    connect({ ...twoVersions, versions: [] }, 'versions');
    await mount();
    expect(screen.getByTestId('harness-start')).toBeInTheDocument();
  });
});
