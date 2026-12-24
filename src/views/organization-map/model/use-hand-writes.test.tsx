import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { documentDraftScope, holdEditorText } from '@/entities/docs-vault';
import { fileAt } from '@/entities/vault-session/model/local-vault/copy-into-sources';
import { wroteInApp } from '@/shared/lib/edit-provenance/app-write-windows';
import { readStrictUtf8Text } from '@/shared/lib/vault-folder/strict-utf8-text';
import { openAppDisk } from '@/tests/helpers/app-disk';
import type { HandReceipt } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import enMessages from '../../../../messages/en.json';

const native = vi.hoisted(() => ({
  nativeOrganizationAddDocument: vi.fn(),
  nativeOrganizationAddRelation: vi.fn(),
  nativeOrganizationUndoHandWrite: vi.fn(),
  nativeOrganizationAskRuleOut: vi.fn(),
  nativeOrganizationRuleOut: vi.fn(),
  nativeOrganizationRestore: vi.fn(),
  organizationErrorCode: (error: unknown) => ['organization-ruling-refused', 'organization-file-changed'].find((code) => String(error).startsWith(code)) ?? null,
}));
const shown = vi.hoisted(() => [] as Array<{ message: string; tone?: string; action?: { label: string; onClick: () => void }; metadata?: { description?: string; offer?: string } }>);
const marked = vi.hoisted(() => [] as string[]);
const dismissed = vi.hoisted(() => [] as string[]);

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', () => native);
vi.mock('@/shared/ui', async (original) => ({
  ...(await original<typeof import('@/shared/ui')>()),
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
  ...(({ fileAt, isStillAsLeft, lookAtFile, textLookedAt, VaultConflictError }) => ({ fileAt, isStillAsLeft, lookAtFile, textLookedAt, VaultConflictError }))(await original<typeof import('@/entities/vault-session')>()),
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
/** A new one for each test: an Undo runs once per receipt. */
let RECEIPT: HandReceipt;
const receipt = (): HandReceipt => ({
  created: [{ path: 'sources/notes/2026-12-05-1.md', version: 'v1' }],
  changed: [{ path: 'organization/roles/agent.md', version: 'v2', at: 10, written: 'x', replaced: '' }],
});
const RELATION = { from: 'organization/roles/agent', says: 'reports_to', to: 'organization/roles/lead', basis: 'seen' as const, by: null, when: '2026-12-05', sentence: 'I saw her report to the lead.' };

beforeEach(() => {
  RECEIPT = receipt();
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

it('undo of a hand write leaves a note it made while the editor holds unsaved words for it, and says so', async () => {
  native.nativeOrganizationAddRelation.mockResolvedValue({ note: 'sources/notes/2026-12-05-1.md', receipt: RECEIPT });
  const { view } = hands();
  await act(async () => { await view.result.current.addRelation(RELATION); });
  const release = holdEditorText(documentDraftScope('/folder'), 'sources/notes/2026-12-05-1');
  await act(async () => { await view.result.current.undo(RECEIPT); });
  release();
  // The words can still be saved or let go, so the Undo stays on the panels.
  expect(view.result.current.last?.receipt).toBe(RECEIPT);
  expect(native.nativeOrganizationUndoHandWrite).not.toHaveBeenCalled();
  expect(shown.at(-1)).toMatchObject({ message: 'The file was changed since, so nothing was undone.', tone: 'error' });
});

describe('a relation made by hand', () => {
  it('takes the Undo away from the toast of the hand write before it', async () => {
    native.nativeOrganizationAddDocument.mockResolvedValue({ slug: 'organization/roles/field-engineer', receipt: { created: [{ path: 'organization/roles/field-engineer.md', version: 'v1' }], changed: [] } });
    native.nativeOrganizationAddRelation.mockResolvedValue({ note: 'sources/notes/2026-12-05-1.md', receipt: RECEIPT });
    const { view } = hands();
    await act(async () => {
      await view.result.current.addDocument('role', 'Field engineer', { x: 0, y: 0 });
    });
    const first = shown.at(-1)!.metadata?.offer;
    await act(async () => {
      await view.result.current.addRelation(RELATION);
    });
    // The toast of the same offer takes the place of the one before it.
    expect(first).toBeTruthy();
    expect(shown.at(-1)!.metadata?.offer).toBe(first);
    expect(dismissed).toEqual([]);
    expect(view.result.current.last?.receipt).toBe(RECEIPT);
    // Undone from a panel, the toast's offer goes with it.
    await act(async () => { await view.result.current.undo(RECEIPT); });
    expect(dismissed).toEqual([first]);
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
  /** `meanwhile` is what an agent adds before the save answers. */
  const describeOnce = async (text: string, meanwhile = '', shown = '') => {
    const disk = openAppDisk({ [`${SLUG}.md`]: BEFORE });
    vault.handle = disk.folder;
    vault.updateFrontmatter.mockImplementation(async (slug: string, updates: { summary: string }) => {
      const text = BEFORE.replace('summary: Claims', `summary: ${updates.summary}`);
      disk.write(`${slug}.md`, `${text}${meanwhile}`);
      return text !== BEFORE && text;
    });
    const { view } = hands();
    await act(async () => view.result.current.describe(SLUG, 'Claims', text, shown));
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

  it('writes nothing over a description the person was not shown', async () => {
    vault.updateFrontmatter.mockClear();
    await expect(describeOnce('Settles refunds.', '', 'What it said before')).rejects.toThrow();
    expect(vault.updateFrontmatter).not.toHaveBeenCalled();
    expect(shown.at(-1)!.tone).toBe('error');
  });

  it('says nothing and offers no Undo when the document already said it', async () => {
    await describeOnce('Claims');
    expect(shown).toHaveLength(0);
  });

  it('keeps an agent\'s line that landed before the save answered', async () => {
    const disk = await describeOnce('Settles refunds.', 'A line.\n');
    await act(async () => shown.at(-1)!.action!.onClick());
    await vi.waitFor(() => expect(shown.at(-1)!.tone).toBe('error'));
    expect(disk.text(`${SLUG}.md`)).toContain('A line.');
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
    await act(async () => view.result.current.remove(SLUG, 'Claims', view.result.current.lookAt(SLUG)));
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
      await expect(view.result.current.remove(SLUG, 'Claims', view.result.current.lookAt(SLUG))).rejects.toThrow('changed');
    });
    expect(shown).toEqual([expect.objectContaining({ tone: 'error', action: undefined })]);
  });
});

describe('a removal on the real file', () => {
  const SLUG = 'organization/units/claims';
  const PATH = `${SLUG}.md`;
  const TEXT = '---\ntype: unit\ntitle: Claims\nsummary: Claims\nclaims: []\n---\n';
  /** The open folder's own deleteDoc and createDoc, as far as they decide what is kept. */
  const openFolder = (text: string) => {
    const disk = openAppDisk({ [PATH]: text });
    vault.handle = disk.folder;
    vault.deleteDoc.mockImplementation(async (_slug: string, { expectedText }: { expectedText: string }) => {
      const file = await (await fileAt(disk.folder, PATH)).getFile();
      if (await readStrictUtf8Text(file, PATH) !== expectedText) throw new Error('conflict');
      disk.remove(PATH);
    });
    vault.createDoc.mockImplementation(async (_slug: string, restored: string) => {
      if (disk.text(PATH) !== undefined) throw new Error('Document already exists');
      disk.write(PATH, restored);
    });
    return disk;
  };
  const removeOnce = async (view: ReturnType<typeof hands>['view']) => {
    await act(async () => view.result.current.remove(SLUG, 'Claims', view.result.current.lookAt(SLUG)));
  };
  /** Presses the toast's Undo, and waits for what it says. */
  const press = async (times = 1) => {
    const said = shown.length;
    const { onClick } = shown.at(-1)!.action!;
    await act(async () => {
      for (let n = 0; n < times; n += 1) onClick();
      await vi.waitFor(() => expect(shown.length).toBeGreaterThan(said));
    });
  };
  afterEach(() => {
    vault.handle = null;
    vi.unstubAllGlobals();
  });

  it('keeps a document that changed while the question stood', async () => {
    const disk = openFolder(TEXT);
    const { view } = hands();
    const seen = view.result.current.lookAt(SLUG);
    await seen;
    disk.write(PATH, `${TEXT}written by an agent`);
    await act(async () => {
      await expect(view.result.current.remove(SLUG, 'Claims', seen)).rejects.toThrow('conflict');
    });
    expect(disk.text(PATH)).toBe(`${TEXT}written by an agent`);
  });

  it('removes a file with a byte order mark, and Undo puts the mark back', async () => {
    const disk = openFolder(`\uFEFF${TEXT}`);
    const { view } = hands();
    await removeOnce(view);
    expect(disk.text(PATH)).toBeUndefined();
    await press();
    expect([...disk.bytes(PATH)!.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it('keeps its Undo after leaving and through a failed try, until the file is back', async () => {
    const disk = openFolder(TEXT);
    const first = hands().view;
    await removeOnce(first);
    first.unmount();
    const { view } = hands();
    vault.createDoc.mockRejectedValueOnce(new Error('Too many open files'));
    await act(async () => view.result.current.undo(view.result.current.last!.receipt));
    expect(shown.at(-1)!.tone).toBe('error');
    expect(view.result.current.last).not.toBeNull();
    await act(async () => view.result.current.undo(view.result.current.last!.receipt));
    expect(disk.text(PATH)).toBe(TEXT);
    expect(view.result.current.last).toBeNull();
  });

  it('gives its Undo up once another file stands at the path', async () => {
    const disk = openFolder(TEXT);
    const { view } = hands();
    await removeOnce(view);
    disk.write(PATH, 'made by an agent');
    await press();
    expect(disk.text(PATH)).toBe('made by an agent');
    expect(view.result.current.last).toBeNull();
  });

  it('is undone once, and said once, however often Undo is pressed', async () => {
    openFolder(TEXT);
    const { view } = hands();
    await removeOnce(view);
    await press(2);
    expect(vault.createDoc).toHaveBeenCalledTimes(1);
    expect(shown.map(({ message }) => message)).toEqual(['Claims removed', 'Undone']);
  });
});

describe('the last hand write belongs to its folder and its receipt', () => {
  it("ends the panel's line when Undo is pressed in a toast that outlived the screen", async () => {
    native.nativeOrganizationAddRelation.mockResolvedValue({ note: 'sources/notes/2026-12-05-1.md', receipt: RECEIPT });
    native.nativeOrganizationUndoHandWrite.mockResolvedValue(undefined);
    const first = hands().view;
    await act(async () => {
      await first.result.current.addRelation(RELATION);
    });
    const { onClick } = shown.at(-1)!.action!;
    first.unmount();
    const { view } = hands();
    await act(async () => onClick());
    expect(shown.at(-1)!.message).toBe('Undone');
    expect(view.result.current.last).toBeNull();
  });

  it('stays with the folder it was made in when another opens before it ends', async () => {
    let finish: (value: object) => void = () => undefined;
    native.nativeOrganizationAddDocument.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const view = renderHook(({ root }) => useHandWrites({ rootPath: root, reread: async () => undefined }), { wrapper, initialProps: { root: '/a' } });
    let adding: Promise<unknown> = Promise.resolve();
    act(() => { adding = view.result.current.addDocument('role', 'Lead', { x: 0, y: 0 }); });
    view.rerender({ root: '/b' });
    await act(async () => {
      finish({ slug: 'organization/roles/lead', receipt: { created: [], changed: [] } });
      await adding;
    });
    expect(view.result.current.last).toBeNull();
    view.rerender({ root: '/a' });
    expect(view.result.current.last).not.toBeNull();
  });
});

describe('an answer that is not so', () => {
  const ANSWER = { slug: 'organization/roles/agent', says: 'reports_to', answer: 'organization/roles/lead' };
  const ASKED = { claims: ['id'], standsAgain: [] };
  const RULING = { claims: ['id'], on: '2026-12-23' };

  it('is ruled out once for a double press, as the app own write of that document, and Undo restores exactly it', async () => {
    let own: boolean[] = [];
    native.nativeOrganizationRuleOut.mockImplementation(async () => {
      own = [wroteInApp('/folder', Date.now(), ANSWER.slug), wroteInApp('/folder', Date.now(), 'organization/roles/other')];
      return RULING;
    });
    native.nativeOrganizationRestore.mockResolvedValue(undefined);
    const { reread, view } = hands();
    await act(async () => {
      await Promise.all([view.result.current.ruleOut(ANSWER, ASKED), view.result.current.ruleOut(ANSWER, ASKED)]);
    });
    expect(native.nativeOrganizationRuleOut).toHaveBeenCalledTimes(1);
    expect(native.nativeOrganizationRuleOut).toHaveBeenCalledWith('/folder', { ...ANSWER, asked: ASKED, today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(own).toEqual([true, false]);
    expect(reread).toHaveBeenCalledTimes(1);
    expect(shown.at(-1)).toMatchObject({ message: 'Ruled out', action: { label: 'Undo' } });
    expect([...view.result.current.last!.touched]).toEqual([ANSWER.slug, ANSWER.answer]);
    const { onClick } = shown.at(-1)!.action!;
    await act(async () => { onClick(); onClick(); });
    expect(native.nativeOrganizationRestore.mock.calls).toEqual([['/folder', ANSWER.slug, RULING]]);
    expect(shown.map(({ message }) => message)).toEqual(['Ruled out', 'Undone']);
    expect(view.result.current.last).toBeNull();
  });

  it('says why when it no longer stands, reads again, and offers nothing to undo', async () => {
    native.nativeOrganizationRuleOut.mockRejectedValue('organization-ruling-refused: x');
    const { reread, view } = hands();
    await act(async () => {
      expect(await view.result.current.ruleOut(ANSWER, ASKED)).toBe(false);
    });
    expect(shown).toEqual([expect.objectContaining({ message: 'That answer no longer stands. The folder was read again.', tone: 'error' })]);
    expect(reread).toHaveBeenCalledTimes(1);
    expect(view.result.current.last).toBeNull();
  });

  it('is never written a second time by itself when the file changed since the question', async () => {
    native.nativeOrganizationRuleOut.mockRejectedValueOnce('organization-file-changed: organization/roles/agent.md').mockResolvedValue(RULING);
    const { reread, view } = hands();
    await act(async () => {
      expect(await view.result.current.ruleOut(ANSWER, ASKED)).toBe(false);
    });
    expect(native.nativeOrganizationRuleOut).toHaveBeenCalledTimes(1);
    expect(reread).toHaveBeenCalledTimes(1);
    expect(shown).toEqual([expect.objectContaining({ message: 'The file changed while you were deciding. It was read again; decide once more.', tone: 'error' })]);
    expect(view.result.current.last).toBeNull();
  });

  it('is asked about with the claims shown, and other ones by now are told and read again', async () => {
    native.nativeOrganizationAskRuleOut.mockResolvedValueOnce(ASKED).mockRejectedValueOnce('organization-file-changed: organization/roles/agent.md');
    const { reread, view } = hands();
    await act(async () => {
      expect(await view.result.current.askRuleOut(ANSWER, ['id'])).toEqual(ASKED);
      expect(reread).not.toHaveBeenCalled();
      expect(await view.result.current.askRuleOut(ANSWER, ['id'])).toBeNull();
    });
    expect(native.nativeOrganizationAskRuleOut).toHaveBeenCalledWith('/folder', { ...ANSWER, shown: ['id'], today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(reread).toHaveBeenCalledTimes(1);
    expect(shown).toHaveLength(1);
  });

  it('never says Undone when its Undo is refused, and gives that Undo up', async () => {
    native.nativeOrganizationRuleOut.mockResolvedValue(RULING);
    native.nativeOrganizationRestore.mockRejectedValue('organization-hand-changed-since: organization/roles/agent.md');
    const { view } = hands();
    await act(async () => { await view.result.current.ruleOut(ANSWER, ASKED); });
    await act(async () => { shown.at(-1)!.action!.onClick(); });
    expect(shown.map(({ message }) => message)).toEqual(['Ruled out', 'The file was changed since, so nothing was undone.']);
    expect(view.result.current.last).toBeNull();
  });
});
