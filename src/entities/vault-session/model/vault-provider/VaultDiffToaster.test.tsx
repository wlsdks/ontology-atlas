import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Risk path — the surface that tells the user about vault changes detected by polling.
 *
 * This component causes no data loss itself (it is a pure notification), but misjudging the first
 * load as a "change" (a false positive) shows a wrong "Edited: …" toast on every vault open, while
 * missing a real external edit lets the user keep editing a silently stale screen and discover the
 * conflict late. So the baseline-versus-diff boundary is the core risk path.
 */

const localVaultMocks = vi.hoisted(() => ({
  useLocalVault: vi.fn(),
}));

// A session with no refused save has nothing on its conflict record; the D5 case below
// supplies its own.
vi.mock('./local-vault-context', () => {
  const readVault = () => ({
    consumeReportedConflicts: () => new Set<string>(),
    ...localVaultMocks.useLocalVault(),
  });
  return {
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async (original) => ({ ...(await original<object>()), useNavigate: () => navigate }));

const toastMocks = vi.hoisted(() => ({
  show: vi.fn((...told: [message: string, tone?: string, action?: { label: string; onClick: () => void }, options?: { offer?: string; description?: string }]) => `id of ${told[0]}`),
  dismiss: vi.fn(),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({
  ...(await original<object>()),
  getTauriVaultRootPath: (handle: { rootPath?: string }) => handle.rootPath,
}));

vi.mock('@/shared/ui/toast/toast', () => ({
  useToast: () => ({ show: toastMocks.show, dismiss: toastMocks.dismiss }),
}));

// `VaultDiffToaster` assembles its text from `featuresMisc.vaultDiffToaster.*` (diff-manifest.ts
// returns structure only). **The real Korean message strings** go in here verbatim — if the copy
// exposes a slug again, it appears in the result string that passes through this mock, and the
// contract tests below catch it.
const KO_MESSAGES: Record<string, string> = {
  'vaultDiffToaster.added': '밖에서 추가됨: {name}',
  'vaultDiffToaster.addedKind': '밖에서 추가된 {kind}: {name}',
  'vaultDiffToaster.edited': '밖에서 바뀜: {name}',
  'vaultDiffToaster.editedKind': '밖에서 바뀐 {kind}: {name}',
  'vaultDiffToaster.removed': '밖에서 삭제됨: {name}',
  'vaultDiffToaster.removedKind': '밖에서 삭제된 {kind}: {name}',
  'vaultDiffToaster.outsideMany': '밖에서 문서 {count}개가 바뀌었어요',
  'vaultDiffToaster.openRecent': '최근 순으로 보기',
  'vaultDiffToaster.open': '문서 열기',
  'vaultDiffToaster.digestAdded': '{breakdown} 추가',
  'vaultDiffToaster.digestModified': '{breakdown} 편집',
  'vaultDiffToaster.digestRemoved': '{count}개 삭제',
  'vaultDiffToaster.digestKindItem': '{kind} {count}',
  'vaultDiffToaster.digestKindOther': '그 외 {count}',
  'vaultDiffToaster.digestKindPlain': '{count}개',
  'vaultDiffToaster.digestKindJoin': ' · ',
  'vaultDiffToaster.digestJoin': ', ',
  'kinds.project': '프로젝트',
  'kinds.domain': '도메인',
  'kinds.capability': '역량',
  'kinds.element': '요소',
  'kinds.document': '문서',
  'kinds.unknown': '기타',
  'kinds.vault-readme': '저장소 안내',
};

vi.mock('use-intl', () => ({
  useLocale: () => 'ko',
  useTranslations: (namespace: string) => (key: string, vars?: Record<string, unknown>) => {
    const template = KO_MESSAGES[`${namespace.split('.').pop()}.${key}`];
    if (!template) return key;
    return template.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? ''));
  },
}));

import { showDocument } from '@/entities/docs-vault';
import { openAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';

import { VaultDiffToaster } from './VaultDiffToaster';

type TestDoc = {
  slug: string;
  mtime?: number;
  title?: string;
  frontmatter?: Record<string, unknown>;
};

function manifestWith(docs: TestDoc[]) {
  return {
    version: '1',
    generatedAt: '',
    docs,
    backlinksDetail: {},
    tags: {},
    tree: { name: 'root', path: '', type: 'dir' as const },
  };
}

const OPENS = { label: '문서 열기', onClick: expect.any(Function) };

/** The last string that reached the screen. */
function lastMessage(): string {
  const calls = toastMocks.show.mock.calls;
  return String(calls[calls.length - 1]?.[0] ?? '');
}

/** What the last notice counts, under its sentence. */
const lastBreakdown = () => toastMocks.show.mock.calls.at(-1)?.[3]?.description;

afterEach(() => {
  vi.clearAllMocks();
});

describe('VaultDiffToaster', () => {
  it('saves only a baseline on the first load and raises no toast (false-positive guard)', () => {
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'a', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });

    render(<VaultDiffToaster />);

    expect(toastMocks.show).not.toHaveBeenCalled();
  });

  it('records a new baseline when another folder opens, so its files are not reported as added', () => {
    const first = { name: 'first' };
    const second = { name: 'second' };
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle: first,
      manifest: manifestWith([{ slug: 'a', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    const { rerender } = render(<VaultDiffToaster />);
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle: second,
      manifest: manifestWith([{ slug: 'x', mtime: 1000 }, { slug: 'y', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).not.toHaveBeenCalled();

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle: second,
      manifest: manifestWith([{ slug: 'x', mtime: 1000 }, { slug: 'y', mtime: 1000 }, { slug: 'z', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).toHaveBeenCalledWith('밖에서 추가됨: z', 'info', OPENS);
  });

  it('raises no toast for the line a finished wiki check appends to the wiki log', () => {
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'wiki/_log', mtime: 1000 }, { slug: 'wiki/a', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    const { rerender } = render(<VaultDiffToaster />);
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'wiki/_log', mtime: 2000 }, { slug: 'wiki/a', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).not.toHaveBeenCalled();
  });

  it('raises no toast for the organization read log or template, and still does for a document changed from outside', () => {
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'organization/_template', mtime: 1000 }, { slug: 'organization/roles/lead', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    const { rerender } = render(<VaultDiffToaster />);
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([
        { slug: 'organization/_template', mtime: 2000 },
        { slug: 'organization/_log', mtime: 2000 },
        { slug: 'organization/roles/lead', mtime: 1000 },
      ]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).not.toHaveBeenCalled();

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([
        { slug: 'organization/_template', mtime: 2000 },
        { slug: 'organization/_log', mtime: 3000 },
        { slug: 'organization/roles/lead', mtime: 3000 },
      ]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).toHaveBeenCalledTimes(1);
    expect(String(toastMocks.show.mock.calls[0]?.[0])).toContain('lead');
  });

  it('raises an added toast when a new slug appears on the second load', () => {
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'a', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    const { rerender } = render(<VaultDiffToaster />);
    expect(toastMocks.show).not.toHaveBeenCalled();

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([
        { slug: 'a', mtime: 1000 },
        { slug: 'b', mtime: 1000 },
      ]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    rerender(<VaultDiffToaster />);

    expect(toastMocks.show).toHaveBeenCalledWith('밖에서 추가됨: b', 'info', OPENS);
  });

  it('says an existing document changed outside, in a neutral tone, and opens it, for an existing slug whose mtime alone increased', () => {
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'a', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    const { rerender } = render(<VaultDiffToaster />);

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'a', mtime: 2000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    rerender(<VaultDiffToaster />);

    expect(toastMocks.show).toHaveBeenCalledWith('밖에서 바뀜: a', 'info', OPENS);
    toastMocks.show.mock.calls[0]?.[2]?.onClick();
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/$locale/docs/', search: { slug: 'a' } }));
  });

  it('makes no diff judgement unless status is loaded (loading, permission-needed, and so on)', () => {
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loading',
      manifest: manifestWith([{ slug: 'a', mtime: 1000 }]),
    });
    const { rerender } = render(<VaultDiffToaster />);

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loading',
      manifest: manifestWith([{ slug: 'a', mtime: 9999 }]),
    });
    rerender(<VaultDiffToaster />);

    expect(toastMocks.show).not.toHaveBeenCalled();
  });

  it('does nothing safely when the manifest is null', () => {
    localVaultMocks.useLocalVault.mockReturnValue({ status: 'loaded', manifest: null, consumeSelfWrittenSlugs: () => new Set() });

    expect(() => render(<VaultDiffToaster />)).not.toThrow();
    expect(toastMocks.show).not.toHaveBeenCalled();
  });

  it('excludes slugs the app wrote itself from diff toasts (the four-toast bootstrap friction)', () => {
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'a', mtime: 1000 }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    const { rerender } = render(<VaultDiffToaster />);

    // Bootstrap wrote b and c, an external agent wrote d, then a reload — the app's own writes (b/c)
    // stay silent and only the external change (d) is toasted.
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([
        { slug: 'a', mtime: 1000 },
        { slug: 'b', mtime: 1000 },
        { slug: 'c', mtime: 1000 },
        { slug: 'd', mtime: 1000 },
      ]),
      consumeSelfWrittenSlugs: () => new Set(['b', 'c']),
    });
    rerender(<VaultDiffToaster />);

    expect(toastMocks.show).toHaveBeenCalledTimes(1);
    expect(toastMocks.show).toHaveBeenCalledWith('밖에서 추가됨: d', 'info', OPENS);
  });

  it('says nothing of what an agent turn of this app wrote or removed, and still reports a later outside edit', () => {
    const handle = { rootPath: '/folder-of-the-turn' };
    const show = (mtime: number, deletedAt?: number) => localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle,
      manifest: manifestWith([{ slug: 'capabilities/pay', mtime }]),
      agentActivityLog: { kind: 'read', entries: deletedAt ? [{ at: new Date(deletedAt).toISOString(), tool: 'delete_concept' }] : [] },
      consumeSelfWrittenSlugs: () => new Set(),
    });
    show(1_000);
    const { rerender } = render(<VaultDiffToaster />);

    const close = openAppWriteWindow('/folder-of-the-turn');
    const during = Date.now();
    close();
    show(during, during);
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).not.toHaveBeenCalled();

    show(during + 60_000);
    rerender(<VaultDiffToaster />);
    expect(lastMessage()).toBe('밖에서 바뀜: pay');
  });

  it('uses up the mark of a file an open window covers, so the next outside edit of it is told', () => {
    const marks = new Set(['organization/roles/lead']);
    const show = (mtime: number) => localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle,
      manifest: manifestWith([{ slug: 'organization/roles/lead', mtime }]),
      consumeSelfWrittenSlugs: (changed: ReadonlySet<string>) => new Set([...changed].filter((slug) => marks.delete(slug))),
    });
    const handle = { rootPath: '/marked-inside-a-turn' };
    show(1_000);
    const { rerender } = render(<VaultDiffToaster />);
    const close = openAppWriteWindow('/marked-inside-a-turn');
    const during = Date.now();
    close();
    show(during);
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).not.toHaveBeenCalled();
    show(during + 3_600_000);
    rerender(<VaultDiffToaster />);
    expect(lastMessage()).toBe('밖에서 바뀜: lead');
  });

  it('tells an outside edit of one document made while the app wrote another', () => {
    const handle = { rootPath: '/one-document-written' };
    const show = (mtime: number) => localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle,
      manifest: manifestWith([{ slug: 'ruled', mtime }, { slug: 'other', mtime }]),
      consumeSelfWrittenSlugs: () => new Set(),
    });
    show(1_000);
    const { rerender } = render(<VaultDiffToaster />);
    const close = openAppWriteWindow('/one-document-written', 'ruled');
    const during = Date.now();
    close();
    show(during);
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).toHaveBeenCalledTimes(1);
    expect(lastMessage()).toBe('밖에서 바뀜: other');
  });

  it('consumes a self-write record once and keeps a later external edit of the same slug and other additions', () => {
    let suppressOwn = false;
    const consumeSelfWrittenSlugs = () => {
      const consumed = suppressOwn ? new Set(['wiki/answer']) : new Set<string>();
      suppressOwn = false;
      return consumed;
    };
    suppressOwn = true;
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded', manifest: manifestWith([{ slug: 'seed', mtime: 1 }]), consumeSelfWrittenSlugs,
    });
    const { rerender } = render(<VaultDiffToaster />);

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded', manifest: manifestWith([{ slug: 'seed', mtime: 1 }, { slug: 'wiki/answer', mtime: 2 }, { slug: 'external', mtime: 2 }]), consumeSelfWrittenSlugs,
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).toHaveBeenCalledTimes(1);
    expect(toastMocks.show).toHaveBeenLastCalledWith('밖에서 추가됨: external', 'info', OPENS);

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded', manifest: manifestWith([{ slug: 'seed', mtime: 1 }, { slug: 'wiki/answer', mtime: 3 }, { slug: 'external', mtime: 2 }]), consumeSelfWrittenSlugs,
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).toHaveBeenCalledTimes(2);
    expect(toastMocks.show).toHaveBeenLastCalledWith('밖에서 바뀜: answer', 'info', OPENS);
  });

  it('a change a refused save already reported raises no second notice; the next one does', () => {
    const conflicts = new Map([['capabilities/doctor', 2000]]);
    const consumeReportedConflicts = (observed: ReadonlyMap<string, number | null>) => {
      const reported = new Set<string>();
      for (const [slug, mtime] of observed) {
        const at = conflicts.get(slug);
        if (at === undefined) continue;
        conflicts.delete(slug);
        if (at === mtime) reported.add(slug);
      }
      return reported;
    };
    const doctor = { title: '에이전트 환경 진단', frontmatter: { kind: 'capability' } };
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'capabilities/doctor', mtime: 1000, ...doctor }]),
      consumeSelfWrittenSlugs: () => new Set(),
      consumeReportedConflicts,
    });
    const { rerender } = render(<VaultDiffToaster />);

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'capabilities/doctor', mtime: 2000, ...doctor }]),
      consumeSelfWrittenSlugs: () => new Set(),
      consumeReportedConflicts,
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).not.toHaveBeenCalled();

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'capabilities/doctor', mtime: 3000, ...doctor }]),
      consumeSelfWrittenSlugs: () => new Set(),
      consumeReportedConflicts,
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).toHaveBeenCalledWith('밖에서 바뀐 역량: 에이전트 환경 진단', 'info', OPENS);
  });

  it('keeps a self-write reservation through an empty diff and consumes it once, only when that file arrives', () => {
    const pending = new Set(['wiki/native-create']);
    const consumeSelfWrittenSlugs = (observed: ReadonlySet<string>) => {
      const consumed = new Set<string>();
      for (const slug of observed) {
        if (!pending.delete(slug)) continue;
        consumed.add(slug);
      }
      return consumed;
    };
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'seed', mtime: 1 }]),
      consumeSelfWrittenSlugs,
    });
    const { rerender } = render(<VaultDiffToaster />);

    // An unstable provider/toast object can rerender before the native create promise
    // resolves. With no observed diff, that render must not consume the reservation.
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([{ slug: 'seed', mtime: 1 }]),
      consumeSelfWrittenSlugs,
    });
    rerender(<VaultDiffToaster />);
    expect(pending).toEqual(new Set(['wiki/native-create']));

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([
        { slug: 'seed', mtime: 1 },
        { slug: 'wiki/native-create', mtime: 2 },
        { slug: 'wiki/external', mtime: 2 },
      ]),
      consumeSelfWrittenSlugs,
    });
    rerender(<VaultDiffToaster />);
    expect(pending.size).toBe(0);
    expect(toastMocks.show).toHaveBeenCalledTimes(1);
    expect(toastMocks.show).toHaveBeenLastCalledWith('밖에서 추가됨: external', 'info', OPENS);

    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([
        { slug: 'seed', mtime: 1 },
        { slug: 'wiki/native-create', mtime: 3 },
        { slug: 'wiki/external', mtime: 2 },
      ]),
      consumeSelfWrittenSlugs,
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).toHaveBeenCalledTimes(2);
    expect(toastMocks.show).toHaveBeenLastCalledWith('밖에서 바뀜: native-create', 'info', OPENS);
  });

  describe('a notice follows the disk', () => {
    const handle = { rootPath: '/followed-folder' };
    const seed = { slug: 'seed', mtime: 1 };
    const pay = (mtime: number) => ({ slug: 'capabilities/pay', mtime, title: 'Pay', frontmatter: { kind: 'capability' } });
    function follow(first: TestDoc[]) {
      const hold = (docs: TestDoc[], entries: { at: string; tool: string }[] = []) => localVaultMocks.useLocalVault.mockReturnValue({
        status: 'loaded', handle, manifest: manifestWith(docs), consumeSelfWrittenSlugs: () => new Set(),
        agentActivityLog: { kind: 'read', entries },
      });
      hold(first);
      const { rerender } = render(<VaultDiffToaster />);
      return (docs: TestDoc[], entries?: { at: string; tool: string }[]) => {
        hold(docs, entries);
        rerender(<VaultDiffToaster />);
      };
    }

    it('says a document added outside is gone again, and no longer offers to open it', () => {
      const read = follow([seed]);
      read([seed, pay(5)]);
      expect(lastMessage()).toBe('밖에서 추가된 역량: Pay');
      read([seed]);
      expect(toastMocks.dismiss).toHaveBeenCalledWith('id of 밖에서 추가된 역량: Pay');
      expect(toastMocks.show).toHaveBeenLastCalledWith('밖에서 삭제된 역량: Pay', 'info', undefined);
    });

    it('says the same of a document changed outside', () => {
      const read = follow([seed, pay(5)]);
      read([seed, pay(9)]);
      read([seed]);
      expect(toastMocks.dismiss).toHaveBeenCalledWith('id of 밖에서 바뀐 역량: Pay');
      expect(lastMessage()).toBe('밖에서 삭제된 역량: Pay');
    });

    it('withdraws the removal once the document is back', () => {
      const read = follow([seed, pay(5)]);
      read([seed, pay(9)]);
      read([seed]);
      read([seed, pay(12)]);
      expect(toastMocks.dismiss).toHaveBeenLastCalledWith('id of 밖에서 삭제된 역량: Pay');
      expect(toastMocks.show).toHaveBeenLastCalledWith('밖에서 추가된 역량: Pay', 'info', OPENS);
    });

    it('only withdraws where the app removed it, or it may have moved', () => {
      const read = follow([seed]);
      read([seed, pay(5)]);
      openAppWriteWindow('/followed-folder', 'capabilities/pay')();
      read([seed]);
      expect(toastMocks.dismiss).toHaveBeenCalledTimes(1);
      expect(toastMocks.show).toHaveBeenCalledTimes(1);

      const moved = follow([seed]);
      moved([seed, { slug: 'a', mtime: 5 }]);
      moved([seed, { slug: 'b', mtime: 5 }]);
      expect(lastMessage()).toBe('밖에서 추가됨: b');
    });

    it('folds news that keeps coming into one notice that counts, and never queues them', () => {
      const docs = (count: number) => [seed, ...Array.from({ length: count }, (_, at) => ({ slug: `elements/e${at}`, mtime: 5, frontmatter: { kind: 'element' } }))];
      const read = follow([seed]);
      read(docs(2));
      expect(toastMocks.show).toHaveBeenCalledTimes(2);
      read(docs(4));
      expect(toastMocks.dismiss.mock.calls).toEqual([['id of 밖에서 추가된 요소: e0'], ['id of 밖에서 추가된 요소: e1']]);
      expect(lastMessage()).toBe('밖에서 문서 4개가 바뀌었어요');
      read(docs(5));
      expect(toastMocks.show).toHaveBeenCalledTimes(4);
      expect(toastMocks.show).toHaveBeenLastCalledWith('밖에서 문서 5개가 바뀌었어요', 'info', { label: '최근 순으로 보기', onClick: expect.any(Function) }, { offer: 'outside-changes', description: '요소 5 추가' });
      read(docs(4));
      expect(lastBreakdown()).toBe('요소 4 추가, 1개 삭제');
    });

    it('offers no opening of the document already on screen', () => {
      const leave = showDocument('capabilities/pay');
      const read = follow([seed, pay(5)]);
      read([seed, pay(9)]);
      expect(toastMocks.show).toHaveBeenLastCalledWith('밖에서 바뀐 역량: Pay', 'info', undefined);
      leave();
      read([seed, pay(12)]);
      expect(toastMocks.show).toHaveBeenLastCalledWith('밖에서 바뀐 역량: Pay', 'info', OPENS);
    });
  });

  describe('contract for the wording: kind plus a human name, not the slug', () => {
    function burst(second: TestDoc[], first: TestDoc[] = [{ slug: 'seed', mtime: 1 }]) {
      localVaultMocks.useLocalVault.mockReturnValue({
        status: 'loaded',
        manifest: manifestWith(first),
        consumeSelfWrittenSlugs: () => new Set(),
      });
      const { rerender } = render(<VaultDiffToaster />);
      localVaultMocks.useLocalVault.mockReturnValue({
        status: 'loaded',
        manifest: manifestWith([...first, ...second]),
        consumeSelfWrittenSlugs: () => new Set(),
      });
      rerender(<VaultDiffToaster />);
    }

    const paymentAuthorization: TestDoc = {
      slug: 'capabilities/payment-authorization',
      mtime: 2000,
      title: 'Payment authorization',
      frontmatter: {
        kind: 'capability',
        display_ko: '결제 승인',
        display_en: 'Payment authorization',
      },
    };

    it('names the kind in plain words and the name by display_<locale>, so neither folder path nor slug appears', () => {
      burst([paymentAuthorization]);

      expect(lastMessage()).toBe('밖에서 추가된 역량: 결제 승인');
      expect(lastMessage()).not.toContain('capabilities/');
      expect(lastMessage()).not.toContain('payment-authorization');
      expect(lastMessage()).not.toContain('/');
    });

    it('says the kind for edits too, since "Edited" alone does not tell what changed', () => {
      const before: TestDoc = { ...paymentAuthorization, mtime: 1000 };
      localVaultMocks.useLocalVault.mockReturnValue({
        status: 'loaded',
        manifest: manifestWith([before]),
        consumeSelfWrittenSlugs: () => new Set(),
      });
      const { rerender } = render(<VaultDiffToaster />);
      localVaultMocks.useLocalVault.mockReturnValue({
        status: 'loaded',
        manifest: manifestWith([paymentAuthorization]),
        consumeSelfWrittenSlugs: () => new Set(),
      });
      rerender(<VaultDiffToaster />);

      expect(lastMessage()).toBe('밖에서 바뀐 역량: 결제 승인');
    });

    it('counts the digest by kind too: "capability 3, element 12 added", not "15 added"', () => {
      const many: TestDoc[] = [
        ...Array.from({ length: 3 }, (_, i) => ({
          slug: `capabilities/c${i}`,
          mtime: 2000,
          title: `역량 ${i}`,
          frontmatter: { kind: 'capability' },
        })),
        ...Array.from({ length: 12 }, (_, i) => ({
          slug: `elements/e${i}`,
          mtime: 2000,
          title: `요소 ${i}`,
          frontmatter: { kind: 'element' },
        })),
      ];
      burst(many);

      expect(lastMessage()).toBe('밖에서 문서 15개가 바뀌었어요');
      expect(lastBreakdown()).toBe('요소 12 · 역량 3 추가');
    });

    it('does not invent a kind when none is found: a single entry has no kind, a group reads "N other"', () => {
      burst([{ slug: 'notes/memo', mtime: 2000, title: '회의 메모' }]);
      expect(lastMessage()).toBe('밖에서 추가됨: 회의 메모');

      toastMocks.show.mockClear();
      burst([
        { slug: 'capabilities/c1', mtime: 2000, title: '역량 1', frontmatter: { kind: 'capability' } },
        { slug: 'notes/n1', mtime: 2000, title: '메모 1' },
        { slug: 'notes/n2', mtime: 2000, title: '메모 2' },
        { slug: 'notes/n3', mtime: 2000, title: '메모 3' },
      ]);
      // The unknown kind is always last regardless of count — with "other" first, what is unknown
      // would be read before what is known.
      expect(lastBreakdown()).toBe('역량 1 · 그 외 3 추가');
    });
  });
});
