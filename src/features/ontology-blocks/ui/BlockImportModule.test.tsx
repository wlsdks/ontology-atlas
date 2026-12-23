import { fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultConflictError } from '@/entities/vault-session';
import { BlockImportModule } from './BlockImportModule';

interface MockVault {
  status: string;
  manifest: { docs: { slug: string; frontmatter: Record<string, unknown>; title: string }[] } | null;
  createDoc: ReturnType<typeof vi.fn>;
  deleteDoc: ReturnType<typeof vi.fn>;
  refresh: ReturnType<typeof vi.fn>;
}

/** The row Settings draws around the import. */
function Row() {
  return (
    <BlockImportModule
      renderTrigger={(trigger) => (
        <>
          <button type="button" data-testid="block-import-open" disabled={trigger.disabled} title={trigger.title} onClick={trigger.onPick}>
            {trigger.action}
          </button>
          <span data-testid="block-import-inline">{trigger.error ?? trigger.imported?.status}</span>
          {trigger.imported ? <button type="button" data-testid="block-import-undo" onClick={trigger.imported.onUndo}>{trigger.imported.undoLabel}</button> : null}
        </>
      )}
    />
  );
}

const mocks = vi.hoisted(() => ({ vault: null as unknown as MockVault }));
const tauriMocks = vi.hoisted(() => ({
  pickTauriVaultDirectory: vi.fn(),
}));

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }));
vi.mock('@/shared/ui/toast/toast', () => ({ useToast: () => toast }));

const UIDS = {
  existingLogin: '11111111-1111-4111-8111-111111111111',
  blockLogin: '22222222-2222-4222-8222-222222222222',
  blockSession: '33333333-3333-4333-8333-333333333333',
};

vi.mock('@/entities/vault-session/model/vault-provider/LocalVaultProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/LocalVaultProvider')>()),
  useLocalVault: () => mocks.vault,
  useLocalVaultState: () => mocks.vault,
  useLocalVaultActions: () => mocks.vault,
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauriMocks);

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) =>
  (await import('@/tests/helpers/text-commands')).textCommandRuntime(importOriginal));

vi.mock('use-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => {
    const t = (key: string) => key;
    t.rich = (key: string) => key;
    return t;
  },
}));

/** An in-memory fake block folder matching the block-fsa structural type. */
function fakeBlockDir(files: Record<string, string>) {
  const entries = Object.entries(files);
  return {
    kind: 'directory' as const,
    name: 'auth-block',
    async *values() {
      const dirs = new Map<string, Record<string, string>>();
      for (const [path, content] of entries) {
        const slash = path.indexOf('/');
        if (slash === -1) {
          yield {
            kind: 'file' as const,
            name: path,
            getFile: async () => ({ text: async () => content }),
          };
        } else {
          const dirName = path.slice(0, slash);
          const rest = path.slice(slash + 1);
          dirs.set(dirName, { ...(dirs.get(dirName) ?? {}), [rest]: content });
        }
      }
      for (const [dirName, children] of dirs) {
        yield { ...fakeBlockDir(children), name: dirName };
      }
    },
    getDirectoryHandle: async () => {
      throw new Error('unused');
    },
    getFileHandle: async () => {
      throw new Error('unused');
    },
  };
}

const BLOCK_FILES = {
  'block-manifest.json': JSON.stringify({
    schemaVersion: 2,
    blockName: 'Auth Block',
    sourceProject: 'other-project',
    exportedAt: '2026-07-23T00:00:00.000Z',
    census: { elementCount: 0, capabilityCount: 2, depth: 1 },
    nodes: [
      {
        uid: UIDS.blockLogin,
        urn: `urn:uuid:${UIDS.blockLogin}`,
        slug: 'capabilities/login',
        kind: 'capability',
        title: 'Login',
      },
      {
        uid: UIDS.blockSession,
        urn: `urn:uuid:${UIDS.blockSession}`,
        slug: 'capabilities/session',
        kind: 'capability',
        title: 'Session',
      },
    ],
  }),
  'capabilities/login.md':
    `---\nuid: ${UIDS.blockLogin}\nslug: capabilities/login\nkind: capability\ntitle: Login\n---\n\n# Login\n`,
  'capabilities/session.md':
    `---\nuid: ${UIDS.blockSession}\nslug: capabilities/session\nkind: capability\ntitle: Session\n---\n\n# Session\n`,
};

function makeVault(overrides: Partial<MockVault> = {}): MockVault {
  return {
    status: 'loaded',
    manifest: {
      docs: [
        {
          slug: 'capabilities/login',
          frontmatter: { kind: 'capability', uid: UIDS.existingLogin },
          title: 'Login (existing)',
        },
      ],
    },
    createDoc: vi.fn(async (_slug: string, content: string) => content),
    deleteDoc: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    ...overrides,
  };
}

function stubPicker(handle: unknown) {
  tauriMocks.pickTauriVaultDirectory.mockResolvedValue(handle);
}

async function openPreview() {
  fireEvent.click(screen.getByTestId('block-import-open'));
  await waitFor(() => {
    expect(screen.getByTestId('block-import-dialog')).toBeInTheDocument();
  });
}

describe('BlockImportModule', () => {
  beforeEach(() => {
    mocks.vault = makeVault();
    tauriMocks.pickTauriVaultDirectory.mockReset();
    toast.show.mockReset();
    toast.dismiss.mockReset();
    stubPicker(fakeBlockDir(BLOCK_FILES));
  });

  it('is disabled with a "open your folder" hint (not hidden) without a loaded vault', () => {
    // Without a vault it stays in place, disabled with a hint, rather than vanishing.
    mocks.vault = makeVault({ status: 'idle', manifest: null });
    render(<Row />);
    const button = screen.getByTestId('block-import-open');
    expect(button).toBeInTheDocument();
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'vaultRequiredHint');
    fireEvent.click(button);
    expect(screen.queryByTestId('block-import-dialog')).not.toBeInTheDocument();
  });

  it('opens a merge preview after picking a folder WITHOUT writing to the vault', async () => {
    render(<Row />);
    await openPreview();

    expect(screen.getByTestId('block-import-conflicts')).toHaveTextContent(
      'capabilities/login',
    );
    expect(screen.getByTestId('block-import-new')).toHaveTextContent(
      'capabilities/session',
    );
    // Zero writes before approval.
    expect(mocks.vault.createDoc).not.toHaveBeenCalled();
  });

  it('discards an invalidated preview so restoring the vault cannot reopen a stale dialog', async () => {
    const rendered = render(<Row />);
    await openPreview();

    mocks.vault = makeVault({
      manifest: {
        docs: [
          {
            slug: 'capabilities/existing',
            frontmatter: { kind: 'capability', uid: UIDS.blockSession },
            title: 'Existing',
          },
        ],
      },
    });
    rendered.rerender(<Row />);

    await waitFor(() => expect(screen.getByTestId('block-import-inline')).toHaveTextContent('importError'));
    await waitFor(() => expect(screen.queryByTestId('block-import-dialog')).not.toBeInTheDocument());
    expect(mocks.vault.createDoc).not.toHaveBeenCalled();

    mocks.vault = makeVault();
    rendered.rerender(<Row />);

    expect(screen.queryByTestId('block-import-dialog')).not.toBeInTheDocument();
    expect(mocks.vault.createDoc).not.toHaveBeenCalled();
  });

  it('rejects a present but malformed v2 manifest instead of treating it as manifest-less Markdown', async () => {
    stubPicker(
      fakeBlockDir({
        ...BLOCK_FILES,
        'block-manifest.json': 'not json',
      }),
    );

    render(<Row />);
    fireEvent.click(screen.getByTestId('block-import-open'));

    await waitFor(() => expect(screen.getByTestId('block-import-inline')).toHaveTextContent('importError'));
    expect(screen.queryByTestId('block-import-dialog')).not.toBeInTheDocument();
    expect(mocks.vault.createDoc).not.toHaveBeenCalled();
  });

  it('safely mints a UID for manifest-less ontology Markdown before writing', async () => {
    stubPicker(
      fakeBlockDir({
        'capabilities/new-session.md':
          '---\nslug: capabilities/new-session\nkind: capability\ntitle: New Session\n---\n',
      }),
    );

    render(<Row />);
    await openPreview();
    fireEvent.click(screen.getByTestId('block-import-confirm'));

    await waitFor(() => expect(mocks.vault.createDoc).toHaveBeenCalledTimes(1));
    const [, content] = mocks.vault.createDoc.mock.calls[0];
    expect(content).toMatch(
      /^uid: [0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/m,
    );
  });

  it('stops before preview when v2 manifest and Markdown UIDs disagree', async () => {
    stubPicker(
      fakeBlockDir({
        ...BLOCK_FILES,
        'capabilities/session.md':
          `---\nuid: ${UIDS.blockLogin}\nslug: capabilities/session\nkind: capability\ntitle: Session\n---\n`,
      }),
    );

    render(<Row />);
    fireEvent.click(screen.getByTestId('block-import-open'));

    await waitFor(() => expect(screen.getByTestId('block-import-inline')).toHaveTextContent('importError'));
    expect(screen.queryByTestId('block-import-dialog')).not.toBeInTheDocument();
    expect(mocks.vault.createDoc).not.toHaveBeenCalled();
  });

  it('stops before preview when an imported UID is already owned by another vault node', async () => {
    mocks.vault = makeVault({
      manifest: {
        docs: [
          {
            slug: 'capabilities/existing',
            frontmatter: { kind: 'capability', uid: UIDS.blockSession },
            title: 'Existing',
          },
        ],
      },
    });

    render(<Row />);
    fireEvent.click(screen.getByTestId('block-import-open'));

    await waitFor(() => expect(screen.getByTestId('block-import-inline')).toHaveTextContent('importError'));
    expect(screen.queryByTestId('block-import-dialog')).not.toBeInTheDocument();
    expect(mocks.vault.createDoc).not.toHaveBeenCalled();
  });

  it('asks the native folder picker, titled for the import', async () => {
    render(<Row />);
    const button = screen.getByTestId('block-import-open');
    expect(button).toBeEnabled();
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByTestId('block-import-dialog')).toBeInTheDocument();
    });
    expect(tauriMocks.pickTauriVaultDirectory).toHaveBeenCalledWith('importAria');
    expect(mocks.vault.createDoc).not.toHaveBeenCalled();
  });

  it('writes only after the user confirms, through the existing vault write path, with provenance', async () => {
    render(<Row />);
    await openPreview();

    fireEvent.click(screen.getByTestId('block-import-confirm'));
    await waitFor(() => {
      expect(mocks.vault.createDoc).toHaveBeenCalledTimes(1);
    });
    const [slug, content] = mocks.vault.createDoc.mock.calls[0];
    expect(slug).toBe('capabilities/session');
    expect(content).toContain('> Imported from block "Auth Block" (other-project)');
  });

  it('switching resolution to prefix plans renamed slugs instead of skips (still no write)', async () => {
    render(<Row />);
    await openPreview();

    fireEvent.click(screen.getByTestId('block-import-resolution-prefix'));
    expect(screen.getByTestId('block-import-conflicts')).toHaveTextContent(
      'capabilities/auth-block-login',
    );
    expect(mocks.vault.createDoc).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('block-import-confirm'));
    await waitFor(() => {
      expect(mocks.vault.createDoc).toHaveBeenCalledTimes(2);
    });
    const slugs = mocks.vault.createDoc.mock.calls.map((c) => c[0]);
    expect(slugs).toContain('capabilities/auth-block-login');
  });

  it('cancel closes the dialog without any write', async () => {
    render(<Row />);
    await openPreview();

    fireEvent.click(screen.getByTestId('block-import-cancel'));
    await waitFor(() => {
      expect(screen.queryByTestId('block-import-dialog')).not.toBeInTheDocument();
    });
    expect(mocks.vault.createDoc).not.toHaveBeenCalled();
  });

  describe('taken back', () => {
    /** Imports the block with the clashing name kept beside, so two files are written. */
    async function importTwo() {
      render(<Row />);
      await openPreview();
      fireEvent.click(screen.getByTestId('block-import-resolution-prefix'));
      fireEvent.click(screen.getByTestId('block-import-confirm'));
      await waitFor(() => expect(screen.getByTestId('block-import-undo')).toBeInTheDocument());
      return mocks.vault.createDoc.mock.calls.map(([slug, content]) => ({ slug: slug as string, content: content as string }));
    }
    const said = () => toast.show.mock.calls.at(-1) as [string, string, { onClick: () => void }?];

    it('removes each file only as the import wrote it, and says so once', async () => {
      const written = await importTwo();
      const [, , offered] = said();
      offered!.onClick();
      fireEvent.click(screen.getByTestId('block-import-undo'));
      await waitFor(() => expect(screen.queryByTestId('block-import-undo')).not.toBeInTheDocument());
      expect(mocks.vault.deleteDoc.mock.calls).toEqual(
        written.reverse().map(({ slug, content }) => [slug, { expectedText: content }, { skipRefresh: true }]),
      );
      expect(mocks.vault.refresh).toHaveBeenCalledTimes(1);
      expect(said().slice(0, 2)).toEqual(['undone', 'success']);
    });

    it('keeps a file changed since, and says one was kept', async () => {
      const [first] = await importTwo();
      mocks.vault.deleteDoc.mockImplementation(async (slug: string) => {
        if (slug === first!.slug) throw new VaultConflictError(slug, 1, 2);
      });
      fireEvent.click(screen.getByTestId('block-import-undo'));
      await waitFor(() => expect(said().slice(0, 2)).toEqual(['undoneExceptChanged', 'warning']));
      expect(screen.queryByTestId('block-import-undo')).not.toBeInTheDocument();
    });

    it('offers again only the files it could not remove', async () => {
      const [first] = await importTwo();
      mocks.vault.deleteDoc.mockImplementation(async (slug: string) => {
        if (slug === first!.slug) throw new Error('disk');
      });
      fireEvent.click(screen.getByTestId('block-import-undo'));
      await waitFor(() => expect(said().slice(0, 2)).toEqual(['undoFailed', 'error']));
      mocks.vault.deleteDoc.mockReset().mockResolvedValue(undefined);
      said()[2]!.onClick();
      await waitFor(() => expect(said().slice(0, 2)).toEqual(['undone', 'success']));
      expect(mocks.vault.deleteDoc.mock.calls.map(([slug]) => slug)).toEqual([first!.slug]);
    });
  });

  it('draws no empty section: only new names, then only names already there', async () => {
    mocks.vault = makeVault({ manifest: { docs: [] } });
    const { unmount } = render(<Row />);
    await openPreview();
    expect(screen.getByRole('dialog', { name: 'dialogTitle' })).toBeInTheDocument();
    expect(screen.queryByTestId('block-import-conflicts')).not.toBeInTheDocument();
    unmount();

    mocks.vault = makeVault();
    stubPicker(fakeBlockDir({ 'capabilities/login.md': '---\nslug: capabilities/login\nkind: capability\ntitle: Login\n---\n' }));
    render(<Row />);
    await openPreview();
    expect(screen.queryByTestId('block-import-new')).not.toBeInTheDocument();
    expect(screen.getByTestId('block-import-conflicts')).toBeInTheDocument();
  });
});
