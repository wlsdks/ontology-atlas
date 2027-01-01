import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPEN_SETTINGS_EVENT } from '@/shared/lib/keyboard/surface-requests';
import { bundledSamples } from '@/entities/docs-vault';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { mapSummaryOf } from '@/tests/helpers/ontology-through-rust';

import { FirstRunPage } from './FirstRunPage';

interface MockVault {
  status: string;
  manifest: { docs: unknown[] } | null;
  errorMessage: string | null;
  open: ReturnType<typeof vi.fn>;
  openRecent: ReturnType<typeof vi.fn>;
  forgetRecent: ReturnType<typeof vi.fn>;
  tellRemovals: ReturnType<typeof vi.fn>;
  scaffoldOntology: ReturnType<typeof vi.fn>;
  /** Empty by default, so the first-run cases see no launch chooser list. */
  recentVaults: unknown[];
  awaitingVaultChoice: boolean;
  storedVaultRecord: unknown | null;
}

const mocks = vi.hoisted(() => ({
  vault: null as unknown as MockVault,
}));

vi.mock('@/entities/vault-session/model/vault-provider/LocalVaultProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/LocalVaultProvider')>()),
  useLocalVault: () => mocks.vault,
  useLocalVaultState: () => mocks.vault,
  useLocalVaultActions: () => mocks.vault,
}));

const tauriFsMocks = vi.hoisted(() => ({
  ensureDefaultVaultParentDir: vi.fn(async () => '/Users/me/Documents/Ontology Atlas'),
  listTauriDirectoryNames: vi.fn(async () => [] as string[]),
  ensureTauriChildDirectory: vi.fn(async () => undefined),
  createTauriVaultHandle: vi.fn((rootPath: string) => ({
    kind: 'directory' as const,
    name: rootPath.split('/').pop() ?? rootPath,
  })),
  pickTauriVaultDirectory: vi.fn(async () => null as { name: string } | null),
  getTauriVaultRootPath: vi.fn(() => null as string | null),
  tauriVaultPathExists: vi.fn(async (_path: string) => true),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauriFsMocks);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauriFsMocks);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauriFsMocks);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => tauriFsMocks);

const agentMocks = vi.hoisted(() => ({
  detectAgentRuntimes: vi.fn(async (_options?: { probeLogin?: boolean }) => [] as unknown[]),
  requestAgentChat: vi.fn(() => false),
  queueAgentChatIntent: vi.fn(),
}));

vi.mock('@/shared/lib/agent-chat/agent-runtimes', () => ({
  detectAgentRuntimes: agentMocks.detectAgentRuntimes,
}));

vi.mock('@/shared/lib/agent-chat/agent-chat-intent', () => ({
  requestAgentChat: agentMocks.requestAgentChat,
  queueAgentChatIntent: agentMocks.queueAgentChatIntent,
}));

vi.mock('@/features/agent-talk', () => ({ hasTalk: () => true }));

const toastMocks = vi.hoisted(() => ({
  show: vi.fn(),
}));

vi.mock('@/shared/ui/toast/toast', () => ({
  useToast: () => ({ show: toastMocks.show }),
}));

vi.mock('use-intl', () => ({
  useTranslations: () =>
    Object.assign(
      (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
      { has: () => false },
    ),
  useLocale: () => 'ko',
  useFormatter: () => ({ list: (names: string[]) => names.join('+') }),
}));

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

const NOT_OPENED = { opened: false, starterWritten: 0, starterError: null };

function makeVault(): MockVault {
  const vault: MockVault = {
    status: 'idle',
    manifest: null,
    errorMessage: null,
    open: vi.fn(async () => NOT_OPENED),
    openRecent: vi.fn(async () => NOT_OPENED),
    forgetRecent: vi.fn(async () => undefined),
    tellRemovals: vi.fn(async (removals: readonly unknown[]) => ({ removals: removals.map(() => ({ maps: [], codeFolders: [], unchecked: false })), unlisted: 0, undoLeft: false })),
    scaffoldOntology: vi.fn(async () => ({ created: 8, skipped: 0 })),
    recentVaults: [],
    awaitingVaultChoice: false,
    storedVaultRecord: null,
  };
  return vault;
}

type StarterRequest = { locale: string; shape?: { map: boolean; wiki: boolean } };

/**
 * Unmounts the page when the folder starts opening, as the shell does, over an empty folder
 * whose disk the test reads, so either starter route is asserted by its result.
 */
function swappingVault(unmountPage: () => void) {
  const disk: string[] = [];
  const writeStarter = (request: StarterRequest) => {
    const shape = request.shape ?? { map: true, wiki: true };
    if (shape.map) disk.push(`project.md (${request.locale})`);
    if (shape.wiki) disk.push(`wiki/_template.md (${request.locale})`);
  };
  const settle = async (options?: { starter?: StarterRequest }) => {
    mocks.vault.status = 'opening';
    unmountPage();
    await Promise.resolve();
    if (options?.starter) writeStarter(options.starter);
    mocks.vault.status = 'loaded';
    mocks.vault.manifest = { docs: [...disk] };
    return { opened: true, starterWritten: disk.length, starterError: null };
  };
  mocks.vault.open = vi.fn(async (options?: { starter?: StarterRequest }) => settle(options));
  mocks.vault.openRecent = vi.fn(async (_record: unknown, options?: { starter?: StarterRequest }) =>
    settle(options),
  );
  mocks.vault.scaffoldOntology = vi.fn(async (locale: string, shape?: StarterRequest['shape']) => {
    writeStarter({ locale, shape });
    return { created: disk.length, skipped: 0 };
  });
  return disk;
}

/** A starter card; FDE and Empty then show their creation step, Code the system's folder window. */
function chooseKind(kind: 'code-project' | 'organization' | 'empty') {
  fireEvent.click(screen.getByTestId(`first-run-${kind}`));
}

/** Empty, with what it holds chosen, made in the home folder or a picked folder. */
function createEmpty(holds: 'map' | 'wiki' | 'both', place: 'just-start' | 'create') {
  chooseKind('empty');
  fireEvent.click(screen.getByTestId(`first-run-shape-${holds}`));
  fireEvent.click(screen.getByTestId(`first-run-${place}`));
  fireEvent.click(screen.getByTestId('new-folder-create'));
}

describe('FirstRunPage', () => {
  beforeEach(() => {
    /* Calls, not implementations: a case reads its own calls whatever case ran before it. */
    vi.clearAllMocks();
    mocks.vault = makeVault();
    tauriFsMocks.ensureDefaultVaultParentDir.mockResolvedValue(
      '/Users/me/Documents/Ontology Atlas',
    );
    tauriFsMocks.listTauriDirectoryNames.mockResolvedValue([]);
    tauriFsMocks.ensureTauriChildDirectory.mockResolvedValue(undefined);
    tauriFsMocks.createTauriVaultHandle.mockImplementation((rootPath: string) => ({
      kind: 'directory' as const,
      name: rootPath.split('/').pop() ?? rootPath,
    }));
    tauriFsMocks.pickTauriVaultDirectory.mockResolvedValue(null);
    tauriFsMocks.tauriVaultPathExists.mockResolvedValue(true);
    tauriFsMocks.getTauriVaultRootPath.mockReturnValue(null);
    agentMocks.detectAgentRuntimes.mockResolvedValue([]);
  });

  describe('starting from a code project', () => {
    const pickProject = (root: string) => {
      tauriFsMocks.pickTauriVaultDirectory.mockResolvedValue({ name: root.split('/').pop() ?? root });
      tauriFsMocks.getTauriVaultRootPath.mockReturnValue(root);
    };

    it('writes nothing until the shown path is confirmed, then creates atlas inside the project and opens it', async () => {
      pickProject('/Users/me/dev/shop');
      mocks.vault.openRecent = vi.fn(async () => ({ opened: true, starterWritten: 0, starterError: null }));
      tauriFsMocks.pickTauriVaultDirectory.mockClear();
      render(<FirstRunPage />);

      chooseKind('code-project');
      expect(tauriFsMocks.pickTauriVaultDirectory).toHaveBeenCalledTimes(1);
      expect(await screen.findByTestId('build-from-code-path')).toHaveTextContent('~/dev/shop/atlas');
      // The question opens on its one way forward, so Enter creates.
      await waitFor(() => expect(screen.getByTestId('build-from-code-go')).toHaveFocus());
      expect(tauriFsMocks.ensureTauriChildDirectory).not.toHaveBeenCalled();
      expect(mocks.vault.openRecent).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId('build-from-code-go'));

      await waitFor(() => {
        expect(mocks.vault.openRecent).toHaveBeenCalledWith(
          expect.objectContaining({ desktopRootPath: '/Users/me/dev/shop/atlas' }),
          { picked: '/Users/me/dev/shop' },
        );
      });
      expect(tauriFsMocks.ensureTauriChildDirectory).toHaveBeenCalledWith('/Users/me/dev/shop', 'atlas');
    });

    it('asks a ready coding agent for a first draft of the project', async () => {
      pickProject('/Users/me/dev/shop');
      // Without a login check the app reports a signed-in agent as unknown, never as ready.
      agentMocks.detectAgentRuntimes.mockImplementation(async (options?: { probeLogin?: boolean }) => [
        { id: 'claude-acp', label: 'Claude Agent', state: options?.probeLogin ? 'ready' : 'login-unknown', verified: true },
      ]);
      mocks.vault.openRecent = vi.fn(async () => ({ opened: true, starterWritten: 0, starterError: null }));
      render(<FirstRunPage />);

      chooseKind('code-project');
      // Create starts the agent, so the question says who reads the code and where it goes.
      expect(await screen.findByTestId('build-from-code-agent-reads')).toHaveTextContent('Claude Agent');
      expect(screen.getByTestId('build-from-code-agent-reads')).toHaveTextContent('Anthropic');
      fireEvent.click(screen.getByTestId('build-from-code-go'));

      await waitFor(() => {
        expect(agentMocks.queueAgentChatIntent).toHaveBeenCalledWith(
          'claude-acp',
          expect.stringContaining('/Users/me/dev/shop'),
          '/Users/me/dev/shop/atlas',
        );
      });
    });

    it('a cancelled system window or question gives focus back to Code, however it was opened', async () => {
      render(<FirstRunPage />);
      fireEvent.keyDown(window, { key: '1' });
      await waitFor(() => expect(screen.getByTestId('first-run-code-project')).toHaveFocus());

      pickProject('/Users/me/dev/shop');
      fireEvent.keyDown(window, { key: '1' });
      expect(await screen.findByTestId('build-from-code-confirm')).toBeInTheDocument();
      expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-preview', 'code');
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      await waitFor(() => expect(screen.getByTestId('first-run-code-project')).toHaveFocus());
      expect(tauriFsMocks.ensureTauriChildDirectory).not.toHaveBeenCalled();
    });

    it('opens the folder and leaves no request waiting when no coding agent is ready', async () => {
      pickProject('/Users/me/dev/shop');
      mocks.vault.openRecent = vi.fn(async () => ({ opened: true, starterWritten: 0, starterError: null }));
      render(<FirstRunPage />);

      chooseKind('code-project');
      fireEvent.click(await screen.findByTestId('build-from-code-go'));

      await waitFor(() => expect(mocks.vault.openRecent).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.queryByTestId('build-from-code-path')).toBeNull());
      expect(agentMocks.requestAgentChat).not.toHaveBeenCalled();
      expect(agentMocks.queueAgentChatIntent).not.toHaveBeenCalled();
    });
  });

  it('leads to the works that are kept or running, beside Review, and says nothing where there are none', async () => {
    const list = vi.spyOn(startedWorkLink, 'list').mockResolvedValue({ is: 'done', value: [startedTask, { ...startedTask, id: 'second' }] });
    const { unmount } = render(<FirstRunPage />);
    const line = await screen.findByTestId('first-run-works');
    expect(line).toHaveTextContent('workStatus · startedWorks:{"count":2}');
    expect(line).toHaveAttribute('href', expect.stringContaining('/work-status/'));
    expect(line.closest('footer')).toBe(screen.getByTestId('first-run-merged').closest('footer'));
    unmount();
    list.mockResolvedValue({ is: 'done', value: [] });
    render(<FirstRunPage />);
    await act(async () => {});
    expect(screen.queryByTestId('first-run-works')).toBeNull();
    list.mockRestore();
  });

  it('on a true first run offers the three starters above Browse and the empty recent slot, and no download', () => {
    render(<FirstRunPage />);

    const starters = screen.getByTestId('door-starters').querySelectorAll('button[data-testid^="first-run-"]');
    expect([...starters].map((starter) => starter.getAttribute('data-testid'))).toEqual([
      'first-run-code-project',
      'first-run-organization',
      'first-run-empty',
    ]);
    expect(screen.getByTestId('door-recent-slot').contains(screen.getByTestId('first-run-open'))).toBe(true);
    expect(screen.getByTestId('first-run-merged').closest('footer')).not.toBeNull();
    expect(
      screen.getByTestId('door-starters').compareDocumentPosition(screen.getByTestId('first-run-open')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'example');
    expect(screen.queryByText(/download/i)).not.toBeInTheDocument();
  });

  it('plays a starter on the stage while its creation step shows', () => {
    render(<FirstRunPage />);
    const stage = () => screen.getByTestId('door-stage');
    expect(stage()).toHaveAttribute('data-stage-state', 'example');

    chooseKind('organization');
    expect(stage()).toHaveAttribute('data-stage-preview', 'organization');
  });

  it('shows one line where folders will gather, and no empty rows standing in for them', () => {
    render(<FirstRunPage />);
    const slot = screen.getByTestId('door-recent-slot');
    expect(slot).toHaveTextContent('recentNote');
    // The line, then the actions past their divider: Browse alone when there is no example.
    expect(slot.children).toHaveLength(2);
    const actions = screen.getByTestId('door-actions');
    expect(slot.children[1]).toBe(actions);
    expect(actions.children).toHaveLength(1);
    expect(actions.firstElementChild).toBe(screen.getByTestId('first-run-open'));
    expect(screen.getByTestId('first-run-open')).toHaveAttribute('data-door-action', 'browse');
  });

  it('with no folder known, Browse is the folder picker itself', () => {
    render(<FirstRunPage />);

    fireEvent.click(screen.getByTestId('first-run-open'));

    expect(mocks.vault.open).toHaveBeenCalledTimes(1);
    expect(mocks.vault.scaffoldOntology).not.toHaveBeenCalled();
  });

  it('keys 2 and 3 press FDE and Empty, and Command O browses', () => {
    render(<FirstRunPage />);

    fireEvent.keyDown(window, { key: '3' });
    expect(screen.getByTestId('first-run-shape-map')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('first-run-shape-back'));
    expect(screen.getByTestId('first-run-empty')).toHaveFocus();

    fireEvent.keyDown(window, { key: '2' });
    expect(screen.getByTestId('first-run-create')).toBeInTheDocument();
    expect(screen.queryByTestId('first-run-shape-map')).toBeNull();
    // The location step owns the keys while it shows.
    fireEvent.keyDown(window, { key: 'o', code: 'KeyO', metaKey: true });
    expect(mocks.vault.open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('first-run-shape-back'));

    fireEvent.keyDown(window, { key: 'o', code: 'KeyO', metaKey: true });
    expect(mocks.vault.open).toHaveBeenCalledTimes(1);
  });

  it('Command comma asks for Settings, where no rail stands to answer it', () => {
    const asked = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, asked);
    render(<FirstRunPage />);
    fireEvent.keyDown(window, { key: ',', code: 'Comma', metaKey: true });
    window.removeEventListener(OPEN_SETTINGS_EVENT, asked);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('Empty asks what it holds and writes nothing until Create is pressed', async () => {
    mocks.vault.open = vi.fn(async () => ({ opened: true, starterWritten: 12, starterError: null }));
    render(<FirstRunPage />);

    chooseKind('empty');
    expect(screen.getByTestId('first-run-shape-map')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByTestId('first-run-shape-map'));
    expect(mocks.vault.open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('first-run-create'));
    expect(mocks.vault.open).not.toHaveBeenCalled();
    expect(mocks.vault.openRecent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('new-folder-create'));

    await waitFor(() => {
      expect(mocks.vault.open).toHaveBeenCalledWith({
        starter: { locale: 'ko', shape: { map: true, wiki: false, organization: false } },
      });
    });
    expect(toastMocks.show).not.toHaveBeenCalled();
  });

  it('FDE asks only where, and starts an organization folder with no code', async () => {
    mocks.vault.open = vi.fn(async () => ({ opened: true, starterWritten: 1, starterError: null }));
    render(<FirstRunPage />);

    chooseKind('organization');
    expect(screen.queryByTestId('first-run-shape-map')).toBeNull();
    // The stage draws the folder Create writes; the step does not list it a second time.
    expect(screen.queryByTestId('new-folder-preview')).toBeNull();
    expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-preview', 'organization');
    fireEvent.click(screen.getByTestId('first-run-create'));
    fireEvent.click(screen.getByTestId('new-folder-create'));

    await waitFor(() => {
      expect(mocks.vault.open).toHaveBeenCalledWith({
        starter: { locale: 'ko', shape: { map: false, wiki: false, organization: true } },
      });
    });
  });

  it('Escape from where returns to the kind that led there, from the name field too', () => {
    render(<FirstRunPage />);
    chooseKind('organization');
    fireEvent.keyDown(screen.getByTestId('new-folder-name'), { key: 'Escape' });
    expect(screen.queryByTestId('new-folder-steps')).toBeNull();
    expect(screen.getByTestId('first-run-organization')).toHaveFocus();
  });

  it('a folder that could not be opened says so in sight', () => {
    const intoView = vi.fn();
    Element.prototype.scrollIntoView = intoView;
    Object.assign(mocks.vault, { status: 'error', errorCode: 'path-missing' });
    render(<FirstRunPage />);
    expect(intoView.mock.contexts).toEqual([screen.getByRole('alert')]);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('a cancelled picker leaves no toast and no error', async () => {
    render(<FirstRunPage />);

    createEmpty('both', 'create');

    await waitFor(() => {
      expect(mocks.vault.open).toHaveBeenCalledTimes(1);
    });
    expect(toastMocks.show).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('the home folder leaves its starter on disk and says where, though the page is swapped away mid-open', async () => {
    let unmountPage = () => undefined as void;
    const disk = swappingVault(() => unmountPage());
    const { unmount } = render(<FirstRunPage />);
    unmountPage = unmount;

    createEmpty('both', 'just-start');

    await waitFor(() => {
      expect(disk).toEqual(['project.md (ko)', 'wiki/_template.md (ko)']);
    });
    await waitFor(() => {
      expect(toastMocks.show).toHaveBeenCalledWith(
        expect.stringContaining('~/Ontology Atlas/my-ontology'),
        'success',
      );
    });
  });

  it('a chosen folder leaves its starter on disk though the page is swapped away mid-open', async () => {
    let unmountPage = () => undefined as void;
    const disk = swappingVault(() => unmountPage());
    const { unmount } = render(<FirstRunPage />);
    unmountPage = unmount;

    createEmpty('wiki', 'create');

    await waitFor(() => {
      expect(disk).toEqual(['wiki/_template.md (ko)']);
    });
  });

  it('an FDE folder in the home folder gets the organization starter', async () => {
    mocks.vault.openRecent = vi.fn(async () => ({ opened: true, starterWritten: 1, starterError: null }));
    render(<FirstRunPage />);

    chooseKind('organization');
    fireEvent.click(screen.getByTestId('new-folder-create'));

    await waitFor(() => {
      expect(mocks.vault.openRecent).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'my-work' }),
        { starter: { locale: 'ko', shape: { map: false, wiki: false, organization: true } } },
      );
    });
  });

  it('creates the folder under the name typed, and refuses one that cannot be a folder', async () => {
    mocks.vault.openRecent = vi.fn(async () => ({ opened: true, starterWritten: 1, starterError: null }));
    render(<FirstRunPage />);

    chooseKind('organization');
    const name = screen.getByTestId('new-folder-name');
    expect(name).toHaveValue('my-work');
    fireEvent.change(name, { target: { value: '.hidden' } });
    expect(screen.getByTestId('new-folder-create')).toBeDisabled();
    fireEvent.change(name, { target: { value: 'claims engagement' } });
    fireEvent.submit(name.closest('form')!);

    await waitFor(() => {
      expect(tauriFsMocks.ensureTauriChildDirectory).toHaveBeenCalledWith('/Users/me/Documents/Ontology Atlas', 'claims engagement');
    });
  });

  it('a starter that could not be written is said in a toast, because the page is gone by then', async () => {
    mocks.vault.openRecent = vi.fn(async () => ({
      opened: true,
      starterWritten: 0,
      starterError: new Error('disk full'),
    }));
    render(<FirstRunPage />);

    createEmpty('both', 'just-start');

    await waitFor(() => {
      expect(toastMocks.show).toHaveBeenCalledWith('starterFailed', 'error');
    });
    expect(toastMocks.show).not.toHaveBeenCalledWith(expect.stringContaining('homeToast'), 'success');
  });

  it('creates the default folder on disk and opens it with the chosen starter from the home folder', async () => {
    mocks.vault.openRecent = vi.fn(async () => ({ opened: true, starterWritten: 3, starterError: null }));
    render(<FirstRunPage />);

    createEmpty('wiki', 'just-start');

    await waitFor(() => {
      expect(mocks.vault.openRecent).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'my-ontology' }),
        { starter: { locale: 'ko', shape: { map: false, wiki: true, organization: false } } },
      );
    });
    expect(tauriFsMocks.ensureTauriChildDirectory).toHaveBeenCalledWith(
      '/Users/me/Documents/Ontology Atlas',
      'my-ontology',
    );
    await waitFor(() => {
      expect(toastMocks.show).toHaveBeenCalledWith(
        expect.stringContaining('~/Ontology Atlas/my-ontology'),
        'success',
      );
    });
  });

  it('picks a numbered folder name and reports it in the toast when the base name is already taken', async () => {
    tauriFsMocks.listTauriDirectoryNames.mockResolvedValue(['my-ontology']);
    mocks.vault.openRecent = vi.fn(async () => ({ opened: true, starterWritten: 3, starterError: null }));
    render(<FirstRunPage />);

    createEmpty('wiki', 'just-start');

    await waitFor(() => {
      expect(tauriFsMocks.ensureTauriChildDirectory).toHaveBeenCalledWith(
        '/Users/me/Documents/Ontology Atlas',
        'my-ontology-2',
      );
    });
    await waitFor(() => {
      expect(toastMocks.show).toHaveBeenCalledWith(
        expect.stringContaining('~/Ontology Atlas/my-ontology-2'),
        'success',
      );
    });
  });

  describe('as the launch chooser', () => {
    function folder(name: string) {
      return {
        id: 'current',
        handle: { kind: 'directory', name },
        desktopRootPath: `/Users/me/vaults/${name}`,
        name,
        createdAt: 1,
        lastAccessedAt: Date.now() - 60 * 60 * 1000,
        docCount: 41,
        conceptCount: 7,
        countedAt: Date.now() - 60 * 60 * 1000,
      };
    }

    it('lists the known folders with what each holds and when it was last open', async () => {
      mocks.vault.recentVaults = [folder('atlas'), { ...folder('atlas-old'), conceptCount: 12, lastAccessedAt: Date.now() - 3 * 24 * 60 * 60 * 1000 }];
      mocks.vault.awaitingVaultChoice = true;
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];

      render(<FirstRunPage />);

      expect(await screen.findByTestId('recent-vault-list')).toBeTruthy();
      expect(screen.getAllByTestId('recent-vault-count').map((count) => count.textContent)).toEqual(['7conceptUnit:{"count":7}', '12conceptUnit:{"count":12}']);
      expect(screen.getAllByTestId('recent-vault-age').map((age) => age.textContent)).toEqual(['age.hoursAgo:{"count":1}', 'age.daysAgo:{"count":3}']);
      /* Wording is checked against the real catalogue by `tests/e2e/vault-session/vault-launch-chooser.spec.ts`. */
      expect(
        document.querySelectorAll('[data-testid="recent-vault-row"][data-current="true"]'),
      ).toHaveLength(1);
    });

    it('leads folders that share a name with the folder that tells them apart', async () => {
      const inProject = (project: string, key: string) => ({ ...folder('atlas'), id: key, desktopRootPath: `/Users/me/dev/${project}/atlas` });
      mocks.vault.recentVaults = [inProject('shop', 'a'), inProject('blog', 'b'), folder('notes')];
      mocks.vault.awaitingVaultChoice = true;
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];

      render(<FirstRunPage />);

      await screen.findAllByTestId('recent-vault-name');
      const titles = screen.getAllByTestId('recent-vault-name').map((name) => name.textContent);
      expect(titles).toEqual(['shop', 'blog', 'notes']);
      expect(screen.getAllByTestId('recent-vault-namesake').map((name) => name.textContent)).toEqual(['/ atlas', '/ atlas']);
    });

    it('opens the folder the person picks through the existing recent-open flow', async () => {
      const picked = folder('atlas-old');
      mocks.vault.recentVaults = [folder('atlas'), picked];
      mocks.vault.awaitingVaultChoice = true;
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];

      render(<FirstRunPage />);
      fireEvent.click((await screen.findAllByTestId('recent-vault-open'))[1]);

      await waitFor(() => expect(mocks.vault.openRecent).toHaveBeenCalledTimes(1));
      expect(mocks.vault.openRecent.mock.calls[0][0].name).toBe('atlas-old');
    });

    it('opens the row that shows Enter, and steps from it with an arrow, before anything is focused', async () => {
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old'), folder('notes')];
      mocks.vault.awaitingVaultChoice = true;
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];

      render(<FirstRunPage />);
      const rows = await screen.findAllByTestId('recent-vault-open');
      await screen.findByTestId('recent-vault-enter-hint');
      fireEvent.keyDown(document.body, { key: 'Enter' });
      expect(mocks.vault.openRecent.mock.calls.map(([record]) => record.name)).toEqual(['atlas']);

      fireEvent.keyDown(document.body, { key: 'ArrowDown' });
      expect(rows[1]).toHaveFocus();
      fireEvent.keyDown(rows[1]!, { key: 'ArrowDown' });
      expect(rows[2]).toHaveFocus();
      fireEvent.keyDown(rows[2]!, { key: 'Enter' });
      expect(mocks.vault.openRecent).toHaveBeenCalledTimes(1);
    });

    it('shows five of seven folders, then all of them with focus on the sixth, and folds again', async () => {
      mocks.vault.recentVaults = Array.from({ length: 7 }, (_, at) => folder(`folder-${at + 1}`));
      mocks.vault.awaitingVaultChoice = true;
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];

      render(<FirstRunPage />);
      const showAll = await screen.findByTestId('recent-vault-show-all');
      expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(5);
      expect(showAll).toHaveTextContent('showAll:{"count":7}');

      const rows = screen.getAllByTestId('recent-vault-open');
      rows[4]!.focus();
      fireEvent.keyDown(rows[4]!, { key: 'ArrowDown' });
      expect(showAll).toHaveFocus();

      fireEvent.click(showAll);
      expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(7);
      expect(screen.getAllByTestId('recent-vault-open')[5]).toHaveFocus();
      fireEvent.click(showAll);
      expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(5);
      expect(document.querySelectorAll('[data-testid="recent-vault-row"][data-active="true"]')).toHaveLength(1);
    });

    it('gives a missing folder no place among the five, and counts only the listed ones', async () => {
      mocks.vault.recentVaults = [folder('gone-1'), folder('gone-2'), ...Array.from({ length: 5 }, (_, at) => folder(`folder-${at + 1}`))];
      mocks.vault.awaitingVaultChoice = true;
      tauriFsMocks.tauriVaultPathExists.mockImplementation(async (path: string) => !path.includes('gone'));

      render(<FirstRunPage />);
      await waitFor(() => expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(5));
      expect(screen.getAllByTestId('recent-vault-name').map((name) => name.textContent)).toEqual(['folder-1', 'folder-2', 'folder-3', 'folder-4', 'folder-5']);
      expect(screen.queryByTestId('recent-vault-show-all')).toBeNull();
      expect(screen.getByTestId('recent-vault-missing-group')).toHaveAttribute('data-count', '2');
      tauriFsMocks.tauriVaultPathExists.mockImplementation(async () => true);
    });

    it('counts an organization folder in its own things on its row, and the stage says them and the jobs by name', async () => {
      mocks.vault.recentVaults = [{ ...folder('acme'), folderKind: 'fde', conceptCount: 0, organizationDocumentCount: 1, taughtJobCount: 0, sourceCount: 2 }, { ...folder('older'), folderKind: 'fde', conceptCount: 0 }, { ...folder('shop'), folderKind: 'fde', conceptCount: 0, organizationDocumentCount: 0, taughtJobCount: 2, taughtJobNames: ['Replies', 'quotes'], sourceCount: 0 }, { ...folder('new'), folderKind: 'fde', conceptCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], sourceCount: 4 }];
      mocks.vault.awaitingVaultChoice = true;
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];

      render(<FirstRunPage />);
      const counts = (await screen.findAllByTestId('recent-vault-count')).map((count) => count.textContent);
      expect(counts).toEqual(['1organizationUnit:{"count":1}', '—', '2jobUnit:{"count":2}', '0jobUnit:{"count":0}']);
      const stage = screen.getByTestId('door-stage');
      await waitFor(() => expect(stage).toHaveAccessibleName('acme · organizationContents:{"documents":1,"jobs":0,"sources":2}'));
      expect(screen.queryByTestId('door-stage-footnote')).toBeNull();
      fireEvent.focus(screen.getAllByTestId('recent-vault-open')[1]!);
      expect(screen.getByTestId('door-stage-footnote')).toHaveTextContent('contentsUncounted');
      // The drawing is hidden from a screen reader, so the stage's name says the jobs, in the order drawn.
      fireEvent.focus(screen.getAllByTestId('recent-vault-open')[2]!);
      expect(stage).toHaveAccessibleName('shop · taughtContents:{"documents":0,"jobs":2,"sources":0} · quotes · Replies');
      fireEvent.focus(screen.getAllByTestId('recent-vault-open')[3]!);
      expect(stage).toHaveAccessibleName('new · organizationContents:{"documents":0,"jobs":0,"sources":4} · noJob · noJobNext');
      expect(screen.getByTestId('door-stage-footnote')).toHaveTextContent('stage.sources:{"count":4}');
    });

    it('puts Open first with the list beside Browse, and the stage follows the row the pointer is on', async () => {
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old')];
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];

      render(<FirstRunPage />);
      const list = await screen.findByTestId('recent-vault-list');
      expect(list.compareDocumentPosition(screen.getByTestId('door-starters')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByTestId('first-run-merged').closest('footer')).not.toBeNull();
      await waitFor(() => expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-folder', '/Users/me/vaults/atlas'));
      // No map picture yet on these records: a quiet placeholder, never an error.
      expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'placeholder');

      fireEvent.focus(screen.getAllByTestId('recent-vault-open')[1]);
      expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-folder', '/Users/me/vaults/atlas-old');
      expect(mocks.vault.openRecent).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId('first-run-open'));
      expect(mocks.vault.open).toHaveBeenCalledTimes(1);
    });

    it('FDE asks where in place of the list, and Back brings the list and the card back', async () => {
      mocks.vault.recentVaults = [folder('atlas')];

      render(<FirstRunPage />);
      fireEvent.click(await screen.findByTestId('first-run-organization'));
      expect(screen.queryByTestId('recent-vault-list')).toBeNull();
      fireEvent.click(screen.getByTestId('first-run-shape-back'));
      expect(await screen.findByTestId('recent-vault-list')).toBeTruthy();
      expect(screen.getByTestId('first-run-organization')).toHaveFocus();
    });

    it('never shows the first-run example to a person with known folders, even before a row is active', () => {
      mocks.vault.recentVaults = [folder('atlas')];

      render(<FirstRunPage />);

      expect(screen.getByTestId('door-stage')).not.toHaveAttribute('data-stage-state', 'example');
      expect(screen.queryByTestId('kind-example-stage')).toBeNull();
    });

    it('a folder with no map picture yet dates no last map beside its note', async () => {
      mocks.vault.recentVaults = [folder('atlas')];

      render(<FirstRunPage />);

      await waitFor(() => expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'placeholder'));
      expect(screen.getByTestId('door-stage')).toHaveTextContent('stage.noPicture');
      expect(screen.getByTestId('door-stage')).not.toHaveTextContent('stage.lastMap');
    });

    it('a folder it could not reach carries a dot and a dash, and its stage says why', async () => {
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old')];
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];
      tauriFsMocks.tauriVaultPathExists.mockImplementation(async (path: string) => {
        if (path.endsWith('atlas-old')) throw new Error('Operation not permitted');
        return true;
      });

      render(<FirstRunPage />);
      const rows = await screen.findAllByTestId('recent-vault-row');
      const refused = rows.find((row) => row.getAttribute('data-reachability') === 'unknown')!;
      expect(refused).toBeTruthy();
      expect(within(refused).getByTestId('recent-vault-state-mark')).toBeTruthy();
      expect(within(refused).getByTestId('recent-vault-count')).toHaveTextContent('—');
      // Still openable: a press asks for the grant again.
      expect(within(refused).getByTestId('recent-vault-open')).not.toBeDisabled();

      fireEvent.focus(within(refused).getByTestId('recent-vault-open'));
      expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'unreached');
      expect(screen.getByTestId('door-stage')).not.toHaveTextContent('stage.lastMap');
    });

    it('a row focused as the list first draws stays the row the stage draws', async () => {
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old')];
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];
      tauriFsMocks.tauriVaultPathExists.mockImplementation(async (path: string) => {
        if (path.endsWith('atlas-old')) throw new Error('Operation not permitted');
        return true;
      });
      const { rerender } = render(<FirstRunPage />);

      // Focus lands in the task that first draws the rows, before the list's effects for that draw run.
      await waitFor(() => screen.getAllByTestId('recent-vault-open')[1].focus());
      // A render in act runs whatever React still holds from that draw.
      rerender(<FirstRunPage />);

      expect(screen.getAllByTestId('recent-vault-open')[1]).toHaveFocus();
      expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-folder', '/Users/me/vaults/atlas-old');
      expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'unreached');
    });

    it('a folder that answers late stops being unreached on the stage once it answers', async () => {
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old')];
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];
      let answerAtlas: (exists: boolean) => void = () => undefined;
      tauriFsMocks.tauriVaultPathExists.mockImplementation((path: string) =>
        path.endsWith('/atlas') ? new Promise<boolean>((resolve) => { answerAtlas = resolve; }) : Promise.resolve(true),
      );
      render(<FirstRunPage />);
      // The list draws at its first-answer deadline with this folder still unanswered.
      await waitFor(() => expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'unreached'));

      answerAtlas(true);
      // The stage hears from the row a render after the row knows, so it is the stage that is awaited.
      await waitFor(() => expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'placeholder'));
      expect(screen.getAllByTestId('recent-vault-row').map((row) => row.getAttribute('data-reachability'))).not.toContain('unknown');
    });

    it('a picked folder of several projects is counted in projects, not in the concepts of one', async () => {
      const web = { ...folder('web'), conceptCount: 125 };
      mocks.vault.recentVaults = [{ ...web, choice: { folder: '/Users/me/dev', name: 'dev', count: 5, alsoIn: [], records: [web] } }];

      render(<FirstRunPage />);

      expect(await screen.findByTestId('recent-vault-name')).toHaveTextContent('dev');
      expect(screen.getByTestId('recent-vault-count')).toHaveTextContent('5projectUnit:{"count":5}');
    });

    it('a folder whose map holds no concepts says so, with no last map dated', async () => {
      mocks.vault.recentVaults = [{ ...folder('atlas'), mapSummary: await mapSummaryOf([]) }];

      render(<FirstRunPage />);

      await waitFor(() => expect(screen.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'empty'));
      expect(screen.getByTestId('door-stage')).toHaveTextContent('stage.noConcepts');
      expect(screen.getByTestId('door-stage')).not.toHaveTextContent('stage.lastMap');
    });

    let clock = 0;
    /** The row's question takes a second press, later than a double-click. */
    const pressForget = async (index: number) => {
      const forget = (await screen.findAllByTestId('recent-vault-forget'))[index];
      const now = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
      await act(async () => { fireEvent.click(forget); });
      fireEvent.click(forget);
      now.mockRestore();
    };

    it('removing a row hands focus to the next row, and the last one to Browse', async () => {
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old'), folder('atlas-new')];
      mocks.vault.forgetRecent = vi.fn(async (record: { name: string }) => {
        mocks.vault.recentVaults = mocks.vault.recentVaults.filter((known) => (known as { name: string }).name !== record.name);
      });
      const { rerender } = render(<FirstRunPage />);
      const forgetRow = async (index: number) => {
        await pressForget(index);
        await waitFor(() => expect(mocks.vault.forgetRecent).toHaveBeenCalled());
        mocks.vault.forgetRecent.mockClear();
        rerender(<FirstRunPage />);
      };

      await forgetRow(1);
      await waitFor(() => expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(2));
      // The list moves focus in an effect after the rows commit, so wait for focus, not only the rows.
      await waitFor(() => expect(screen.getAllByTestId('recent-vault-open')[1]).toHaveFocus());
      expect(screen.getAllByTestId('recent-vault-name')[1]).toHaveTextContent('atlas-new');

      await forgetRow(1);
      await waitFor(() => expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(1));
      await waitFor(() => expect(screen.getAllByTestId('recent-vault-open')[0]).toHaveFocus());

      await forgetRow(0);
      await waitFor(() => expect(screen.getByTestId('first-run-open')).toHaveFocus());
    });

    it('says so when a folder could not be taken off the list', async () => {
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old')];
      mocks.vault.forgetRecent = vi.fn(async () => Promise.reject(new Error('refused')));
      render(<FirstRunPage />);
      await pressForget(1);
      await waitFor(() => expect(toastMocks.show).toHaveBeenCalledWith('forgetFailed:{"name":"atlas-old"}', 'warning'));
    });

    it('a row removed while the list changes for another reason still hands focus to the row after it', async () => {
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old'), folder('atlas-new'), folder('atlas-far')];
      let answerFar: (exists: boolean) => void = () => undefined;
      tauriFsMocks.tauriVaultPathExists.mockImplementation((path: string) =>
        path.endsWith('/atlas-far') ? new Promise<boolean>((resolve) => { answerFar = resolve; }) : Promise.resolve(true),
      );
      // The removal is still being written when the other change lands, as the store's own awaits allow.
      let finishForget: () => void = () => undefined;
      mocks.vault.forgetRecent = vi.fn((record: { name: string }) => new Promise<void>((resolve) => {
        finishForget = () => {
          mocks.vault.recentVaults = mocks.vault.recentVaults.filter((known) => (known as { name: string }).name !== record.name);
          resolve();
        };
      }));
      const { rerender } = render(<FirstRunPage />);

      await pressForget(1);
      await waitFor(() => expect(mocks.vault.forgetRecent).toHaveBeenCalled());
      // A slow folder answers that it is gone and leaves the listed rows before the removal lands.
      answerFar(false);
      await waitFor(() => expect(screen.getByTestId('recent-vault-missing-group')).toHaveAttribute('data-count', '1'));
      finishForget();
      rerender(<FirstRunPage />);

      await waitFor(() => expect(screen.getAllByTestId('recent-vault-open')).toHaveLength(2));
      await waitFor(() => expect(screen.getAllByTestId('recent-vault-open')[1]).toHaveFocus());
      expect(screen.getAllByTestId('recent-vault-name')[1]).toHaveTextContent('atlas-new');
    });

    it('shows no folder list on a genuine first run', () => {
      mocks.vault.recentVaults = [];

      render(<FirstRunPage />);

      expect(screen.queryByTestId('recent-vault-list')).toBeNull();
    });
  });

  describe('the example', () => {
    const example = { source: 'storefront' } as Awaited<ReturnType<typeof bundledSamples.load>>;
    afterEach(() => vi.restoreAllMocks());
    // The session's side: it takes the fetch at the press and opens what arrives.
    const session = () => vi.fn(async (pending: Promise<unknown>) => ((await pending) ? 'opened' as const : 'missing' as const));
    const handed = async (onOpenExample: ReturnType<typeof session>, call: number) => onOpenExample.mock.calls[call]?.[0];
    const follows = (first: HTMLElement, second: HTMLElement) =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

    it('follows Browse on a first run, fetches the sample only on the press, and hands it on without opening a folder', async () => {
      const load = vi.spyOn(bundledSamples, 'load').mockResolvedValue(example);
      const onOpenExample = session();
      render(<FirstRunPage onOpenExample={onOpenExample} />);

      const open = screen.getByTestId('door-example-open');
      expect(within(screen.getByTestId('door-actions')).getByTestId('door-example')).toBeTruthy();
      expect(follows(screen.getByTestId('first-run-open'), open)).toBe(true);
      // A link to a map, not a fourth folder: its name alone, no record icon, the hint beside it and announced with it.
      expect(open).toHaveAttribute('data-door-action', 'example');
      expect(open).toHaveTextContent(/^row$/);
      expect(open.querySelector('svg')).toBeNull();
      expect(open).toHaveAccessibleDescription('hint');
      expect(open).not.toContainElement(screen.getByTestId('door-example-hint'));
      expect(load).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId('door-example-open'));

      await waitFor(() => expect(onOpenExample).toHaveBeenCalledTimes(1));
      await expect(handed(onOpenExample, 0)).resolves.toBe(example);
      expect(load).toHaveBeenCalledWith('storefront', 'ko');
      expect(mocks.vault.open).not.toHaveBeenCalled();
      expect(mocks.vault.openRecent).not.toHaveBeenCalled();
    });

    it('comes after the known folders', async () => {
      mocks.vault.recentVaults = [{ id: 'a', handle: { kind: 'directory', name: 'atlas' }, desktopRootPath: '/Users/me/atlas', name: 'atlas', createdAt: 1, lastAccessedAt: 1 }];
      render(<FirstRunPage onOpenExample={vi.fn()} />);

      expect(follows(await screen.findByTestId('recent-vault-list'), screen.getByTestId('door-example'))).toBe(true);
      expect(follows(screen.getByTestId('first-run-open'), screen.getByTestId('door-example-open'))).toBe(true);
      expect(screen.getByTestId('first-run-open')).toHaveAttribute('data-door-action', 'browse');
    });

    it('says a failed fetch on the door, and Try again asks once more', async () => {
      vi.spyOn(bundledSamples, 'load').mockResolvedValue(null);
      const retry = vi.spyOn(bundledSamples, 'retry').mockResolvedValue(example);
      const onOpenExample = session();
      render(<FirstRunPage onOpenExample={onOpenExample} />);

      fireEvent.click(screen.getByTestId('door-example-open'));

      expect(await screen.findByRole('alert')).toHaveTextContent('loadFailed');
      fireEvent.click(screen.getByTestId('door-example-retry'));
      await waitFor(() => expect(onOpenExample).toHaveBeenCalledTimes(2));
      await expect(handed(onOpenExample, 1)).resolves.toBe(example);
      expect(retry).toHaveBeenCalledWith('storefront', 'ko');
    });

    it('is not offered when no session can hold it', () => {
      render(<FirstRunPage />);

      expect(screen.queryByTestId('door-example')).toBeNull();
    });
  });
});
