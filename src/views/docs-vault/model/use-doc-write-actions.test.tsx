import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimilarTitleReply, SimilarTitleRequest } from '@/shared/lib/open-vault/open-vault-protocol';
import type { ValidationQuestion } from '@/shared/lib/open-vault/validation-protocol';

const localVault = vi.hoisted(() => ({
  fileHandles: new Map<string, { getFile(): Promise<File> }>(),
  saveDoc: vi.fn(async () => {}),
  createDoc: vi.fn(async () => {}),
  createNodeDoc: vi.fn(async () => ({ slug: 'capabilities/legacy-flow', text: '' })),
  renameDoc: vi.fn(),
  deleteDoc: vi.fn(),
}));
const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }));
const nearTitle = vi.hoisted(() => ({
  asked: [] as Array<{ request: SimilarTitleRequest; answer: (reply: SimilarTitleReply) => void; refuse: (code: string) => void }>,
}));

vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: null }),
  useOpenVaultRevisionState: () => ({
    status: 'acknowledged',
    revision: {
      identity: { openId: 1, revision: 1 },
      nodes: [],
      documents: [
        { slug: 'capabilities/other', title: 'Other' },
        { slug: 'capabilities/legacy', title: 'Legacy' },
      ],
      projects: [],
      renew: async () => false,
    },
  }),
}));
vi.mock('@/shared/lib/open-vault/tauri-open-vault', () => ({
  findSimilarOpenVaultTitle: (request: SimilarTitleRequest) =>
    new Promise<SimilarTitleReply>((answer, refuse) => {
      nearTitle.asked.push({ request, answer, refuse });
    }),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-edit')>()),
  editorSlug: async (title: string) => `capabilities/${title.toLowerCase().replaceAll(' ', '-')}`,
}));
/** The open document's text on disk, whose headings Rust answers. */
const held = vi.hoisted(() => ({ text: '' }));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-validation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/open-vault/tauri-open-vault-validation')>()),
  askValidation: async (_at: unknown, question: ValidationQuestion) =>
    (await (await import('@/tests/helpers/held-judgement')).heldJudgement({ 'capabilities/legacy': held.text })).ask(question),
}));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session')>()),
  useAskOpenFolder: () => (ask: (at: unknown) => Promise<unknown>) => ask({ openId: 1, revision: 1 }),
  useLocalVault: () => localVault,
  useLocalVaultState: () => localVault,
  useLocalVaultActions: () => localVault,
  useVaultSessionIdentityScope: () => 'local:shop',
  useDocumentDraftScope: () => 'folder:shop',
  useArrivingVaultIdentityScope: () => null,
}));
vi.mock('use-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => Object.assign((key: string) => key, { has: () => true, raw: (key: string) => key }),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: vi.fn() }) };
});
const saveTextFile = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/shared/ui', () => ({ useToast: () => toast }));
vi.mock('@/features/save-text-file', () => ({ useSaveTextFile: () => saveTextFile }));
vi.mock('@/widgets/docs-vault', async () => ({
  pushRecentDoc: vi.fn(),
  moveEditorDraft: vi.fn(async () => {}),
}));

const { useDocWriteActions } = await import('./use-doc-write-actions');
const { useQuerySlugVerdict } = await import('./use-query-slug-verdict');

const SLUG = 'capabilities/legacy';

function renderActions() {
  const doc = { slug: SLUG, path: `${SLUG}.md`, title: 'Legacy', frontmatter: {}, mtime: 1000 };
  return renderHook(() =>
    useDocWriteActions({
      address: { writeAddress: vi.fn(), generalDocsAddress: '/docs/' } as never,
      vault: { manifest: { docs: [doc], backlinkSources: {} }, docsBySlug: new Map([[SLUG, doc]]), selectedSlug: SLUG, selectedDoc: doc, takeSelected: vi.fn() } as never,
      src: { recentKey: 'local', rememberRecent: vi.fn(), replaceInLists: vi.fn() } as never,
      appTouchedSlugsRef: { current: new Set<string>() } as never,
      access: { canEditCurrent: true, setWriteOnOpen: () => undefined } as never,
      setAdvancedOpen: vi.fn(),
      closePopovers: vi.fn(),
    }),
  );
}

describe('inserting a table of contents', () => {
  it('refuses a document that is not UTF-8 and says why, so its bytes stay', async () => {
    const legacy = Uint8Array.from([...new TextEncoder().encode('# Legacy\n\n## Part\n\n'), 0xb0, 0xe1, 0x0a]);
    held.text = '# Legacy\n\n## Part\n';
    localVault.fileHandles.set(SLUG, { getFile: async () => new File([legacy], 'legacy.md', { lastModified: 1000 }) });
    const { result } = renderActions();

    await act(async () => {
      await result.current.handleInsertToc();
    });

    expect(localVault.saveDoc).not.toHaveBeenCalled();
    expect(toast.show).toHaveBeenCalledWith('not-utf8', 'error');
  });

  it('saves a new table of contents over the exact text it replaced the old one in', async () => {
    localVault.saveDoc.mockClear();
    const oldToc = '<!-- toc:start -->\n## Old contents\n<!-- toc:end -->\n';
    const raw = `---\ntitle: Legacy\n---\n\n${oldToc}# Legacy\n\n## Part\n\nBody.\n`;
    held.text = raw;
    localVault.fileHandles.set(SLUG, { getFile: async () => new File([raw], 'legacy.md', { lastModified: 1000 }) });
    const { result } = renderActions();

    await act(async () => {
      await result.current.handleInsertToc();
    });

    expect(localVault.saveDoc).toHaveBeenCalledTimes(1);
    const [slug, next, options] = localVault.saveDoc.mock.calls[0] as unknown as [string, string, unknown];
    expect(slug).toBe(SLUG);
    expect(next.match(/<!-- toc:start -->/g)).toHaveLength(1);
    expect(options).toEqual({ expectedText: raw });
  });

  it('puts the list under the title, and offers to take it back', async () => {
    localVault.saveDoc.mockClear();
    localVault.saveDoc.mockImplementationOnce((async (_slug: string, next: string) => next) as never);
    toast.show.mockClear();
    const raw = '---\ntitle: Legacy\n---\n\n# Legacy\n\nIntro.\n\n## Part\n';
    held.text = raw;
    localVault.fileHandles.set(SLUG, { getFile: async () => new File([raw], 'legacy.md', { lastModified: 1000 }) });
    const { result } = renderActions();

    await act(async () => {
      await result.current.handleInsertToc();
    });

    const [, next] = localVault.saveDoc.mock.calls[0] as unknown as [string, string];
    expect(next).toMatch(/^---\ntitle: Legacy\n---\n\n# Legacy\n\n<!-- toc:start -->[\s\S]*<!-- toc:end -->\n\nIntro\./);
    expect(toast.show).toHaveBeenCalledWith('dialog.tocInserted', 'success', expect.objectContaining({ label: 'manualWrite.undo' }), expect.anything());
  });

  it('writes the same text when it is refreshed over a table it made', async () => {
    const insertInto = async (raw: string): Promise<string> => {
      localVault.saveDoc.mockClear();
      held.text = raw;
      localVault.fileHandles.set(SLUG, { getFile: async () => new File([raw], 'legacy.md', { lastModified: 1000 }) });
      const { result } = renderActions();
      await act(async () => {
        await result.current.handleInsertToc();
      });
      return (localVault.saveDoc.mock.calls[0] as unknown as [string, string])[1];
    };
    const first = await insertInto('---\ntitle: Legacy\n---\n\n# Legacy\n\n## Part\n\nBody.\n');
    expect(first).toContain('- [Part](#part)');
    expect(await insertInto(first)).toBe(first);
  });
});

describe('creating a document next to a concept of a near title', () => {
  beforeEach(() => {
    toast.show.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    nearTitle.asked.length = 0;
    localVault.createNodeDoc.mockClear();
  });

  it('writes the document without asking once 400 ms pass with no answer', async () => {
    vi.useFakeTimers();
    const { result } = renderActions();
    let refusal: string | undefined = 'pending';
    await act(async () => {
      const created = result.current.handleCreateNewDocWithKind('capability', 'Legacy flow');
      await vi.advanceTimersByTimeAsync(399);
      expect(localVault.createNodeDoc).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      refusal = await created;
    });
    expect(refusal).toBeUndefined();
    expect(localVault.createNodeDoc.mock.calls).toEqual([[{ kind: 'capability', title: 'Legacy flow', displayNames: [{ locale: 'en', name: 'Legacy flow' }], createdBy: 'human' }]]);
    expect(result.current.pendingSimilarDoc).toBeNull();
  });

  it('asks to open the existing document when Rust finds one within 400 ms', async () => {
    const { result } = renderActions();
    await act(async () => {
      const created = result.current.handleCreateNewDocWithKind('capability', 'Legacy flows');
      await vi.waitFor(() => expect(nearTitle.asked).toHaveLength(1));
      const [check] = nearTitle.asked;
      // Asked of the documents, so a closer concept without one cannot be the answer.
      expect(check?.request.list).toBe('documents');
      check?.answer({ stamp: check.request.stamp, found: { position: 1, score: 1 } });
      await created;
    });
    expect(localVault.createNodeDoc).not.toHaveBeenCalled();
    expect(result.current.pendingSimilarDoc?.match).toEqual({ slug: SLUG, title: 'Legacy' });
  });

  it('creates with no error text when the check fails', async () => {
    const { result } = renderActions();
    let refusal: string | undefined = 'pending';
    await act(async () => {
      const created = result.current.handleCreateNewDocWithKind('capability', 'Legacy flow');
      await vi.waitFor(() => expect(nearTitle.asked).toHaveLength(1));
      nearTitle.asked[0]?.refuse('search-failed');
      refusal = await created;
    });
    expect(refusal).toBeUndefined();
    expect(toast.show).not.toHaveBeenCalledWith(expect.anything(), 'error');
    expect(localVault.createNodeDoc).toHaveBeenCalledTimes(1);
  });
});

describe('a write that takes the open document off the folder', () => {
  const docOf = (slug: string, mtime = 1000) => ({ slug, path: `${slug}.md`, title: 'Legacy', frontmatter: {}, mtime });

  /** The document page's address verdict beside its write actions, over a folder whose documents `setSlugs` and `setMtime` replace. */
  function renderPage() {
    return renderHook(() => {
      const [slugs, setSlugs] = useState<string[]>([SLUG]);
      const [query, setQuery] = useState<string | null>(SLUG);
      const [mtime, setMtime] = useState(1000);
      const docs = slugs.map((slug) => docOf(slug, mtime));
      const docsBySlug = new Map(docs.map((doc) => [doc.slug, doc]));
      const address = { writeAddress: ({ slug }: { slug: string | null }) => setQuery(slug), generalDocsAddress: '/docs/' } as never;
      const vault = { manifest: { docs, backlinkSources: {} }, docsBySlug, normalizedQuerySlug: query, selectedSlug: SLUG, selectedDoc: docOf(SLUG, mtime), takeSelected: vi.fn() } as never;
      const src = { recentKey: 'local', vaultScopeSettled: true, rememberRecent: vi.fn(), replaceInLists: vi.fn() } as never;
      const { missingQuerySlug, appTouchedSlugsRef } = useQuerySlugVerdict({ address, vault, src });
      const actions = useDocWriteActions({
        address, vault, src, appTouchedSlugsRef, access: { canEditCurrent: true, setWriteOnOpen: () => undefined } as never, setAdvancedOpen: vi.fn(), closePopovers: vi.fn(),
      });
      return { actions, missingQuerySlug, query, setSlugs, setMtime };
    });
  }

  it('deletes the document the question was about, not one an agent wrote while it stood open', async () => {
    const { result } = renderPage();
    localVault.deleteDoc.mockReset().mockResolvedValue(undefined);
    act(() => result.current.actions.handleDeleteCurrent());
    act(() => result.current.setMtime(2000));
    await act(() => result.current.actions.confirmDelete());
    expect(localVault.deleteDoc).toHaveBeenCalledWith(SLUG, { expectedMtime: 1000 });
  });

  it.each([
    { name: 'a rename', after: ['capabilities/renamed', 'domains/kept'], query: 'capabilities/renamed' },
    { name: 'a delete', after: ['domains/kept'], query: null },
  ])('reports no missing document when the folder shows $name before its answer', async ({ name, after, query }) => {
    const { result } = renderPage();
    let answer: () => void = () => undefined;
    const write = () => new Promise<void>((resolve) => { answer = resolve; });
    localVault.renameDoc.mockImplementation(write);
    localVault.deleteDoc.mockImplementation(write);
    act(() => (name === 'a rename' ? result.current.actions.handleRenameCurrent() : result.current.actions.handleDeleteCurrent()));
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = name === 'a rename' ? result.current.actions.confirmRename('capabilities/renamed') : result.current.actions.confirmDelete();
    });
    await vi.waitFor(() => expect(name === 'a rename' ? localVault.renameDoc : localVault.deleteDoc).toHaveBeenCalled());
    act(() => result.current.setSlugs(after));
    expect(result.current.missingQuerySlug).toBeNull();
    await act(async () => {
      answer();
      await done;
    });
    expect(result.current.missingQuerySlug).toBeNull();
    expect(result.current.query).toBe(query);
  });
});

describe('the same notice and Undo as on the map', () => {
  const lastToast = () => toast.show.mock.calls.at(-1) as [string, string, { label: string; onClick: () => void }];
  const fileOf = (text: string) => ({ getFile: async () => new File([text], 'legacy.md', { lastModified: 1000 }) });
  afterEach(() => localVault.fileHandles.clear());

  it('puts a deleted document back as it was, a byte order mark and a missing uid included', async () => {
    const text = '\uFEFF---\r\nkind: capability\r\n---\r\n# Legacy\r\n';
    localVault.deleteDoc.mockReset().mockImplementation(async (slug: string) => void localVault.fileHandles.delete(slug));
    localVault.fileHandles.set(SLUG, fileOf(text));
    const { result } = renderActions();
    act(() => result.current.handleDeleteCurrent());
    await act(() => result.current.confirmDelete());
    expect(lastToast()).toEqual(['conceptEdit.deleted', 'success', { label: 'manualWrite.undo', onClick: expect.any(Function), undoes: true }, { offer: `document:${SLUG}` }]);
    await act(async () => {
      lastToast()[2].onClick();
      await vi.waitFor(() => expect(localVault.createDoc).toHaveBeenCalledWith(SLUG, text, { isEdit: false, isRestore: true }));
    });
  });

  it('writes the domain asked for, and takes the new document back off the folder', async () => {
    localVault.deleteDoc.mockReset().mockResolvedValue(undefined);
    localVault.createNodeDoc.mockClear();
    const { result } = renderActions();
    await act(async () => {
      const created = result.current.handleCreateNewDocWithKind('capability', 'Legacy flow', 'domains/orders');
      await vi.waitFor(() => expect(nearTitle.asked.length).toBeGreaterThan(0));
      nearTitle.asked.at(-1)?.refuse('search-failed');
      await created;
    });
    expect(localVault.createNodeDoc).toHaveBeenCalledWith({ kind: 'capability', title: 'Legacy flow', domain: 'domains/orders', displayNames: [{ locale: 'en', name: 'Legacy flow' }], createdBy: 'human' });
    expect(lastToast()[0]).toBe('createNode.toastCreated');
    localVault.fileHandles.set('capabilities/legacy-flow', fileOf(''));
    await act(async () => {
      lastToast()[2].onClick();
      await vi.waitFor(() => expect(localVault.deleteDoc).toHaveBeenCalledWith('capabilities/legacy-flow', { expectedText: '' }));
    });
  });
});
