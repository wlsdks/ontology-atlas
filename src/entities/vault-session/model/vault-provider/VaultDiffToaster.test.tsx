import { render as rtlRender } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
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

import ko from '../../../../../messages/ko.json';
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

const words = ko.featuresMisc.vaultDiffToaster;

const render = (ui: ReactElement) => rtlRender(ui, {
  wrapper: ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={ko} timeZone="UTC">{children}</IntlProvider>,
});

/** The shipped sentence with its values in place; one that lost the place for a value fails here. */
function say(key: keyof typeof words, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((sentence, [name, value]) => {
    expect(sentence, `${key} says its ${name}`).toContain(`{${name}}`);
    return sentence.replace(`{${name}}`, String(value));
  }, words[key]);
}
const ofKind = (kind: keyof typeof ko.kinds, count: number) => say('digestKindItem', { kind: ko.kinds[kind], count });

const OPENS = { label: words.open, onClick: expect.any(Function) };
/** Every notice of one document stands in that document's box, behind any Undo. */
const NEWS = { offer: expect.stringMatching(/^document:/), waits: true };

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
    expect(toastMocks.show).toHaveBeenCalledWith(say('added', { name: 'z' }), 'info', OPENS, NEWS);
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

    expect(toastMocks.show).toHaveBeenCalledWith(say('edited', { name: 'a' }), 'info', OPENS, NEWS);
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
    expect(lastMessage()).toBe(say('edited', { name: 'pay' }));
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
    expect(lastMessage()).toBe(say('edited', { name: 'lead' }));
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
    expect(lastMessage()).toBe(say('edited', { name: 'other' }));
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
    expect(toastMocks.show).toHaveBeenCalledWith(say('editedKind', { kind: ko.kinds.capability, name: '에이전트 환경 진단' }), 'info', OPENS, NEWS);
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
    expect(toastMocks.show).toHaveBeenLastCalledWith(say('added', { name: 'external' }), 'info', OPENS, NEWS);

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
    expect(toastMocks.show).toHaveBeenLastCalledWith(say('edited', { name: 'native-create' }), 'info', OPENS, NEWS);

    // The app's own edit of a file that is already there is as silent as its creation.
    pending.add('wiki/native-create');
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      manifest: manifestWith([
        { slug: 'seed', mtime: 1 },
        { slug: 'wiki/native-create', mtime: 4 },
        { slug: 'wiki/external', mtime: 2 },
      ]),
      consumeSelfWrittenSlugs,
    });
    rerender(<VaultDiffToaster />);
    expect(toastMocks.show).toHaveBeenCalledTimes(2);
  });

  describe('a notice follows the disk', () => {
    const handle = { rootPath: '/followed-folder' };
    const seed = { slug: 'seed', mtime: 1 };
    const PAY_BOX = 'document:capabilities/pay';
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
      expect(lastMessage()).toBe(say('addedKind', { kind: ko.kinds.capability, name: 'Pay' }));
      read([seed]);
      expect(toastMocks.dismiss).toHaveBeenCalledWith(PAY_BOX);
      expect(toastMocks.show).toHaveBeenLastCalledWith(say('removedKind', { kind: ko.kinds.capability, name: 'Pay' }), 'info', undefined, NEWS);
    });

    it('says the same of a document changed outside', () => {
      const read = follow([seed, pay(5)]);
      read([seed, pay(9)]);
      read([seed]);
      expect(toastMocks.dismiss).toHaveBeenCalledWith(PAY_BOX);
      expect(lastMessage()).toBe(say('removedKind', { kind: ko.kinds.capability, name: 'Pay' }));
    });

    it('withdraws the removal once the document is back', () => {
      const read = follow([seed, pay(5)]);
      read([seed, pay(9)]);
      read([seed]);
      read([seed, pay(12)]);
      expect(toastMocks.dismiss).toHaveBeenLastCalledWith(PAY_BOX);
      expect(toastMocks.show).toHaveBeenLastCalledWith(say('addedKind', { kind: ko.kinds.capability, name: 'Pay' }), 'info', OPENS, NEWS);
    });

    it('only withdraws where the app removed it, or it may have moved', () => {
      const read = follow([seed]);
      read([seed, pay(5)]);
      openAppWriteWindow('/followed-folder', 'capabilities/pay')();
      read([seed]);
      expect(toastMocks.dismiss).toHaveBeenLastCalledWith(PAY_BOX);
      expect(toastMocks.show).toHaveBeenCalledTimes(1);

      const moved = follow([seed]);
      moved([seed, { slug: 'a', mtime: 5 }]);
      moved([seed, { slug: 'b', mtime: 6 }]);
      expect(lastMessage()).toBe(say('added', { name: 'b' }));
    });

    it('folds news that keeps coming into one notice that counts, and never queues them', () => {
      const docs = (count: number) => [seed, ...Array.from({ length: count }, (_, at) => ({ slug: `elements/e${at}`, mtime: 5, frontmatter: { kind: 'element' } }))];
      const read = follow([seed]);
      read(docs(2));
      expect(toastMocks.show).toHaveBeenCalledTimes(2);
      read(docs(4));
      expect(toastMocks.dismiss.mock.calls).toEqual(expect.arrayContaining([['document:elements/e0'], ['document:elements/e1']]));
      expect(lastMessage()).toBe(say('outsideMany', { count: 4 }));
      read(docs(5));
      expect(toastMocks.show).toHaveBeenCalledTimes(4);
      expect(toastMocks.show).toHaveBeenLastCalledWith(say('outsideMany', { count: 5 }), 'info', { label: words.openRecent, onClick: expect.any(Function) }, { offer: 'outside-changes', waits: true, description: say('digestAdded', { breakdown: ofKind('element', 5) }) });
      read(docs(4));
      expect(lastBreakdown()).toBe([say('digestAdded', { breakdown: ofKind('element', 4) }), say('digestRemoved', { count: 1 })].join(words.digestJoin));
    });

    it('says nothing of the document already on screen, which shows the change itself', () => {
      const leave = showDocument('capabilities/pay');
      const read = follow([seed, pay(5)]);
      read([seed, pay(9)]);
      expect(toastMocks.show).not.toHaveBeenCalled();
      leave();
      read([seed, pay(12)]);
      expect(toastMocks.show).toHaveBeenLastCalledWith(say('editedKind', { kind: ko.kinds.capability, name: 'Pay' }), 'info', OPENS, { offer: 'document:capabilities/pay', waits: true });
    });

    it('knows the document on screen by its Korean name, however the disk spells it', () => {
      const quotes = (mtime: number) => ({ slug: '견적서'.normalize('NFD'), mtime, title: '견적서' });
      const leave = showDocument('견적서'.normalize('NFC'));
      const read = follow([seed, quotes(5)]);
      read([seed, quotes(9)]);
      leave();
      expect(toastMocks.show).not.toHaveBeenCalled();
    });

    it('says a file renamed outside has a new name, not that a document was added', () => {
      const uid = { uid: 'u1', kind: 'capability' };
      const read = follow([seed, { ...pay(5), frontmatter: uid }]);
      read([seed, { ...pay(5), slug: 'capabilities/checkout', frontmatter: uid }]);
      expect(toastMocks.show.mock.calls.map(([said, , action]) => [said, action])).toEqual([[say('renamed', { name: 'Pay', file: 'checkout.md' }), undefined]]);
    });

    it('takes down what a notice said of a file that is back on the open screen', () => {
      const leave = showDocument('capabilities/pay');
      const read = follow([seed]);
      read([seed, pay(5)]);
      leave();
      expect(toastMocks.dismiss).toHaveBeenCalledWith('document:capabilities/pay');
      expect(toastMocks.show).not.toHaveBeenCalled();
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

      expect(lastMessage()).toBe(say('addedKind', { kind: ko.kinds.capability, name: '결제 승인' }));
      expect(lastMessage()).not.toContain('capabilities/');
      expect(lastMessage()).not.toContain('payment-authorization');
      expect(lastMessage()).not.toContain('/');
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

      expect(lastMessage()).toBe(say('outsideMany', { count: 15 }));
      expect(lastBreakdown()).toBe(say('digestAdded', { breakdown: [ofKind('element', 12), ofKind('capability', 3)].join(words.digestKindJoin) }));
    });

    it('does not invent a kind when none is found: a single entry has no kind, a group reads "N other"', () => {
      burst([{ slug: 'notes/memo', mtime: 2000, title: '회의 메모' }]);
      expect(lastMessage()).toBe(say('added', { name: '회의 메모' }));

      toastMocks.show.mockClear();
      burst([
        { slug: 'capabilities/c1', mtime: 2000, title: '역량 1', frontmatter: { kind: 'capability' } },
        { slug: 'notes/n1', mtime: 2000, title: '메모 1' },
        { slug: 'notes/n2', mtime: 2000, title: '메모 2' },
        { slug: 'notes/n3', mtime: 2000, title: '메모 3' },
      ]);
      // The unknown kind is always last regardless of count — with "other" first, what is unknown
      // would be read before what is known.
      expect(lastBreakdown()).toBe(say('digestAdded', { breakdown: [ofKind('capability', 1), say('digestKindOther', { count: 3 })].join(words.digestKindJoin) }));
    });
  });
});
