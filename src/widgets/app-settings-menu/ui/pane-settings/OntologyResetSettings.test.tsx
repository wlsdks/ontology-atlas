import { fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import { OntologyResetSettings } from './OntologyResetSettings';

const state = vi.hoisted(() => ({
  docs: [] as Array<{ slug: string; path: string; frontmatter: Record<string, unknown> }>,
  handle: {
    getDirectoryHandle: vi.fn(),
    getFileHandle: vi.fn(),
    removeEntry: vi.fn(),
  },
  refresh: vi.fn(async () => undefined),
  toast: { show: vi.fn(), dismiss: vi.fn() },
  /** Holds a clear open after its first document until it is called. */
  finishClear: () => {},
  undone: vi.fn(async (_root: unknown, paths: readonly string[]) => ({ restored: [...paths], skipped: [] as string[], failed: [] as string[], failure: null as unknown })),
}));

vi.mock('@/features/ontology-reset/model/move-concept-documents', async (original) => ({
  ...(await original<object>()),
  restoreConceptDocuments: state.undone,
  moveConceptDocuments: async (_root: unknown, paths: readonly string[], stamp: string, { onEnd }: { onEnd: (path: string, isDone: boolean) => void }) => {
    onEnd(paths[0]!, true);
    await new Promise<void>((done) => { state.finishClear = done; });
    return { stamp, moved: [...paths], failure: null };
  },
}));
// Each file of these trees holds only its kind.
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-note-texts', () => ({
  readNoteTexts: async (texts: string[]) => texts.map((kind) => ({ frontmatter: { kind } })),
}));
vi.mock('@/entities/local-fs-handle', async (original) => ({
  ...(await original<object>()),
  verifyHandlePermission: async () => 'granted',
}));

vi.mock('@/entities/vault-session', () => {
  const readVault = () => ({
    status: 'loaded',
    handle: state.handle,
    manifest: { docs: state.docs },
    refresh: state.refresh,
    markSelfWrite: vi.fn(),
    unmarkSelfWrite: vi.fn(),
  });
  return {
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});
vi.mock('@/shared/ui/toast/toast', () => ({ useToast: () => state.toast }));

/** A folder handle over `tree`: an object is a folder, a string a file. */
type Tree = { [name: string]: Tree | string };
const folder = (name: string, tree: Tree): unknown => ({
  kind: 'directory',
  name,
  values: async function* () {
    for (const [key, held] of Object.entries(tree)) yield typeof held === 'string' ? { kind: 'file', name: key } : folder(key, held);
  },
  getDirectoryHandle: async (child: string) => {
    const held = tree[child];
    if (held === undefined || typeof held === 'string') throw new DOMException(child, 'NotFoundError');
    return folder(child, held);
  },
  getFileHandle: async (child: string) => {
    const held = tree[child];
    if (typeof held !== 'string') throw new DOMException(child, 'NotFoundError');
    return { getFile: async () => ({ arrayBuffer: async () => new TextEncoder().encode(held).buffer }) };
  },
});

const doc = (path: string, kind?: string) => ({
  slug: path.replace(/\.md$/, ''),
  path,
  frontmatter: kind ? { kind } : {},
});

function mount() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <OntologyResetSettings />
    </IntlProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  state.handle.getDirectoryHandle.mockRejectedValue(new DOMException('none', 'NotFoundError'));
});

describe('OntologyResetSettings', () => {
  it('keeps the last clear’s Undo in the row, read from the folder, on a map that is empty', async () => {
    const onDisk = folder('', {
      '.ontology-atlas': { removed: { '20261117-093005': { 'old.md': 'element' }, '20261118-093005': { 'project.md': 'project', domains: { 'orders.md': 'domain' } } } },
    }) as { getDirectoryHandle: (name: string) => Promise<unknown> };
    state.handle.getDirectoryHandle.mockImplementation(onDisk.getDirectoryHandle);
    state.docs = [doc('README.md', 'vault-readme')];
    mount();
    const undo = await screen.findByTestId('app-settings-reset-undo');
    expect(screen.getByTestId('app-settings-reset')).toHaveTextContent(/2 concept documents/);
    expect(screen.queryByTestId('app-settings-reset-open')).not.toBeInTheDocument();

    fireEvent.click(undo);

    await waitFor(() => expect(state.toast.show).toHaveBeenCalledWith('Put back 2 concept documents.', 'success'));
    expect(state.undone).toHaveBeenCalledWith(state.handle, ['domains/orders.md', 'project.md'], '20261118-093005', expect.anything());
    // The clear's own toast, wherever it still stands, no longer offers the same Undo.
    expect(state.toast.dismiss).toHaveBeenCalledWith('concepts-cleared');
  });

  it('says how many came back and how many did not', async () => {
    const onDisk = folder('', { '.ontology-atlas': { removed: { '20261118-093005': { 'a.md': 'element', 'b.md': 'element' } } } }) as { getDirectoryHandle: (name: string) => Promise<unknown> };
    state.handle.getDirectoryHandle.mockImplementation(onDisk.getDirectoryHandle);
    state.docs = [];
    state.undone.mockResolvedValueOnce({ restored: ['a.md'], skipped: [], failed: ['b.md'], failure: new Error('locked') });
    mount();
    fireEvent.click(await screen.findByTestId('app-settings-reset-undo'));
    await waitFor(() => expect(state.toast.show).toHaveBeenCalledWith('Put back 1; 1 could not be put back and stay in .ontology-atlas/removed/.', 'warning'));
    expect(screen.getByTestId('app-settings-reset-undo')).toBeInTheDocument();
  });

  it('offers no Undo for a document whose place holds a file again', async () => {
    const onDisk = folder('', { '.ontology-atlas': { removed: { '20261118-093005': { 'project.md': 'project' } } } }) as { getDirectoryHandle: (name: string) => Promise<unknown> };
    state.handle.getDirectoryHandle.mockImplementation(onDisk.getDirectoryHandle);
    state.docs = [doc('project.md', 'project')];
    mount();
    await waitFor(() => expect(state.handle.getDirectoryHandle).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done));
    expect(screen.getByTestId('app-settings-reset-open')).toBeInTheDocument();
    expect(screen.queryByTestId('app-settings-reset-undo')).not.toBeInTheDocument();
  });

  it('is hidden when the folder holds no concept document', () => {
    state.docs = [doc('README.md', 'vault-readme'), doc('wiki/page.md', 'document'), doc('notes/plain.md')];
    mount();
    expect(screen.queryByTestId('app-settings-reset')).not.toBeInTheDocument();
  });

  it('asks with the concept count and moves nothing on Cancel', async () => {
    state.docs = [doc('project.md', 'project'), doc('domains/orders.md', 'domain'), doc('wiki/page.md', 'document')];
    mount();
    fireEvent.click(screen.getByTestId('app-settings-reset-open'));
    const dialog = await screen.findByTestId('app-settings-reset-dialog');
    expect(dialog).toHaveTextContent(/\b2\b/);
    fireEvent.click(screen.getByTestId('app-settings-reset-cancel'));
    await waitFor(() => expect(screen.queryByTestId('app-settings-reset-dialog')).not.toBeInTheDocument());
    expect(state.handle.getFileHandle).not.toHaveBeenCalled();
    expect(state.handle.removeEntry).not.toHaveBeenCalled();
    expect(state.refresh).not.toHaveBeenCalled();
  });

  it('counts the documents as they go, and offers no Cancel it could not keep', async () => {
    state.docs = [doc('project.md', 'project'), doc('domains/orders.md', 'domain')];
    mount();
    fireEvent.click(screen.getByTestId('app-settings-reset-open'));
    fireEvent.click(await screen.findByTestId('app-settings-reset-confirm'));
    await waitFor(() => expect(screen.getByTestId('app-settings-reset-confirm')).toHaveTextContent('Clearing: 1 of 2'));
    expect(screen.queryByTestId('app-settings-reset-cancel')).not.toBeInTheDocument();
    state.finishClear();
    await waitFor(() => expect(screen.queryByTestId('app-settings-reset-dialog')).not.toBeInTheDocument());
  });
});
