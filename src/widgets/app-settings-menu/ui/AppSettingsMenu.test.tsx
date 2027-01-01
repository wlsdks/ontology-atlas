import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { TooltipProvider } from '@/shared/ui/hints/tooltip';
import { waitFor } from '@/tests/helpers/wait-for';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestSettingsOpen, requestSurfacesClose } from '@/shared/lib/keyboard/surface-requests';
import { readMapView, writeMapView } from '@/shared/lib/preferences/map-view-preferences';
import { Dialog } from '@/shared/ui/surfaces/dialog';
import { AppSettingsMenu } from './AppSettingsMenu';

/**
 * jsdom never reports a box change, so the trigger's observer is replaced by one the test fires:
 * the moment layout would tell the menu its trigger changed size or came on screen.
 */
const triggerWatchers = vi.hoisted(() => ({ callbacks: new Set<() => void>() }));

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
        triggerWatchers.callbacks.add(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {
        triggerWatchers.callbacks.delete(this.callback);
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  triggerWatchers.callbacks.clear();
});

function reportTriggerLayout() {
  act(() => {
    for (const callback of [...triggerWatchers.callbacks]) callback();
  });
}

const lateGroup = vi.hoisted(() => ({ arrive: () => undefined as void }));
vi.mock('@/features/listed', async (importOriginal) => {
  const { lazy } = await import('react');
  const group = lazy(() => new Promise<{ default: () => ReactNode }>((resolve) => {
    lateGroup.arrive = () => resolve({ default: () => <button type="button" data-setting-id="late.row">late row</button> });
  }));
  const { FEATURES } = await importOriginal<typeof import('@/features/listed')>();
  return { FEATURES: [...FEATURES, { id: 'late', settings: { section: 'about', rows: [{ id: 'late.row', labelKey: 'late.row' }], group } }] };
});

const replay = vi.hoisted(() => ({ asked: vi.fn() }));
vi.mock('@/shared/lib/map-canvas/growth-replay-request', () => ({ requestGrowthReplay: replay.asked }));

const mocks = vi.hoisted(() => ({
  vaultRootPath: null as string | null,
  vaultStatus: 'idle' as string,
  vaultErrorCode: null as string | null,
  vaultErrorMessage: null as string | null,
  vaultHandleName: null as string | null,
  revealInFinder: vi.fn(async (..._args: unknown[]) => undefined),
  copyPath: vi.fn(),
  locale: 'en',
  rememberRouteFocusIntent: vi.fn(),
  updatePendingVersion: null as string | null,
  manifest: null as { contents: { conceptCount: number } } | null,
}));

vi.mock('@/features/app-update', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/app-update')>();
  return {
      ...actual,
      useAppUpdateContext: () => null,
      usePendingUpdate: () => ({ pendingVersion: mocks.updatePendingVersion, readyVersion: null }),
    };
  });

  vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => ({
    openTauriVaultInFinder: (...args: unknown[]) => mocks.revealInFinder(...args),
  }));
  vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
    getTauriVaultRootPath: () => mocks.vaultRootPath,
  }));

  vi.mock('@/shared/lib/clipboard/use-copy-feedback', () => ({
    useCopyFeedback: () => ({ state: 'idle' as const, copy: mocks.copyPath }),
  }));

  vi.mock('@/shared/ui/routing/route-focus-manager', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/shared/ui/routing/route-focus-manager')>()),
    rememberRouteFocusIntent: mocks.rememberRouteFocusIntent,
  }));

  vi.mock('@/features/locale-switch', () => ({
    LocaleSwitch: ({
      onSwitchStart,
    }: {
      onSwitchStart?: (nextLocale: string) => void;
    }) => (
      <button
        type="button"
        data-testid="locale-switch"
        onClick={() => onSwitchStart?.('ko')}
      >
        locale
      </button>
    ),
  }));

  // Rendered without a LocalVaultProvider, so an idle vault is mocked; VaultAgentSetupPanel.test.tsx
  // covers the loaded case.
  vi.mock('@/entities/vault-session/model/use-agent-server', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/entities/vault-session/model/use-agent-server')>()),
    useAgentServer: () => ({
      kind: 'unavailable',
      launch: null,
      binaryPath: null,
      reason: 'The bundled MCP server is only available in the installed app.',
    }),
  }));
  vi.mock('@/entities/vault-session/model/vault-provider/LocalVaultProvider', async (importOriginal) => {
    const readVault = () => ({
      status: mocks.vaultStatus,
      handle: mocks.vaultHandleName ? { name: mocks.vaultHandleName } : null,
      manifest: mocks.manifest,
      agentConfigStatus: null,
      errorMessage: mocks.vaultErrorMessage,
      errorCode: mocks.vaultErrorCode,
      lastLoadedAt: null,
      recentVaults: [],
      open: vi.fn(),
      openRecent: vi.fn(),
      forgetRecent: vi.fn(),
      tellRemovals: vi.fn(async () => ({ removals: [], unlisted: 0, undoLeft: false })),
      close: vi.fn(),
      refresh: vi.fn(),
      requestPermission: vi.fn(),
      ensureAgentConfigs: vi.fn(),
      scaffoldOntology: vi.fn(),
    });
    return {
    ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/LocalVaultProvider')>()),
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});

const routerPush = vi.fn();
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: routerPush }) };
});

vi.mock('use-intl', () => ({
  useTranslations: (namespace: string) =>
    Object.assign((key: string) => `${namespace}.${key}`, { rich: (key: string) => `${namespace}.${key}` }),
  useLocale: () => mocks.locale,
  useFormatter: () => ({ dateTime: () => '', relativeTime: () => '' }),
}));

/** Open the sheet on a section, by clicking the LNB; defaults to the Screen section. */
function openSheet(ui?: ReactNode, section?: string) {
  const view = render(ui ?? <AppSettingsMenu mode="no-folder" />);
  fireEvent.click(screen.getByTestId('app-settings-trigger'));
  if (section && section !== 'screen') fireEvent.click(screen.getByTestId(`app-settings-nav-${section}`));
  return view;
}

/** The workspace link always goes to `/docs/`, where the folder is opened or read; it never offers the app's own download. */
/** The sections come with the first sheet that opens; every test after it reads them at once. */
beforeAll(async () => {
  const { unmount } = render(<AppSettingsMenu mode="local" open />, { wrapper: TooltipProvider });
  await screen.findByTestId('app-settings-pane-head');
  unmount();
});

describe('AppSettingsMenu folder action', () => {
  beforeEach(() => {
    mocks.rememberRouteFocusIntent.mockClear();
  });

  it.each(['no-folder', 'local'] as const)('leads to /docs with a %s window and records the reading-start intent', (mode) => {
    openSheet(<AppSettingsMenu mode={mode} />, 'workspace');
    const link = screen.getByTestId('app-settings-vault-docs-open');
    expect(link).toHaveAttribute('href', '/docs/?focus=main');
    fireEvent.click(link);

    expect(mocks.rememberRouteFocusIntent).toHaveBeenCalledWith('/docs/');
  });
});

describe('AppSettingsMenu pending update sign', () => {
  beforeEach(() => {
    mocks.updatePendingVersion = null;
  });

  it('marks the trigger and names the version only while one is pending', () => {
    const view = render(<AppSettingsMenu mode="no-folder" />);
    const trigger = screen.getByTestId('app-settings-trigger');
    expect(screen.queryByTestId('app-settings-update-badge')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-label', 'nav.settingsMenu.triggerAria');

    mocks.updatePendingVersion = '2.1.0';
    view.rerender(<AppSettingsMenu mode="no-folder" />);
    expect(screen.getByTestId('app-settings-update-badge')).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-label', 'appUpdate.settingsTriggerPending');
  });
});

/** The default screen has no tabs, no empty panels and no long MCP proof text. */
describe('AppSettingsMenu single-sheet recomposition', () => {
  beforeEach(() => {
    mocks.locale = 'en';
    window.sessionStorage.clear();
  });

  it('starts a different section at its first control without replacing the dialog or navigation', () => {
    openSheet();
    const dialog = screen.getByRole('dialog');
    const nav = screen.getByTestId('app-settings-nav');
    const screenPane = screen.getByTestId('app-settings-pane-screen');
    screenPane.scrollTop = 180;
    fireEvent.click(screen.getByTestId('app-settings-nav-screen'));
    expect(screenPane.scrollTop).toBe(180);

    const destination = screen.getByTestId('app-settings-nav-notify');
    destination.focus();
    fireEvent.click(destination);
    expect(screen.getByTestId('app-settings-pane-notify').scrollTop).toBe(0);
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(screen.getByTestId('app-settings-nav')).toBe(nav);
    expect(destination).toHaveFocus();
  });

  it('explains a folder failure by its code, never with the raw exception text', () => {
    const raw =
      'A requested file or directory could not be found at the time an operation was processed.';
    for (const [code, key] of [
      ['path-missing', 'settingsFolder.folderErrorPathMissing'],
      ['permission-denied', 'settingsFolder.folderErrorPermissionDenied'],
      ['root-rejected', 'settingsFolder.folderErrorRootRejected'],
      ['newer-grants', 'settingsFolder.folderErrorNewerGrants'],
      ['access-failed', 'settingsFolder.folderErrorFallback'],
    ] as const) {
      mocks.vaultStatus = 'error';
      mocks.vaultErrorCode = code;
      mocks.vaultErrorMessage = raw;
      const view = openSheet(undefined, 'workspace');
      const row = screen.getByTestId('app-settings-workspace-folder');
      expect(row, code).toHaveTextContent(key);
      expect(row.textContent, code).not.toContain(raw);
      view.unmount();
    }
    mocks.vaultStatus = 'idle';
    mocks.vaultErrorCode = null;
    mocks.vaultErrorMessage = null;
  });

  it('shows the workspace folder row with a direct open action when no vault is loaded', () => {
    openSheet(undefined, 'workspace');
    expect(screen.getByTestId('app-settings-workspace-folder')).toBeInTheDocument();
    expect(
      screen.getByText('settingsFolder.folderEmpty'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('app-settings-open-folder')).toHaveTextContent(
      'settingsFolder.folderOpen',
    );
  });

  it('keeps doors out of the left list and draws them in the Agents pane', () => {
    openSheet();
    expect(screen.queryByTestId('app-settings-door-coding-tools')).toBeNull();
    fireEvent.click(screen.getByTestId('app-settings-nav-agents'));
    routerPush.mockClear();
    fireEvent.click(screen.getByTestId('app-settings-door-coding-tools'));
    expect(routerPush).toHaveBeenCalledTimes(1);
    expect(String(routerPush.mock.calls[0][0])).toContain('/agents/');
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
  });

  it('points at Agent setup › Models instead of drawing a key pane', () => {
    openSheet(undefined, 'agents');
    expect(screen.queryByTestId('ai-connection-view')).toBeNull();
    const row = screen.getByTestId('app-settings-door-models');
    expect(row).toHaveTextContent('settingsAgents.modelsLabel');
    routerPush.mockClear();
    fireEvent.click(row);
    expect(routerPush).toHaveBeenCalledTimes(1);
    expect(String(routerPush.mock.calls[0][0])).toContain('/agents/?tab=models');
  });

  // A scrim and `aria-modal` must agree: either one without the other misleads assistive technology.
  it('has a scrim that agrees with aria-modal', () => {
    openSheet();
    const overlay = screen.getByTestId('app-settings-overlay');
    const panel = screen.getByTestId('app-settings-popover');

    // What is behind really does darken — which is what makes the blocking claim true.
    expect(overlay.className).toContain('backdrop-strong');
    // The dim must receive pointer events for the outside to be genuinely blocked.
    // With `pointer-events-none` the screen is merely dark and clicks pass through,
    // so what is seen and what happens disagree.
    expect(overlay.className).not.toContain('pointer-events-none');
    expect(panel).toHaveAttribute('aria-modal', 'true');
    expect(panel).toHaveAttribute('role', 'dialog');
    // Both are drawn by the opening press itself and enter together.
    expect(overlay.className).toContain('app-settings-scrim-in');
    expect(panel.className).toContain('app-settings-panel-in');
  });

  /** Modal means focus stays inside — Tab escaping behind the dim makes the blocking half-real. */
  it('traps Tab inside the modal', async () => {
    openSheet(undefined, 'workspace');
    const panel = screen.getByTestId('app-settings-popover');
    // The last focusable differs per section, so **the end of DOM order** is picked
    // each time — pinning a named control would break this test falsely whenever a
    // section's composition changes.
    const focusables = panel.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    const last = focusables[focusables.length - 1];

    await waitFor(() => expect(panel).toHaveFocus());
    last.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    // With the trap alive, focus does not stay on the last item but wraps forward.
    expect(last).not.toHaveFocus();
  });

  /*
   * WebKit does not focus the clicked `<summary>`, so the sheet must take focus itself or
   * Escape and the Tab trap start from `<body>`.
   */
  it('opened by the mouse, focus lands in the panel; Escape there closes and returns it to the gear', async () => {
    openSheet();
    const trigger = screen.getByTestId('app-settings-trigger');
    const panel = screen.getByTestId('app-settings-popover');
    await waitFor(() => expect(panel).toHaveFocus());

    fireEvent.keyDown(document.activeElement ?? panel, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  // A closed sheet owns no Escape, so the page's own dismissal order still hears it.
  it('with the sheet closed, Escape on the gear reaches the page', async () => {
    const pageEscape = vi.fn();
    render(
      <div onKeyDown={(event) => event.key === 'Escape' && !event.defaultPrevented && pageEscape()}>
        <AppSettingsMenu mode="no-folder" />
      </div>,
    );
    const trigger = screen.getByTestId('app-settings-trigger');
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(pageEscape).toHaveBeenCalledTimes(1);

    // Open, the sheet still takes the key for itself: one Escape, one surface.
    fireEvent.click(trigger);
    const panel = screen.getByTestId('app-settings-popover');
    await waitFor(() => expect(panel).toHaveFocus());
    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(pageEscape).toHaveBeenCalledTimes(1);
  });

  /* A click on the dim beside the panel closes the sheet, as it does for every `<Dialog>`. */
  it('a click on the dim outside the panel closes the sheet and returns focus to the gear', async () => {
    openSheet();
    const trigger = screen.getByTestId('app-settings-trigger');
    const overlay = screen.getByTestId('app-settings-overlay');

    // The press itself does not move focus out of the panel.
    expect(fireEvent.mouseDown(overlay)).toBe(false);
    fireEvent.mouseUp(overlay);
    fireEvent.click(overlay);

    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('a click inside the panel, or a drag from it released over the dim, keeps the sheet open', () => {
    openSheet();
    const trigger = screen.getByTestId('app-settings-trigger');
    const overlay = screen.getByTestId('app-settings-overlay');
    const panel = screen.getByTestId('app-settings-popover');

    fireEvent.mouseDown(panel);
    fireEvent.click(panel);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    // Down in the panel, up over the dim: the browser dispatches the click on their common
    // ancestor, the scrim.
    fireEvent.mouseDown(panel);
    fireEvent.mouseUp(overlay);
    fireEvent.click(overlay);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  /* A pane's dialog (Clear all concepts, the meaning-search model) portals to body above the sheet. */
  it("a press on a pane's own dialog, its scrim or a notice's Undo keeps the sheet open; a press elsewhere closes it", async () => {
    openSheet(
      <>
        <AppSettingsMenu mode="no-folder" />
        <Dialog open onClose={() => {}} aria-label="Pane dialog" testId="pane-dialog">
          <button type="button">Cancel</button>
        </Dialog>
        <div data-sonner-toast><button type="button">Undo</button></div>
      </>,
    );
    const trigger = screen.getByTestId('app-settings-trigger');
    const dialog = await screen.findByTestId('pane-dialog');

    fireEvent.mouseDown(dialog);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.mouseDown(dialog.parentElement!);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.mouseDown(screen.getByText('Undo'));
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    fireEvent.mouseDown(document.body);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  // The guide's autostart guard reads this marker, or a guide would open over settings.
  it('marks the settings dialog for the guide guard', () => {
    openSheet();
    expect(screen.getByTestId('app-settings-popover')).toHaveAttribute(
      'data-surface-role',
      'settings-dock',
    );
  });

  /*
   * A language switch reopens the sheet on the same pane. jsdom lays nothing out, so every
   * element's offsetParent is null; these cases mark the triggers as rendered.
   */
  const renderedTriggers = () =>
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);

  it('reopens the sheet on the same pane after a locale navigation remount', async () => {
    const spy = renderedTriggers();
    const first = render(<AppSettingsMenu mode="no-folder" />);
    fireEvent.click(screen.getByTestId('app-settings-trigger'));
    fireEvent.click(screen.getByTestId('app-settings-nav-map'));
    fireEvent.click(screen.getByTestId('app-settings-nav-screen'));
    fireEvent.click(screen.getByTestId('locale-switch'));
    first.unmount();

    mocks.locale = 'ko';
    render(<AppSettingsMenu mode="no-folder" />);
    reportTriggerLayout();

    await waitFor(() => {
      expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'true');
    });
    expect(screen.getByTestId('app-settings-pane-screen')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('stays closed when it is closed before the new language arrives', () => {
    const spy = renderedTriggers();
    const first = render(<AppSettingsMenu mode="no-folder" />);
    fireEvent.click(screen.getByTestId('app-settings-trigger'));
    fireEvent.click(screen.getByTestId('locale-switch'));
    fireEvent.keyDown(screen.getByTestId('app-settings-popover'), { key: 'Escape' });
    first.unmount();

    mocks.locale = 'ko';
    render(<AppSettingsMenu mode="no-folder" />);
    reportTriggerLayout();
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
    spy.mockRestore();
  });

  it('restores the exact responsive trigger variant when two settings entries remount', async () => {
    const spy = renderedTriggers();
    const first = render(
      <AppSettingsMenu mode="no-folder" triggerVariant="chrome-tile" />,
    );
    fireEvent.click(screen.getByTestId('app-settings-trigger'));
    fireEvent.click(screen.getByTestId('locale-switch'));
    first.unmount();

    mocks.locale = 'ko';
    render(
      <TooltipProvider>
        <AppSettingsMenu mode="no-folder" triggerVariant="rail-tile" />
        <AppSettingsMenu mode="no-folder" triggerVariant="chrome-tile" />
      </TooltipProvider>,
    );
    reportTriggerLayout();
    const triggers = screen.getAllByTestId('app-settings-trigger');
    const railTrigger = triggers.find(
      (trigger) => trigger.getAttribute('data-trigger-variant') === 'rail-tile',
    );
    const chromeTrigger = triggers.find(
      (trigger) => trigger.getAttribute('data-trigger-variant') === 'chrome-tile',
    );

    await waitFor(() => expect(chromeTrigger).toHaveAttribute('aria-expanded', 'true'));
    expect(railTrigger).toHaveAttribute('aria-expanded', 'false');
    spy.mockRestore();
  });

  it('a hidden instance does not take the locale intent from the visible one', async () => {
    const first = render(<AppSettingsMenu mode="no-folder" triggerVariant="chrome-tile" />);
    fireEvent.click(screen.getByTestId('app-settings-trigger'));
    fireEvent.click(screen.getByTestId('locale-switch'));
    first.unmount();

    mocks.locale = 'ko';
    // jsdom: offsetParent is null, so this instance counts as not on screen.
    render(<AppSettingsMenu mode="no-folder" triggerVariant="chrome-tile" />);
    reportTriggerLayout();
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
    expect(window.sessionStorage.getItem('ontology-atlas:settings-locale-focus')).not.toBeNull();
    window.sessionStorage.clear();
  });
});

describe('AppSettingsMenu screenControls injection', () => {
  it('draws view mode on every screen and INDEX default only where the map injects it', () => {
    openSheet();
    expect(screen.getByTestId('app-settings-view-mode')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('app-settings-nav-map'));
    expect(screen.queryByTestId('app-settings-index-default')).not.toBeInTheDocument();
  });

  it('reports the INDEX choice to the map', () => {
    const onIndexCollapsedChange = vi.fn();
    openSheet(
      <AppSettingsMenu mode="no-folder" screenControls={{ indexCollapsed: false, onIndexCollapsedChange }} />,
      'map',
    );
    fireEvent.click(screen.getByRole('radio', { name: 'nav.settingsMenu.indexDefaultCollapsed' }));
    expect(onIndexCollapsedChange).toHaveBeenCalledWith(true);
  });
});

/** `open`/`onOpenChange` make the sheet controlled, so ⌘K never stacks over it; omitted, it manages itself. */
describe('AppSettingsMenu controlled open', () => {
  beforeEach(() => {
  });

  it('renders open when the controlled `open` prop is true, without needing a trigger click', () => {
    render(<AppSettingsMenu mode="no-folder" open onOpenChange={() => {}} />);
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('app-settings-popover')).toBeInTheDocument();
  });

  it('clicking the trigger reports the toggle via onOpenChange instead of managing its own state', () => {
    const onOpenChange = vi.fn();
    render(<AppSettingsMenu mode="no-folder" open={false} onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByTestId('app-settings-trigger'));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    // controlled — the prop the test passed in never changed, so the component
    // still reports itself closed until the caller re-renders it open.
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
  });

  it('⌘K while controlled-open reports close via onOpenChange (Guardian B2 — palette wins, settings demotes)', () => {
    const onOpenChange = vi.fn();
    render(<AppSettingsMenu mode="no-folder" open onOpenChange={onOpenChange} />);
    fireEvent.keyDown(screen.getByTestId('app-settings-popover'), {
      key: 'k',
      metaKey: true,
      bubbles: true,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('the close button reports close via onOpenChange when controlled', () => {
    const onOpenChange = vi.fn();
    render(<AppSettingsMenu mode="no-folder" open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByLabelText('nav.settingsMenu.closeLabel'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('Escape reports the close via onOpenChange when controlled', () => {
    const onOpenChange = vi.fn();
    render(<AppSettingsMenu mode="no-folder" open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByTestId('app-settings-nav-workspace'));
    expect(screen.getByTestId('app-settings-pane-workspace')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId('app-settings-popover'), {
      key: 'Escape',
      bubbles: true,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  /** Every pane opens with one head — the section's name and the sentence saying what it decides. */
  it('opens each pane with its own head', () => {
    render(<AppSettingsMenu mode="no-folder" open onOpenChange={vi.fn()} />);
    const screenHead = screen.getByTestId('app-settings-pane-head');
    expect(screenHead).toHaveTextContent('nav.settingsMenu.section.screen');
    expect(screenHead).toHaveTextContent('nav.settingsMenu.sectionPurpose.screen');
    fireEvent.click(screen.getByTestId('app-settings-nav-workspace'));
    const workspaceHead = screen.getByTestId('app-settings-pane-head');
    expect(workspaceHead.querySelector('h3')).toHaveTextContent('nav.settingsMenu.section.workspace');
    expect(workspaceHead).toHaveTextContent('nav.settingsMenu.sectionPurpose.workspace');
  });
});

describe('AppSettingsMenu appearance pickers', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  /** Clicks the LNB item, so broken wiring fails the tests below first. */
  const openSection = (section: string) => {
    openSheet();
    fireEvent.click(screen.getByTestId(`app-settings-nav-${section}`));
  };

  it('groups the left list by where each value lives', () => {
    openSheet();
    const groups = ['computer', 'folder', 'app'].map((scope) =>
      screen.getByTestId(`app-settings-nav-group-${scope}`),
    );
    expect(groups.map((group) => group.querySelectorAll('button').length)).toEqual([6, 1, 1]);
    for (const [index, scope] of ['computer', 'folder', 'app'].entries()) {
      expect(groups[index]!.querySelector('p')).toHaveTextContent(`nav.settingsMenu.scope.${scope}`);
    }
    for (const item of ['screen', 'agents', 'notify', 'map', 'shortcuts', 'privacy', 'workspace', 'about']) {
      const svgs = screen.getByTestId(`app-settings-nav-${item}`).querySelectorAll('svg');
      expect(svgs.length, `the ${item} item needs one icon`).toBe(1);
    }
    expect(screen.getByTestId('app-settings-nav').querySelectorAll('[data-testid^="app-settings-door-"]')).toHaveLength(0);
  });

  // Pinned both ways, so a control in both sections fails too.
  it('places notification controls in Notifications, not Screen', () => {
    const NOTIFY_CONTROLS = [
      'app-settings-agent-status',
      'app-settings-agent-notifications',
      'app-settings-agent-notification-kinds',
    ];
    openSheet();

    // There are none at all on the first screen (the 「Screen」 section).
    expect(screen.getByTestId('app-settings-pane-screen')).toBeInTheDocument();
    for (const testId of NOTIFY_CONTROLS) {
      expect(
        screen.queryByTestId(testId),
        `${testId} must not stay in the Screen section`,
      ).toBeNull();
    }

    fireEvent.click(screen.getByTestId('app-settings-nav-notify'));
    expect(screen.getByTestId('app-settings-pane-notify')).toBeInTheDocument();
    for (const testId of NOTIFY_CONTROLS) {
      expect(screen.getByTestId(testId), `${testId} must be in the Notifications section`).toBeInTheDocument();
    }
  });

  it('opens on the Screen section without rendering other sections', () => {
    openSheet();
    expect(screen.getByTestId('app-settings-pane-screen')).toBeInTheDocument();
    expect(screen.queryByTestId('app-settings-walked-path')).toBeNull();
  });

  it('turns the walked path off and on with one switch', () => {
    openSection('map');
    const [on, off] = within(screen.getByTestId('app-settings-walked-path-switch')).getAllByRole('radio');
    expect(on).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(off!);
    expect(off).toHaveAttribute('aria-checked', 'true');
    expect(window.localStorage.getItem('ontology-atlas:walked-path:v1')).toBe('off');
  });
});

describe('AppSettingsMenu vault absolute path', () => {
  beforeEach(() => {
    mocks.vaultRootPath = null;
    mocks.vaultStatus = 'idle';
    mocks.vaultHandleName = null;
    mocks.revealInFinder.mockClear();
    mocks.copyPath.mockClear();
  });

  it('omits the path row on the web, where there is no path', () => {
    mocks.vaultStatus = 'loaded';
    mocks.vaultHandleName = 'my-vault';
    openSheet(undefined, 'workspace');
    expect(screen.getByTestId('app-settings-vault-docs')).toBeInTheDocument();

    expect(screen.queryByTestId('app-settings-vault-path')).not.toBeInTheDocument();
  });

  it('shows the absolute path with copy and reveal-in-Finder on desktop', () => {
    mocks.vaultStatus = 'loaded';
    mocks.vaultHandleName = 'my-vault';
    mocks.vaultRootPath = '/Users/me/Team Vault/docs/ontology';
    openSheet(undefined, 'workspace');

    const row = screen.getByTestId('app-settings-vault-path');
    expect(row).toHaveTextContent('/Users/me/Team Vault/docs/ontology');

    fireEvent.click(screen.getByTestId('app-settings-copy-vault-path'));
    expect(mocks.copyPath).toHaveBeenCalledWith('/Users/me/Team Vault/docs/ontology');

    fireEvent.click(screen.getByTestId('app-settings-reveal-vault-path'));
    expect(mocks.revealInFinder).toHaveBeenCalledWith('/Users/me/Team Vault/docs/ontology');
  });

  it('omits the path row when no vault is open', () => {
    mocks.vaultRootPath = '/Users/me/stale';
    openSheet(undefined, 'workspace');
    expect(screen.getByTestId('app-settings-vault-docs')).toBeInTheDocument();

    expect(screen.queryByTestId('app-settings-vault-path')).not.toBeInTheDocument();
  });
});

describe('AppSettingsMenu search and requests', () => {
  beforeEach(() => {
    mocks.locale = 'en';
    window.sessionStorage.clear();
    routerPush.mockClear();
  });

  const type = (value: string) =>
    fireEvent.change(screen.getByTestId('app-settings-search'), { target: { value } });

  it('replaces the pane with results and leaves for a door result in one press', () => {
    openSheet();
    type('settingsAgents.modelsLabel');
    expect(screen.getByTestId('app-settings-pane-search')).toBeInTheDocument();
    expect(screen.queryByTestId('app-settings-pane-head')).toBeNull();
    fireEvent.keyDown(screen.getByTestId('app-settings-search'), { key: 'Enter' });
    expect(String(routerPush.mock.calls[0][0])).toContain('/agents/?tab=models');
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens a setting result on its pane and focuses its control', async () => {
    openSheet();
    type('settingsGathered.mapView.viewLabel');
    fireEvent.keyDown(screen.getByTestId('app-settings-search'), { key: 'Enter' });
    expect(screen.getByTestId('app-settings-pane-map')).toBeInTheDocument();
    await waitFor(() =>
      expect(document.activeElement?.closest('[data-setting-id="map-view"]')).not.toBeNull(),
    );
  });

  it('leaves Hex relief out of search while Flat is the view, and lists it once Hex is', () => {
    window.localStorage.removeItem('atlas.appearance.hex-board');
    window.localStorage.removeItem('atlas.appearance.view3d');
    openSheet();
    type('settingsGathered.mapView.reliefLabel');
    expect(screen.getByTestId('app-settings-pane-search').querySelector('[data-setting-result="hex-relief"]')).toBeNull();
    act(() => writeMapView('hex'));
    expect(screen.getByTestId('app-settings-pane-search').querySelector('[data-setting-result="hex-relief"]')).not.toBeNull();
    act(() => writeMapView('flat'));
  });

  it('clears the query on Escape before the sheet closes', () => {
    openSheet();
    type('map');
    fireEvent.keyDown(screen.getByTestId('app-settings-search'), { key: 'Escape' });
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('app-settings-pane-screen')).toBeInTheDocument();
  });

  it('focuses search on ⌘, while the sheet is open', () => {
    openSheet();
    fireEvent.keyDown(screen.getByTestId('app-settings-popover'), { key: ',', metaKey: true });
    expect(screen.getByTestId('app-settings-search')).toHaveFocus();
  });

  it('opens only a visible instance on a settings request', () => {
    render(<AppSettingsMenu mode="no-folder" />);
    act(() => {
      expect(requestSettingsOpen()).toBe(false);
    });
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
    const spy = vi
      .spyOn(HTMLElement.prototype, 'offsetParent', 'get')
      .mockImplementation(() => document.body);
    act(() => {
      expect(requestSettingsOpen()).toBe(true);
    });
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'true');
    spy.mockRestore();
  });

  it('opened by a key over a field, gives the keyboard back to that field, and the next time to the gear', async () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
    render(
      <>
        <textarea aria-label="message" />
        <AppSettingsMenu mode="no-folder" />
      </>,
    );
    const field = screen.getByRole('textbox', { name: 'message' });
    const trigger = screen.getByTestId('app-settings-trigger');
    const closesOnto = async (place: HTMLElement) => {
      await waitFor(() => expect(screen.getByTestId('app-settings-popover')).toHaveFocus());
      fireEvent.keyDown(screen.getByTestId('app-settings-popover'), { key: 'Escape' });
      await waitFor(() => expect(place).toHaveFocus());
    };
    field.focus();
    act(() => void requestSettingsOpen());
    await closesOnto(field);
    fireEvent.click(trigger);
    await closesOnto(trigger);
    spy.mockRestore();
  });

  it('closes when an arrival from outside asks for the screen', () => {
    openSheet();
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'true');
    act(() => requestSurfacesClose());
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
  });

  it.each([
    ['background', 'map'],
    ['workshop', 'privacy'],
    ['library', 'agents'],
    ['advanced', 'about'],
  ])('reopens the retired pane %s on %s', async (retired, pane) => {
    window.sessionStorage.setItem(
      'ontology-atlas:settings-locale-focus',
      JSON.stringify({ locale: 'en', triggerVariant: 'header-pill', section: retired, createdAt: Date.now() }),
    );
    const spy = vi
      .spyOn(HTMLElement.prototype, 'offsetParent', 'get')
      .mockImplementation(() => document.body);
    render(<AppSettingsMenu mode="no-folder" />);
    reportTriggerLayout();
    await waitFor(() => expect(screen.getByTestId(`app-settings-pane-${pane}`)).toBeInTheDocument());
    spy.mockRestore();
  });

  it('waits for a trigger that mounts hidden, then reopens the sheet on the same pane', async () => {
    window.sessionStorage.setItem(
      'ontology-atlas:settings-locale-focus',
      JSON.stringify({ locale: 'en', triggerVariant: 'header-pill', section: 'agents', createdAt: Date.now() }),
    );
    render(<AppSettingsMenu mode="no-folder" />);
    reportTriggerLayout();
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
    expect(window.sessionStorage.getItem('ontology-atlas:settings-locale-focus')).not.toBeNull();

    const spy = vi
      .spyOn(HTMLElement.prototype, 'offsetParent', 'get')
      .mockImplementation(() => document.body);
    reportTriggerLayout();
    await waitFor(() => expect(screen.getByTestId('app-settings-pane-agents')).toBeInTheDocument());
    expect(window.sessionStorage.getItem('ontology-atlas:settings-locale-focus')).toBeNull();
    spy.mockRestore();
  });
});

describe('AppSettingsMenu changed settings and deep links', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('changes the field count, the heading count and the rows in the same commit as a row reset', () => {
    window.localStorage.setItem('atlas.appearance.text-size', 'larger');
    window.localStorage.setItem('atlas.appearance.map-drag-speed', '2');
    openSheet();
    fireEvent.click(screen.getByTestId('app-settings-changed-only'));
    const counts = () => [
      screen.getByTestId('app-settings-changed-only-count').textContent,
      screen.getByTestId('app-settings-changed-count').textContent,
      String(document.querySelectorAll('[data-setting-result]').length),
    ];
    expect(counts()).toEqual(['2', '2', '2']);

    fireEvent.click(screen.getByTestId('app-settings-changed-reset-pan-speed'));
    expect(counts()).toEqual(['1', '1', '1']);

    fireEvent.click(screen.getByTestId('app-settings-changed-reset-type-size'));
    expect(counts()).toEqual(['0', '0', '0']);
    expect(screen.getByTestId('app-settings-changed-empty')).toHaveTextContent('settingsSheet.changedEmpty');
    expect(screen.queryByTestId('app-settings-reset-all')).toBeNull();
  });

  it('counts no changed setting in the field while none is changed', () => {
    openSheet();
    expect(screen.queryByTestId('app-settings-changed-only')).toBeNull();
  });

  it('offers every setting when the words match no changed one', () => {
    window.localStorage.setItem('atlas.appearance.map-drag-speed', '2');
    openSheet();
    fireEvent.click(screen.getByTestId('app-settings-changed-only'));
    fireEvent.change(screen.getByTestId('app-settings-search'), { target: { value: 'settingsScreen.languageLabel' } });
    expect(screen.getByTestId('app-settings-changed-empty')).toHaveTextContent('settingsSheet.changedEmptyQuery');
    fireEvent.click(screen.getByTestId('app-settings-search-all'));
    expect(screen.getByTestId('app-settings-search')).toHaveValue('settingsScreen.languageLabel');
    expect(document.querySelector('[data-setting-result="language"]')).not.toBeNull();
  });

  it('closes, shows Flat and asks the map for the replay from the Map section', () => {
    writeMapView('hex');
    mocks.manifest = { contents: { conceptCount: 3 } };
    openSheet();
    fireEvent.click(screen.getByTestId('app-settings-nav-map'));
    fireEvent.click(screen.getByTestId('app-settings-replay-growth'));
    expect(readMapView()).toBe('flat');
    expect(replay.asked).toHaveBeenCalledTimes(1);
    mocks.manifest = null;
  });

  it('lists changed settings across panes, opens one on its row, and empties after reset all', async () => {
    window.localStorage.setItem('atlas.appearance.text-size', 'larger');
    window.localStorage.setItem('atlas.appearance.map-drag-speed', '2');
    openSheet();
    const toggle = screen.getByTestId('app-settings-changed-only');
    expect(toggle).toHaveTextContent('2');
    fireEvent.click(toggle);
    const results = screen.getByTestId('app-settings-changed-list');
    expect(
      [...results.querySelectorAll('[data-setting-result]')].map((row) => row.getAttribute('data-setting-result')),
    ).toEqual(['type-size', 'pan-speed']);
    // The sections holding them carry a dot in the left list.
    expect(screen.getByTestId('app-settings-nav-changed-screen')).toBeInTheDocument();
    expect(screen.getByTestId('app-settings-nav-changed-map')).toBeInTheDocument();
    expect(screen.queryByTestId('app-settings-nav-changed-notify')).toBeNull();

    fireEvent.click(screen.getByTestId('app-settings-changed-open-pan-speed'));
    expect(screen.getByTestId('app-settings-pane-map')).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() =>
      expect(document.querySelector('[data-setting-id="pan-speed"]')).toHaveAttribute('data-setting-landed'),
    );

    fireEvent.click(toggle);
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId('app-settings-reset-all-action'));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.click(screen.getByTestId('app-settings-reset-all-action'));
    vi.useRealTimers();
    expect(screen.getByTestId('app-settings-changed-empty')).toHaveTextContent('settingsSheet.changedEmpty');
    expect(window.localStorage.getItem('atlas.appearance.text-size')).toBe('default');
    expect(window.localStorage.getItem('atlas.appearance.map-drag-speed')).toBe('1');
  });

  it('leaves what makes an agent ask first to its own reset, and says so', () => {
    window.localStorage.setItem('atlas.agents.askBeforeEveryWrite', 'on');
    openSheet();
    fireEvent.click(screen.getByTestId('app-settings-changed-only'));
    expect(document.querySelector('[data-setting-result="ask-before-every-write"]')).not.toBeNull();
    expect(screen.queryByTestId('app-settings-reset-all-action')).toBeNull();
    expect(screen.getByTestId('app-settings-reset-all')).toHaveTextContent('settingsSheet.resetAllLeaves');
    fireEvent.click(screen.getByTestId('app-settings-changed-reset-ask-before-every-write'));
    expect(screen.getByTestId('app-settings-changed-empty')).toBeInTheDocument();
  });

  it('a request naming a setting opens the sheet on its pane and lands on its row', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
    render(<AppSettingsMenu mode="no-folder" />);
    act(() => {
      expect(requestSettingsOpen({ settingId: 'frame-meter' })).toBe(true);
    });
    expect(screen.getByTestId('app-settings-pane-about')).toBeInTheDocument();
    const row = document.querySelector('[data-setting-id="frame-meter"]');
    await waitFor(() => expect(row).toHaveAttribute('data-setting-landed'));
    expect(row?.contains(document.activeElement)).toBe(true);
  });

  it('lands on the row of a feature whose group was still loading, once it is drawn', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
    render(<AppSettingsMenu mode="no-folder" />);
    act(() => void requestSettingsOpen({ settingId: 'late.row' }));
    expect(screen.getByTestId('app-settings-pane-about')).toBeInTheDocument();
    expect(screen.queryByText('late row')).toBeNull();
    await act(async () => lateGroup.arrive());
    expect(screen.getByText('late row')).toHaveAttribute('data-setting-landed');
    expect(document.activeElement).toBe(screen.getByText('late row'));
  });

  it('an unknown setting id opens the sheet on the pane it was on', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
    openSheet(undefined, 'map');
    act(() => {
      expect(requestSettingsOpen({ settingId: 'no-such-setting' })).toBe(true);
    });
    expect(screen.getByTestId('app-settings-pane-map')).toBeInTheDocument();
    expect(document.querySelector('[data-setting-landed]')).toBeNull();
  });
});
