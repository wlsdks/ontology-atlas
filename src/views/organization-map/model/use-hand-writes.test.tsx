import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openAppDisk } from '@/tests/helpers/app-disk';
import enMessages from '../../../../messages/en.json';

const native = vi.hoisted(() => ({
  nativeOrganizationAddDocument: vi.fn(),
  nativeOrganizationAddRelation: vi.fn(),
  nativeOrganizationUndoHandWrite: vi.fn(),
}));
const shown = vi.hoisted(() => [] as Array<{ message: string; tone?: string; action?: { label: string; onClick: () => void }; metadata?: { description?: string } }>);
const marked = vi.hoisted(() => [] as string[]);
const dismissed = vi.hoisted(() => [] as string[]);

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', () => native);
vi.mock('@/shared/ui', () => ({
  useToast: () => ({
    show: (message: string, tone?: string, action?: { label: string; onClick: () => void }, metadata?: { description?: string }) => {
      shown.push({ message, tone, action, metadata });
      return String(shown.length);
    },
    dismiss: (id: string) => dismissed.push(id),
  }),
}));
// The ledger as the folder's change toasts read it: marked once, removed by an unmark.
const vault = vi.hoisted(() => ({ handle: null as FileSystemDirectoryHandle | null, updateFrontmatter: vi.fn(), deleteDoc: vi.fn(), createDoc: vi.fn() }));
vi.mock('@/entities/vault-session', async (original) => ({
  fileAt: (await original<typeof import('@/entities/vault-session')>()).fileAt,
  useLocalVaultState: () => ({ handle: vault.handle }),
  useLocalVaultActions: () => ({
    refresh: async () => undefined,
    updateFrontmatter: vault.updateFrontmatter,
    deleteDoc: vault.deleteDoc,
    createDoc: vault.createDoc,
    markSelfWrite: (slug: string) => marked.push(slug),
    unmarkSelfWrite: (slug: string) => {
      const at = marked.indexOf(slug);
      if (at >= 0) marked.splice(at, 1);
    },
  }),
}));

const { useHandWrites } = await import('./use-hand-writes');
const { heldPositionsOf, holdPositions } = await import('./use-organization-map-read');

const wrapper = ({ children }: { children: ReactNode }) => (
  <IntlProvider locale="en" messages={enMessages} timeZone="UTC">{children}</IntlProvider>
);
const RECEIPT = {
  created: [{ path: 'sources/notes/2026-12-05-1.md', version: 'v1' }],
  changed: [{ path: 'organization/roles/agent.md', version: 'v2', at: 10, written: 'x', replaced: '' }],
};
const RELATION = { from: 'organization/roles/agent', says: 'reports_to', to: 'organization/roles/lead', basis: 'seen' as const, by: null, when: '2026-12-05', sentence: 'I saw her report to the lead.' };

beforeEach(() => {
  shown.length = 0;
  marked.length = 0;
  dismissed.length = 0;
  vi.clearAllMocks();
});

function hands() {
  const reread = vi.fn().mockResolvedValue(undefined);
  const view = renderHook(() => useHandWrites({ rootPath: '/folder', reread }), { wrapper });
  return { reread, view };
}

describe('undo of a hand write', () => {
  it('takes the relation back from the toast, re-reads, and leaves nothing to undo in the panel', async () => {
    native.nativeOrganizationAddRelation.mockResolvedValue({ note: 'sources/notes/2026-12-05-1.md', receipt: RECEIPT });
    native.nativeOrganizationUndoHandWrite.mockResolvedValue(undefined);
    const { reread, view } = hands();
    await act(async () => {
      expect(await view.result.current.addRelation(RELATION)).toBeNull();
    });
    expect(shown.at(-1)).toMatchObject({ message: 'Relation added', tone: 'success', action: { label: 'Undo' } });
    expect([...view.result.current.last!.touched]).toEqual([RELATION.from, RELATION.to]);
    // Its own files are marked, so the folder's change toasts stay quiet.
    expect(marked).toEqual(expect.arrayContaining(['organization/roles/agent', 'organization/_log', 'sources/notes/2026-12-05-1']));

    await act(async () => shown.at(-1)!.action!.onClick());
    await act(async () => {});
    expect(native.nativeOrganizationUndoHandWrite).toHaveBeenCalledWith('/folder', RECEIPT);
    expect(reread).toHaveBeenCalledTimes(2);
    expect(view.result.current.last).toBeNull();
    expect(shown.at(-1)).toMatchObject({ message: 'Undone', tone: 'success' });
  });

  it('stays offered after the map was left and opened again', async () => {
    native.nativeOrganizationAddRelation.mockResolvedValue({ note: 'sources/notes/2026-12-05-1.md', receipt: RECEIPT });
    const first = hands().view;
    await act(async () => {
      await first.result.current.addRelation(RELATION);
    });
    first.unmount();
    const { view } = hands();
    expect(view.result.current.last?.receipt).toBe(RECEIPT);
    await act(async () => view.result.current.undo(RECEIPT));
    expect(native.nativeOrganizationUndoHandWrite).toHaveBeenCalledWith('/folder', RECEIPT);
    view.unmount();
    expect(hands().view.result.current.last).toBeNull();
  });

  it('says a refused undo changed nothing, and reads nothing again', async () => {
    native.nativeOrganizationAddRelation.mockResolvedValue({ note: 'sources/notes/2026-12-05-1.md', receipt: RECEIPT });
    native.nativeOrganizationUndoHandWrite.mockRejectedValue('organization-hand-changed-since: organization/roles/agent.md');
    const { reread, view } = hands();
    await act(async () => {
      await view.result.current.addRelation(RELATION);
    });
    marked.length = 0;
    await act(async () => view.result.current.undo(RECEIPT));
    expect(reread).toHaveBeenCalledTimes(1);
    expect(shown.at(-1)).toMatchObject({ message: 'The file was changed since, so nothing was undone.', tone: 'error' });
    // Nothing was written, so the next outside change to those files is still announced.
    expect(marked).toEqual([]);
  });
});

describe('a relation made by hand', () => {
  it('takes the Undo away from the toast of the hand write before it', async () => {
    native.nativeOrganizationAddDocument.mockResolvedValue({ slug: 'organization/roles/field-engineer', receipt: { created: [{ path: 'organization/roles/field-engineer.md', version: 'v1' }], changed: [] } });
    native.nativeOrganizationAddRelation.mockResolvedValue({ note: 'sources/notes/2026-12-05-1.md', receipt: RECEIPT });
    const { view } = hands();
    await act(async () => {
      await view.result.current.addDocument('role', 'Field engineer', { x: 0, y: 0 });
    });
    const first = String(shown.length);
    expect(dismissed).toEqual([]);
    await act(async () => {
      await view.result.current.addRelation(RELATION);
    });
    expect(dismissed).toEqual([first]);
    expect(view.result.current.last?.receipt).toBe(RECEIPT);
  });

  it('leaves no mark on its files when it is refused, so an outside change to them is still announced', async () => {
    native.nativeOrganizationAddRelation.mockRejectedValue('organization-hand-same');
    const { view } = hands();
    await act(async () => {
      expect(await view.result.current.addRelation(RELATION)).toMatchObject({ sentence: 'same' });
    });
    expect(marked).toEqual([]);
  });
});

describe('a node made by hand', () => {
  it('is held where it was made before the map reads it, and answers its slug', async () => {
    native.nativeOrganizationAddDocument.mockResolvedValue({ slug: 'organization/roles/role-2026-12-05', receipt: { created: [{ path: 'organization/roles/role-2026-12-05.md', version: 'v1' }], changed: [] } });
    const { reread, view } = hands();
    let held: ReturnType<typeof heldPositionsOf> = [];
    reread.mockImplementation(async () => {
      held = heldPositionsOf('/folder');
    });
    await act(async () => {
      expect(await view.result.current.addDocument('role', 'Field engineer', { x: 40, y: -12 })).toEqual({ slug: 'organization/roles/role-2026-12-05' });
    });
    expect(held).toContainEqual({ slug: 'organization/roles/role-2026-12-05', x: 40, y: -12 });
    expect(shown.at(-1)).toMatchObject({ message: 'Field engineer added', action: { label: 'Undo' } });
  });

  it('comes back as a refusal in words when the title is taken, and nothing is offered to undo', async () => {
    native.nativeOrganizationAddDocument.mockRejectedValue('organization-hand-title-taken: organization/roles/lead');
    const { reread, view } = hands();
    await act(async () => {
      expect(await view.result.current.addDocument('role', 'Lead', { x: 0, y: 0 })).toMatchObject({ sentence: 'titleTaken', taken: 'organization/roles/lead' });
    });
    expect(reread).not.toHaveBeenCalled();
    expect(view.result.current.last).toBeNull();
    expect(shown).toHaveLength(0);
  });
});

describe('a description written by hand', () => {
  const SLUG = 'organization/units/claims';
  const BEFORE = '---\ntype: unit\ntitle: Claims\nsummary: Claims\nclaims: []\n---\n';
  const describeOnce = async (text: string) => {
    const disk = openAppDisk({ [`${SLUG}.md`]: BEFORE });
    vault.handle = disk.folder;
    vault.updateFrontmatter.mockImplementation(async (slug: string, updates: { summary: string }) => {
      disk.write(`${slug}.md`, BEFORE.replace('summary: Claims', `summary: ${updates.summary}`));
      return true;
    });
    const { view } = hands();
    await act(async () => view.result.current.describe(SLUG, 'Claims', text));
    return disk;
  };
  afterEach(() => {
    vault.handle = null;
    vi.unstubAllGlobals();
  });

  it('is one line of the file, and an emptied one is the title again', async () => {
    await describeOnce('Settles refunds.\nAnswers the phone.');
    expect(vault.updateFrontmatter).toHaveBeenLastCalledWith(SLUG, { summary: 'Settles refunds. Answers the phone.' }, { expectedMtime: expect.any(Number) });
    await describeOnce('  ');
    expect(vault.updateFrontmatter).toHaveBeenLastCalledWith(SLUG, { summary: 'Claims' }, { expectedMtime: expect.any(Number) });
  });

  it('goes back with Undo, unless the file changed since', async () => {
    const undone = await describeOnce('Settles refunds.');
    await act(async () => shown.at(-1)!.action!.onClick());
    await vi.waitFor(() => expect(undone.text(`${SLUG}.md`)).toBe(BEFORE));

    const changed = await describeOnce('Settles refunds.');
    const undo = shown.at(-1)!.action!;
    changed.write(`${SLUG}.md`, 'written by an agent');
    await act(async () => undo.onClick());
    await vi.waitFor(() => expect(shown.at(-1)!.tone).toBe('error'));
    expect(changed.text(`${SLUG}.md`)).toBe('written by an agent');
  });
});

describe('a document removed by hand', () => {
  const SLUG = 'organization/units/claims';
  const TEXT = '---\ntype: unit\ntitle: Claims\nsummary: Claims\nclaims: []\n---\n';
  afterEach(() => {
    vault.handle = null;
    vi.unstubAllGlobals();
  });

  it('goes only as the text read, and Undo puts back the same text at the same place', async () => {
    vault.handle = openAppDisk({ [`${SLUG}.md`]: TEXT }).folder;
    vault.deleteDoc.mockResolvedValue(undefined);
    vault.createDoc.mockResolvedValue(undefined);
    holdPositions('/folder', [{ slug: SLUG, x: 7, y: 9 }]);
    const { reread, view } = hands();
    reread.mockImplementation(async () => {
      if (vault.createDoc.mock.calls.length === 0) holdPositions('/folder', []);
    });
    await act(async () => view.result.current.remove(SLUG, 'Claims'));
    expect(vault.deleteDoc).toHaveBeenCalledWith(SLUG, { expectedText: TEXT });
    expect(shown.at(-1)).toMatchObject({ message: 'Claims removed', action: { label: 'Undo' } });
    await act(async () => shown.at(-1)!.action!.onClick());
    await vi.waitFor(() => expect(shown.at(-1)!.message).toBe('Undone'));
    expect(vault.createDoc).toHaveBeenCalledWith(SLUG, TEXT);
    expect(heldPositionsOf('/folder')).toContainEqual({ slug: SLUG, x: 7, y: 9 });
  });

  it('says so and offers no Undo when it could not be removed', async () => {
    vault.handle = openAppDisk({ [`${SLUG}.md`]: TEXT }).folder;
    vault.deleteDoc.mockRejectedValue(new Error('changed'));
    const { view } = hands();
    await act(async () => {
      await expect(view.result.current.remove(SLUG, 'Claims')).rejects.toThrow('changed');
    });
    expect(shown).toEqual([expect.objectContaining({ tone: 'error', action: undefined })]);
  });
});
