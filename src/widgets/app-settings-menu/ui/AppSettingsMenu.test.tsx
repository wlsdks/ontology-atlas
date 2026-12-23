import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
describe('AppSettingsMenu folder action', () => {
  beforeEach(() => {
    mocks.rememberRouteFocusIntent.mockClear();
  });

  it('sends a window with no folder to /docs to open one', () => {
    openSheet(undefined, 'workspace');
    expect(
      screen.getByTestId('app-settings-vault-docs-open'),
    ).toHaveAttribute('href', '/docs/?focus=main');
  });

  it('sends an already-loaded local vault straight back to /docs', () => {
    openSheet(<AppSettingsMenu mode="local" />, 'workspace');
    expect(
      screen.getByTestId('app-settings-vault-docs-open'),
    ).toHaveAttribute('href', '/docs/?focus=main');
  });

  it('records the destination reading-start intent before activating the vault link', () => {
    openSheet(<AppSettingsMenu mode="local" />, 'workspace');
    fireEvent.click(
      screen.getByTestId('app-settings-vault-docs-open'),
    );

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

  it('renders no tabs — the sheet is a single scroll column', () => {
    openSheet();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByTestId('app-settings-body')).toBeInTheDocument();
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

  it('C14 — scrim and panel mount in the same tick with same-frame enter motion', () => {
    // No lazy chunk gates the panel: the moment the sheet opens, BOTH the scrim
    // and the panel are present synchronously (no waitFor), and both carry their
    // --motion-base enter class so they animate in together, not one-frame-late.
    openSheet();
    const overlay = screen.getByTestId('app-settings-overlay');
    const panel = screen.getByTestId('app-settings-popover');
    expect(overlay).toBeInTheDocument();
    expect(panel).toBeInTheDocument();
    expect(overlay.className).toContain('app-settings-scrim-in');
    expect(panel.className).toContain('app-settings-panel-in');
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
    expect(screen.queryByTestId('app-settings-door-mcp')).toBeNull();
    fireEvent.click(screen.getByTestId('app-settings-nav-agents'));
    routerPush.mockClear();
    fireEvent.click(screen.getByTestId('app-settings-door-mcp'));
    expect(routerPush).toHaveBeenCalledTimes(1);
    expect(String(routerPush.mock.calls[0][0])).toContain('/agents/?tab=mcp');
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

  // An expanded key card collapsing first is `ModelConnectionsPanel`'s contract.
  it('Escape closes the sheet — there is no subview left to back out of', () => {
    openSheet(undefined, 'workspace');
    fireEvent.keyDown(screen.getByTestId('app-settings-popover'), {
      key: 'Escape',
      bubbles: true,
    });
    // The drawing survives one more frame during exit presence, so this measures **state**.
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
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
      <>
        <AppSettingsMenu mode="no-folder" triggerVariant="rail-tile" />
        <AppSettingsMenu mode="no-folder" triggerVariant="chrome-tile" />
      </>,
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

  it('stays uncontrolled (self-managed) when open/onOpenChange are omitted — existing behavior unchanged', () => {
    render(<AppSettingsMenu mode="no-folder" />);
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByTestId('app-settings-trigger'));
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('app-settings-popover')).toBeInTheDocument();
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

  it('Escape from an agent section closes at once — no intermediate step remains', () => {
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

  /**
   * jsdom computes no layout, so the fixed size is pinned by the size classes being identical
   * in every section.
   */
  it('keeps the dialog size fixed across sections', () => {
    openSheet();
    const panel = screen.getByTestId('app-settings-popover');
    const sizeClasses = () =>
      panel.className
        .split(/\s+/)
        .filter((c) => /^(?:max-)?[hw]-\[/.test(c))
        .sort()
        .join(' ');
    const baseline = sizeClasses();
    // It grows with the window to a ceiling: its size follows the window, never the content.
    expect(baseline, 'the dialog needs a height set by the window').toContain('h-[min(var(--dialog-h-xl),calc(100dvh-5rem))]');
    expect(baseline, 'the dialog needs a width set by the window').toContain('w-[min(var(--dialog-w-xl),calc(100vw-6rem))]');
    for (const item of ['map', 'workshop', 'library', 'notify', 'agents', 'privacy', 'workspace', 'about', 'advanced']) {
      fireEvent.click(screen.getByTestId(`app-settings-nav-${item}`));
      expect(sizeClasses(), `the dialog size changes in the ${item} section`).toBe(baseline);
    }
  });

  it('groups the left list by where each value lives', () => {
    openSheet();
    const groups = ['computer', 'folder', 'app'].map((scope) =>
      screen.getByTestId(`app-settings-nav-group-${scope}`),
    );
    expect(groups.map((group) => group.querySelectorAll('button').length)).toEqual([7, 1, 2]);
    for (const [index, scope] of ['computer', 'folder', 'app'].entries()) {
      expect(groups[index]!.querySelector('p')).toHaveTextContent(`nav.settingsMenu.scope.${scope}`);
    }
    for (const item of ['screen', 'map', 'workshop', 'library', 'notify', 'agents', 'privacy', 'workspace', 'about', 'advanced']) {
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
    expect(screen.queryByTestId('app-settings-canvas-background')).toBeNull();
    expect(screen.queryByTestId('app-settings-expand')).toBeNull();
    expect(screen.queryByTestId('app-settings-footprint')).toBeNull();
  });

  it('offers three choices in the Map section', () => {
    openSection('map');
    expect(screen.getByTestId('app-settings-canvas-background')).toBeInTheDocument();
    for (const variant of ['dot', 'web', 'depth']) {
      expect(screen.getByTestId(`app-settings-canvas-bg-${variant}`)).toBeInTheDocument();
    }
  });

  /** The icon set applies outside the map too, so it stays in the screen section — it must not follow the background section. */
  it('places node icons in the Screen section', () => {
    openSheet();
    expect(screen.getByTestId('app-settings-glyph-set')).toBeInTheDocument();
  });

  it('defaults to dot / geometric selected', () => {
    openSection('map');
    expect(screen.getByTestId('app-settings-canvas-bg-dot')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByTestId('app-settings-nav-screen'));
    expect(screen.getByTestId('app-settings-glyph-set-geometric')).toHaveAttribute('aria-checked', 'true');
  });

  it('persists a canvas-background choice and reflects it in aria-checked', () => {
    openSection('map');
    fireEvent.click(screen.getByTestId('app-settings-canvas-bg-web'));
    expect(screen.getByTestId('app-settings-canvas-bg-web')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('app-settings-canvas-bg-dot')).toHaveAttribute('aria-checked', 'false');
    expect(window.localStorage.getItem('ontology-atlas:canvas-background:v1')).toBe('web');
  });

  it('shows footprint presets first with sliders collapsed', () => {
    openSection('map');
    expect(screen.getByTestId('app-settings-footprint')).toBeInTheDocument();
    expect(screen.getByTestId('app-settings-footprint-preset-default')).toBeInTheDocument();
    expect(screen.queryByTestId('app-settings-footprint-size')).toBeNull();
    fireEvent.click(screen.getByTestId('app-settings-footprint-detail-toggle'));
    expect(screen.getByTestId('app-settings-footprint-size')).toBeInTheDocument();
  });

  it.each([
    ['expand', 'app-settings-expand-batch'],
    ['footprint', 'app-settings-footprint-size'],
  ] as const)('keeps %s detail controls inert during exit and supports reopening', async (section, controlId) => {
    openSection('map');
    const toggle = screen.getByTestId(`app-settings-${section}-detail-toggle`);
    toggle.focus();
    fireEvent.click(toggle);
    const control = screen.getByTestId(controlId);
    const body = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(body).toContainElement(control);
    fireEvent.click(toggle);
    expect(body).toHaveAttribute('inert');
    expect(body).toHaveAttribute('aria-hidden', 'true');
    expect(control).toBeInTheDocument();
    expect(toggle).toHaveFocus();
    fireEvent.click(toggle);
    expect(body).not.toHaveAttribute('inert');
    expect(screen.getByTestId(controlId)).toBe(control);
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryByTestId(controlId)).not.toBeInTheDocument());
  });

  it('offers three affordances, four structures and three sliders in the Expand section', () => {
    openSection('map');
    expect(screen.getByTestId('app-settings-expand')).toBeInTheDocument();
    for (const value of ['pill', 'bar', 'badge']) {
      expect(screen.getByTestId(`app-settings-expand-affordance-${value}`)).toBeInTheDocument();
    }
    for (const value of ['disc', 'fan', 'ring', 'column']) {
      expect(screen.getByTestId(`app-settings-expand-structure-${value}`)).toBeInTheDocument();
    }
    // The three numbers start collapsed behind the two decisions, as in Footprints.
    for (const id of [
      'app-settings-expand-batch',
      'app-settings-expand-label-attempts',
      'app-settings-expand-max-open',
    ]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    fireEvent.click(screen.getByTestId('app-settings-expand-detail-toggle'));
    for (const id of [
      'app-settings-expand-batch',
      'app-settings-expand-label-attempts',
      'app-settings-expand-max-open',
    ]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
  });

  it("omits the mockup's vault size setting", () => {
    openSection('map');
    for (const value of ['small', 'real', 'huge']) {
      expect(screen.queryByTestId(`app-settings-expand-scale-${value}`)).toBeNull();
    }
  });

  it("uses the mockup's slider ranges", () => {
    openSection('map');
    fireEvent.click(screen.getByTestId('app-settings-expand-detail-toggle'));
    const range = (id: string) => {
      const inputElement = screen.getByTestId(id) as HTMLInputElement;
      return [inputElement.min, inputElement.max];
    };
    expect(range('app-settings-expand-batch')).toEqual(['4', '24']);
    expect(range('app-settings-expand-label-attempts')).toEqual(['3', '40']);
    expect(range('app-settings-expand-max-open')).toEqual(['1', '6']);
  });

  // The default value itself is pinned in tests/contract/settings/expand-settings.contract.test.ts.
  it('defaults the affordance to the overhead bar', () => {
    openSection('map');
    expect(screen.getByTestId('app-settings-expand-affordance-bar')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByTestId('app-settings-expand-affordance-pill')).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('saves a chosen affordance and updates aria-checked', () => {
    openSection('map');
    fireEvent.click(screen.getByTestId('app-settings-expand-affordance-badge'));
    expect(screen.getByTestId('app-settings-expand-affordance-badge')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(
      JSON.parse(window.localStorage.getItem('ontology-atlas:expand:v1') ?? '{}').affordance,
    ).toBe('badge');
  });

  /** One line on what the chosen value does — the names alone do not separate the three. */
  it('updates the description for the chosen affordance and structure', () => {
    openSection('map');
    const rowText = (id: string) => document.querySelector(`[data-setting-id="${id}"] p + p > :not([aria-hidden])`)?.textContent;
    const hint = () => rowText('expand-affordance');
    const before = hint();
    fireEvent.click(screen.getByTestId('app-settings-expand-affordance-pill'));
    expect(hint()).not.toBe(before);
    const structureHint = () => rowText('expand-structure');
    const structureBefore = structureHint();
    fireEvent.click(screen.getByTestId('app-settings-expand-structure-ring'));
    expect(structureHint()).not.toBe(structureBefore);
  });

  it('offers no footprint control for a retired mark', () => {
    openSection('map');
    fireEvent.click(screen.getByTestId('app-settings-footprint-detail-toggle'));
    for (const retired of ['fill', 'stroke', 'bloom', 'on-edges', 'density', 'placement']) {
      expect(
        screen.queryByTestId(`app-settings-footprint-${retired}`),
        `app-settings-footprint-${retired} controls a mark that is no longer drawn`,
      ).toBeNull();
    }
    // The four that still reach the canvas stay reachable.
    for (const live of ['size', 'gap', 'opacity', 'tone']) {
      expect(screen.getByTestId(`app-settings-footprint-${live}`)).toBeInTheDocument();
    }
  });

  it('persists a node-icon set choice and reflects it in aria-checked', () => {
    openSheet();
    fireEvent.click(screen.getByTestId('app-settings-glyph-set-line'));
    expect(screen.getByTestId('app-settings-glyph-set-line')).toHaveAttribute('aria-checked', 'true');
    expect(window.localStorage.getItem('ontology-atlas:glyph-set:v1')).toBe('line');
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
    openSheet();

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
    openSheet();

    expect(screen.queryByTestId('app-settings-vault-path')).not.toBeInTheDocument();
  });
});

describe('AppSettingsMenu import module placement', () => {
  it('renders the import module in the Ontology folder pane', () => {
    const source = readFileSync(join(__dirname, 'panes', 'WorkspacePane.tsx'), 'utf-8');
    expect(source).toContain('<BlockImportModule');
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
    type('nav.settingsMenu.canvasBgLabel');
    fireEvent.keyDown(screen.getByTestId('app-settings-search'), { key: 'Enter' });
    expect(screen.getByTestId('app-settings-pane-map')).toBeInTheDocument();
    await waitFor(() =>
      expect(document.activeElement?.closest('[data-setting-id="canvas-background"]')).not.toBeNull(),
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

  it('closes when an arrival from outside asks for the screen', () => {
    openSheet();
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'true');
    act(() => requestSurfacesClose());
    expect(screen.getByTestId('app-settings-trigger')).toHaveAttribute('aria-expanded', 'false');
  });

  it('reopens a retired pane id on the pane that replaced it', async () => {
    window.sessionStorage.setItem(
      'ontology-atlas:settings-locale-focus',
      JSON.stringify({ locale: 'en', triggerVariant: 'header-pill', section: 'background', createdAt: Date.now() }),
    );
    const spy = vi
      .spyOn(HTMLElement.prototype, 'offsetParent', 'get')
      .mockImplementation(() => document.body);
    render(<AppSettingsMenu mode="no-folder" />);
    reportTriggerLayout();
    await waitFor(() => expect(screen.getByTestId('app-settings-pane-map')).toBeInTheDocument());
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

  it('a request naming a setting opens the sheet on its pane and lands on its row', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
    render(<AppSettingsMenu mode="no-folder" />);
    act(() => {
      expect(requestSettingsOpen({ settingId: 'frame-meter' })).toBe(true);
    });
    expect(screen.getByTestId('app-settings-pane-advanced')).toBeInTheDocument();
    const row = document.querySelector('[data-setting-id="frame-meter"]');
    await waitFor(() => expect(row).toHaveAttribute('data-setting-landed'));
    expect(row?.contains(document.activeElement)).toBe(true);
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
