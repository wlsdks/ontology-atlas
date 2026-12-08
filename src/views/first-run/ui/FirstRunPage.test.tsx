import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstRunPage } from './FirstRunPage';

interface MockVault {
  status: string;
  manifest: { docs: unknown[] } | null;
  errorMessage: string | null;
  open: ReturnType<typeof vi.fn>;
  openRecent: ReturnType<typeof vi.fn>;
  forgetRecent: ReturnType<typeof vi.fn>;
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
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauriFsMocks);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauriFsMocks);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauriFsMocks);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => tauriFsMocks);

const agentMocks = vi.hoisted(() => ({
  detectAcpRuntimes: vi.fn(async (_options?: { probeLogin?: boolean }) => [] as unknown[]),
  requestAgentChat: vi.fn(() => false),
  queueAgentChatIntent: vi.fn(),
}));

vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  detectAcpRuntimes: agentMocks.detectAcpRuntimes,
}));

vi.mock('@/shared/lib/agent-chat/agent-chat-intent', () => ({
  requestAgentChat: agentMocks.requestAgentChat,
  queueAgentChatIntent: agentMocks.queueAgentChatIntent,
}));

vi.mock('@/features/acp-session', () => ({ isGuardedRuntime: () => true }));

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

/** Home → New → the kind; FDE and Empty then show where it goes. */
function chooseKind(kind: 'code-project' | 'organization' | 'empty') {
  fireEvent.click(screen.getByTestId('first-run-new'));
  fireEvent.click(screen.getByTestId(`first-run-${kind}`));
}

/** Empty, with what it holds chosen, made in the home folder or a picked folder. */
function createEmpty(holds: 'map' | 'wiki' | 'both', place: 'just-start' | 'create') {
  chooseKind('empty');
  fireEvent.click(screen.getByTestId(`first-run-shape-${holds}`));
  fireEvent.click(screen.getByTestId(`first-run-${place}`));
}

describe('FirstRunPage', () => {
  beforeEach(() => {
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
    toastMocks.show.mockClear();
    tauriFsMocks.pickTauriVaultDirectory.mockResolvedValue(null);
    tauriFsMocks.getTauriVaultRootPath.mockReturnValue(null);
    agentMocks.detectAcpRuntimes.mockResolvedValue([]);
    agentMocks.requestAgentChat.mockClear();
    agentMocks.queueAgentChatIntent.mockClear();
  });

  describe('starting from a code project', () => {
    const pickProject = (root: string) => {
      tauriFsMocks.pickTauriVaultDirectory.mockResolvedValue({ name: root.split('/').pop() ?? root });
      tauriFsMocks.getTauriVaultRootPath.mockReturnValue(root);
    };

    it('writes nothing until the shown path is confirmed, then creates atlas inside the project and opens it', async () => {
      pickProject('/Users/me/dev/shop');
      mocks.vault.openRecent = vi.fn(async () => ({ opened: true, starterWritten: 0, starterError: null }));
      render(<FirstRunPage />);

      chooseKind('code-project');

      expect(await screen.findByTestId('build-from-code-path')).toHaveTextContent('/Users/me/dev/shop/atlas');
      expect(tauriFsMocks.ensureTauriChildDirectory).not.toHaveBeenCalled();
      expect(mocks.vault.openRecent).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId('build-from-code-go'));

      await waitFor(() => {
        expect(mocks.vault.openRecent).toHaveBeenCalledWith(
          expect.objectContaining({ desktopRootPath: '/Users/me/dev/shop/atlas' }),
        );
      });
      expect(tauriFsMocks.ensureTauriChildDirectory).toHaveBeenCalledWith('/Users/me/dev/shop', 'atlas');
    });

    it('asks a ready coding agent for a first draft of the project', async () => {
      pickProject('/Users/me/dev/shop');
      // Without a login check the app reports a signed-in agent as unknown, never as ready.
      agentMocks.detectAcpRuntimes.mockImplementation(async (options?: { probeLogin?: boolean }) => [
        { id: 'claude', state: options?.probeLogin ? 'ready' : 'login-unknown', verified: true, isolated: true },
      ]);
      mocks.vault.openRecent = vi.fn(async () => ({ opened: true, starterWritten: 0, starterError: null }));
      render(<FirstRunPage />);

      chooseKind('code-project');
      fireEvent.click(await screen.findByTestId('build-from-code-go'));

      await waitFor(() => {
        expect(agentMocks.queueAgentChatIntent).toHaveBeenCalledWith(
          null,
          expect.stringContaining('/Users/me/dev/shop'),
          '/Users/me/dev/shop/atlas',
        );
      });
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

  it('offers New and Open, with no trust footer, demo or download CTA', () => {
    render(<FirstRunPage />);

    expect(screen.getByTestId('first-run-new')).toBeInTheDocument();
    expect(screen.getByTestId('first-run-open')).toBeInTheDocument();
    // New leads until a folder is known.
    expect(screen.getByTestId('first-run-new')).toHaveAttribute('data-lead', 'true');
    expect(screen.queryByTestId('first-run-demo')).not.toBeInTheDocument();
    expect(screen.queryByText('trustLine')).not.toBeInTheDocument();
    expect(screen.queryByText(/download/i)).not.toBeInTheDocument();
  });

  it('with no folder known, Open is the folder picker itself', () => {
    render(<FirstRunPage />);

    fireEvent.click(screen.getByTestId('first-run-open'));

    expect(mocks.vault.open).toHaveBeenCalledTimes(1);
    expect(mocks.vault.scaffoldOntology).not.toHaveBeenCalled();
  });

  it('keeps every door keyboard-operable (focusable native buttons)', () => {
    render(<FirstRunPage />);

    const open = screen.getByTestId('first-run-open');
    const create = screen.getByTestId('first-run-new');
    expect(open.tagName).toBe('BUTTON');
    expect(create.tagName).toBe('BUTTON');
    open.focus();
    expect(open).toHaveFocus();
  });

  it('New lists the three kinds, Code first, and Back returns to the two doors', () => {
    render(<FirstRunPage />);

    fireEvent.click(screen.getByTestId('first-run-new'));
    const kinds = screen.getByTestId('new-folder-steps').querySelectorAll('button[data-testid^="first-run-"]:not([data-testid="first-run-shape-back"])');
    expect([...kinds].map((kind) => kind.getAttribute('data-testid'))).toEqual([
      'first-run-code-project',
      'first-run-organization',
      'first-run-empty',
    ]);
    expect(mocks.vault.open).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('first-run-shape-back'));
    expect(screen.getByTestId('first-run-new')).toHaveFocus();
  });

  it('Empty asks what it holds and writes nothing until a location is pressed', async () => {
    mocks.vault.open = vi.fn(async () => ({ opened: true, starterWritten: 12, starterError: null }));
    render(<FirstRunPage />);

    chooseKind('empty');
    expect(screen.getByTestId('first-run-shape-map')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByTestId('first-run-shape-map'));
    expect(mocks.vault.open).not.toHaveBeenCalled();
    expect(mocks.vault.openRecent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('first-run-create'));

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
    fireEvent.click(screen.getByTestId('first-run-create'));

    await waitFor(() => {
      expect(mocks.vault.open).toHaveBeenCalledWith({
        starter: { locale: 'ko', shape: { map: false, wiki: false, organization: true } },
      });
    });
  });

  it('Back from where returns to the kind that led there', () => {
    render(<FirstRunPage />);

    chooseKind('organization');
    fireEvent.click(screen.getByTestId('first-run-shape-back'));
    expect(screen.getByTestId('first-run-organization')).toHaveFocus();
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
    fireEvent.click(screen.getByTestId('first-run-just-start'));

    await waitFor(() => {
      expect(mocks.vault.openRecent).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'my-ontology' }),
        { starter: { locale: 'ko', shape: { map: false, wiki: false, organization: true } } },
      );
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
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old')];
      mocks.vault.awaitingVaultChoice = true;
      mocks.vault.storedVaultRecord = mocks.vault.recentVaults[0];

      render(<FirstRunPage />);

      expect(await screen.findByTestId('recent-vault-list')).toBeTruthy();
      expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(2);
      /* Wording is checked against the real catalogue by `tests/e2e/vault-session/vault-launch-chooser.spec.ts`. */
      expect(
        document.querySelectorAll('[data-testid="recent-vault-row"][data-current="true"]'),
      ).toHaveLength(1);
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

    it('lands on Open, whose New leads to the New steps and back', async () => {
      mocks.vault.recentVaults = [folder('atlas'), folder('atlas-old')];
      mocks.vault.awaitingVaultChoice = true;

      render(<FirstRunPage />);
      expect(await screen.findByTestId('recent-vault-list')).toBeTruthy();
      expect(screen.queryByTestId('first-run-new')).toBeNull();

      fireEvent.click(screen.getByTestId('first-run-new-folder'));
      expect(screen.getByTestId('first-run-code-project')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('first-run-shape-back'));
      expect(await screen.findByTestId('recent-vault-list')).toBeTruthy();
      expect(screen.getByTestId('first-run-new-folder')).toHaveFocus();
    });

    it('with folders known, Open leads and shows them before the picker', async () => {
      mocks.vault.recentVaults = [folder('atlas')];

      render(<FirstRunPage />);
      expect(screen.queryByTestId('recent-vault-list')).toBeNull();
      expect(screen.getByTestId('first-run-open-step')).toHaveAttribute('data-lead', 'true');
      expect(screen.getByTestId('first-run-new')).not.toHaveAttribute('data-lead');

      fireEvent.click(screen.getByTestId('first-run-open-step'));
      expect(await screen.findByTestId('recent-vault-list')).toBeTruthy();
      expect(mocks.vault.open).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId('first-run-open'));
      expect(mocks.vault.open).toHaveBeenCalledTimes(1);
    });

    it('shows no folder list on a genuine first run', () => {
      mocks.vault.recentVaults = [];

      render(<FirstRunPage />);

      expect(screen.queryByTestId('recent-vault-list')).toBeNull();
    });
  });
});
