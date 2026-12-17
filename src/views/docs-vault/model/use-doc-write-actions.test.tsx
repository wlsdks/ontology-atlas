import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimilarTitleReply, SimilarTitleRequest } from '@/shared/lib/open-vault/open-vault-protocol';

const localVault = vi.hoisted(() => ({
  fileHandles: new Map<string, { getFile(): Promise<File> }>(),
  saveDoc: vi.fn(async () => {}),
  createNodeDoc: vi.fn(async () => ({ slug: 'capabilities/legacy-flow', text: '' })),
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
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session')>()),
  useLocalVault: () => localVault,
  useLocalVaultState: () => localVault,
  useLocalVaultActions: () => localVault,
}));
vi.mock('use-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => Object.assign((key: string) => key, { has: () => true }),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: vi.fn() }) };
});
vi.mock('@/shared/ui', () => ({ useToast: () => toast }));
vi.mock('@/widgets/docs-vault', () => ({
  PINNED_DOCS_STORAGE_PREFIX: 'pinned:',
  RECENT_DOCS_STORAGE_PREFIX: 'recent:',
  pushRecentDoc: vi.fn(),
}));

const { useDocWriteActions } = await import('./use-doc-write-actions');

const SLUG = 'capabilities/legacy';

function renderActions() {
  const doc = { slug: SLUG, path: `${SLUG}.md`, title: 'Legacy', frontmatter: {}, mtime: 1000 };
  return renderHook(() =>
    useDocWriteActions({
      address: { writeAddress: vi.fn(), generalDocsAddress: '/docs/' } as never,
      vault: { manifest: { docs: [doc], backlinkSources: {} }, docsBySlug: new Map([[SLUG, doc]]), selectedSlug: SLUG, selectedDoc: doc } as never,
      src: { recentKey: 'local', rememberRecent: vi.fn(), setRecentSlugs: vi.fn(), setPinnedSlugs: vi.fn() } as never,
      appTouchedSlugsRef: { current: new Set<string>() } as never,
      access: { canEditCurrent: true } as never,
      setAdvancedOpen: vi.fn(),
      closePopovers: vi.fn(),
    }),
  );
}

describe('inserting a table of contents', () => {
  it('refuses a document that is not UTF-8 and says why, so its bytes stay', async () => {
    const legacy = Uint8Array.from([...new TextEncoder().encode('# Legacy\n\n## Part\n\n'), 0xb0, 0xe1, 0x0a]);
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
    expect(localVault.createNodeDoc.mock.calls).toEqual([[{ kind: 'capability', title: 'Legacy flow', displayNames: [] }]]);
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
