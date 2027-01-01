import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { VaultConflictError } from '@/entities/vault-session';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { askTextCommand, TEXT_COMMANDS } from '@/tests/helpers/text-commands';

import type { ForYouKeptRow } from './for-you-row';
import { heldOf, keptAnswers } from './kept-answers-store';
import { landedPassage, useKeptAnswers } from './use-kept-answers';

const api = vi.hoisted(() => ({ invoke: vi.fn(), show: vi.fn(), dismiss: vi.fn(), read: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (actual) => ({ ...(await actual<object>()), isTauri: () => true, invoke: api.invoke }));
vi.mock('@/shared/ui', () => ({ useToast: () => ({ show: api.show, dismiss: api.dismiss }) }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-document-answers', () => ({ readDocumentAnswers: api.read }));
/** Every read of a document so far, so a test can wait for them to end instead of for the clock. */
const reads = vi.hoisted(() => ({ files: [] as Promise<unknown>[], versions: [] as Promise<unknown>[] }));
vi.mock('@/shared/lib/vault-folder/checked-save', async (actual) => {
  const real = await actual<typeof import('@/shared/lib/vault-folder/checked-save')>();
  return { ...real, versionOf: (file: File) => { const seen = real.versionOf(file); reads.versions.push(seen); return seen; } };
});

const SLUG = 'capabilities/refund';
const PATH = `${SLUG}.md`;
const ASKS = 'Who approves a refund?';
const NOTE = `\uFEFF---\nkind: capability\nreview_state: human_decides\ntitle: "Refund"\n---\n\nPays back.\n\n## Uncertainty\n\n- ${ASKS}\n`;
const handleOf = (rootPath: string) => ({ rootPath }) as unknown as FileSystemDirectoryHandle;
const row: ForYouKeptRow = { kind: 'kept', slug: SLUG, note: null, questions: [{ line: 11, statement: ASKS }], name: 'Refund', domain: null, document: null };
const passage = (text: string) => ({ line: 9, text, marks: [], stamp: "(a person's answer, 2026-12-28)", under: null });

describe('an answer to a document kept for the person', () => {
  let folder: HeldVaultThroughRust;
  let disk: string;
  let vault: FixedVault;
  /** What the document says when it is read again. */
  let readBack: () => unknown;

  beforeEach(async () => {
    clearArrivalMemory();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    disk = NOTE;
    folder = await heldVaultThroughRust({ [PATH]: NOTE });
    api.invoke.mockImplementation((command: string, args: Record<string, unknown>) => (TEXT_COMMANDS.includes(command) ? askTextCommand(command, args) : folder.invoke(command, args)));
    readBack = () => ({ questions: [], passages: [passage('The lead.')] });
    api.read.mockReset().mockImplementation(async () => (disk === NOTE ? { questions: row.questions, passages: [] } : readBack()));
    const saveDoc = async (_slug: string, text: string, { expectedText }: { expectedText: string }) => {
      if (withoutByteOrderMark(disk) !== withoutByteOrderMark(expectedText)) throw new VaultConflictError(SLUG, 1, 2);
      disk = text;
      await folder.save({ [PATH]: text });
      return withoutByteOrderMark(disk);
    };
    vault = { ...folder.vault(), shownHandle: handleOf('/v'), saveDoc: saveDoc as never };
  });

  const open = (rootPath = '/v') => renderHook((root: string) => useKeptAnswers(root), {
    initialProps: rootPath,
    wrapper: ({ children }: { children: ReactNode }) => <FixedLocalVault vault={vault}><IntlProvider locale="en" messages={en}>{children}</IntlProvider></FixedLocalVault>,
  });
  const press = async (hook: ReturnType<typeof open>, act_: 'onWrite' | 'onUndo') => {
    act(() => hook.result.current[act_](row));
    await vi.waitFor(() => expect(hook.result.current.busyOf(row)).toBe(false));
  };

  it('writes the words as typed on the press alone, keeps the document reserved, and Undo gives the file back byte for byte', async () => {
    const hook = open();
    act(() => hook.result.current.onDraft(row, 'The lead.'));
    expect(disk).toBe(NOTE);
    await press(hook, 'onWrite');
    expect(disk).toMatch(/^\uFEFF---\n/);
    expect(disk).toMatch(/The lead\. \(a person's answer, \d{4}-\d{2}-\d{2}\)/);
    expect(disk).toContain('review_state: human_decides');
    expect(disk, 'the question is done, and says which it was').toContain(`- [x] ${ASKS}`);
    expect(hook.result.current.landedOf(row)?.passage?.text).toBe('The lead.');
    expect(hook.result.current.draftOf(row)).toBe('');
    await press(hook, 'onUndo');
    expect(disk).toBe(NOTE);
    expect(hook.result.current.landedOf(row)).toBeNull();
    expect(hook.result.current.draftOf(row), 'the words come back to the field').toBe('The lead.');
  });

  it('is not called written when the document read again does not show the answer, and keeps the words', async () => {
    readBack = () => ({ questions: row.questions, passages: [] });
    const hook = open();
    act(() => hook.result.current.onDraft(row, 'The lead.'));
    await press(hook, 'onWrite');
    expect(hook.result.current.landedOf(row)).toMatchObject({ passage: null });
    expect(hook.result.current.draftOf(row)).toBe('The lead.');
  });

  it('undoes nothing over a later change', async () => {
    const hook = open();
    act(() => hook.result.current.onDraft(row, 'The lead.'));
    await press(hook, 'onWrite');
    disk = `${disk}\nMore.\n`;
    const later = disk;
    await press(hook, 'onUndo');
    expect(disk).toBe(later);
    expect(hook.result.current.refusedOf(row)).toBe('undoChanged');
  });

  it('keeps half-typed words over leaving the screen, and writes nothing where the question is gone', async () => {
    const first = open();
    act(() => first.result.current.onDraft(row, 'The'));
    first.unmount();
    const hook = open();
    expect(hook.result.current.draftOf(row)).toBe('The');
    const gone = { ...row, questions: [{ line: 11, statement: 'Which currency?' }] };
    act(() => hook.result.current.onDraft(gone, 'Won.'));
    act(() => hook.result.current.onWrite(gone));
    await vi.waitFor(() => expect(hook.result.current.refusedOf(gone)).toBe('gone'));
    expect(disk).toBe(NOTE);
  });

  it('writes nothing into a document that is no longer the one shown, or no longer kept, and holds the words', async () => {
    const hook = open();
    act(() => hook.result.current.onDraft(row, 'The lead.'));
    vault.saveDoc = (async (_slug: string, _text: string, { expectedMtime }: { expectedMtime?: number }) => {
      if (expectedMtime !== folder.vault().manifest!.docs[0]!.mtime) throw new VaultConflictError(SLUG, 1, 2);
    }) as never;
    await folder.save({ [PATH]: `${NOTE}\nMore.\n` });
    await press(hook, 'onWrite');
    expect(hook.result.current.refusedOf(row)).toBe('changed');
    expect(hook.result.current.draftOf(row)).toBe('The lead.');

    await folder.save({ [PATH]: NOTE.replace('human_decides', 'confirmed') });
    Object.assign(vault, { ...folder.vault() });
    hook.rerender('/v');
    await press(hook, 'onWrite');
    expect(hook.result.current.refusedOf(row)).toBe('changed');
    expect(disk).toBe(NOTE);
  });

  describe('after an answer landed', () => {
    /** The folder as it stands now, with each opening of a file noted. */
    const showFolder = () => {
      const held = folder.vault();
      const noted = [...held.fileHandles!].map(([slug, handle]) => {
        const getFile = () => { const file = handle.getFile(); reads.files.push(file); return file; };
        return [slug, { getFile } as FileSystemFileHandle] as const;
      });
      Object.assign(vault, { ...held, fileHandles: new Map(noted) });
    };
    const readsEnd = () => act(async () => { await Promise.all(reads.files); await Promise.all(reads.versions); });

    const landed = async () => {
      const hook = open();
      act(() => hook.result.current.onDraft(row, 'The lead.'));
      await press(hook, 'onWrite');
      const show = async (text: string) => {
        await folder.save({ [PATH]: text });
        showFolder();
        hook.rerender('/v');
        await readsEnd();
      };
      await show(disk);
      expect(hook.result.current.landedOf(row)).not.toBeNull();
      return { hook, show, written: disk, decided: disk.replace('review_state: human_decides\n', '') };
    };

    it('undoing Mark as decided brings the answer back with its Undo', async () => {
      const { hook, show, written, decided } = await landed();
      await show(decided);
      await show(written);
      expect(hook.result.current.landedOf(row)?.typed).toBe('The lead.');
      await press(hook, 'onUndo');
      expect(disk).toBe(NOTE);
    });

    it('Mark as decided says the document is open to agents, under the name the row shows', async () => {
      const { hook } = await landed();
      act(() => hook.result.current.onDecided({ ...row, name: 'Money back' }));
      await vi.waitFor(() => expect(disk).not.toContain('review_state'));
      await vi.waitFor(() => expect(api.show).toHaveBeenCalledWith(en.forYou.kept.markedDecided, 'success', expect.objectContaining({ undoes: true }), expect.objectContaining({ description: 'Money back' })));
    });

    it('lets it go once the document waits with another text', async () => {
      const { hook, show, written, decided } = await landed();
      await show(decided);
      await show(`${written}\nMore.\n`);
      await vi.waitFor(() => expect(hook.result.current.landedOf(row)).toBeNull());
    });

    it('keeps it, and refuses its Undo, where another edit leaves the answer in the document', async () => {
      const { hook, show, written } = await landed();
      const edited = `${written}\nMore.\n`;
      disk = edited;
      await show(edited);
      await readsEnd();
      expect(hook.result.current.landedOf(row)?.typed).toBe('The lead.');
      await press(hook, 'onUndo');
      expect(disk).toBe(edited);
      expect(hook.result.current.refusedOf(row)).toBe('undoChanged');
    });

    it('lets it go once an edit takes the answer out of the document', async () => {
      const { hook, show } = await landed();
      readBack = () => ({ questions: row.questions, passages: [] });
      await show(`${NOTE}\nMore.\n`);
      await vi.waitFor(() => expect(hook.result.current.landedOf(row)).toBeNull());
    });

    it('keeps an edited answer over Mark as decided and its undo', async () => {
      const { hook, show, written } = await landed();
      const edited = `${written}\nMore.\n`;
      await show(edited);
      await readsEnd();
      const marked = edited.replace('review_state: human_decides\n', '');
      await show(marked);
      await show(edited);
      await readsEnd();
      expect(hook.result.current.landedOf(row)?.typed).toBe('The lead.');
      await show(marked);
      await show(`${edited}Else.\n`);
      await vi.waitFor(() => expect(hook.result.current.landedOf(row)).toBeNull());
    });

    it('neither judges nor writes while another folder opens over the documents of the one before', async () => {
      const { hook, written } = await landed();
      vault.shownHandle = handleOf('/worktree');
      await folder.save({ [PATH]: `${NOTE}\nThe same document in a worktree.\n` });
      showFolder();
      hook.rerender('/v');
      await readsEnd();
      expect(hook.result.current.landedOf(row)?.typed).toBe('The lead.');
      expect(hook.result.current.busyOf(row)).toBe(true);
      act(() => hook.result.current.onUndo(row));
      await readsEnd();
      expect(disk).toBe(written);
      expect(hook.result.current.refusedOf(row)).toBeNull();
    });

    it('keeps it while another folder is open', async () => {
      const { hook } = await landed();
      hook.rerender('/other');
      expect(hook.result.current.landedOf(row)).toBeNull();
      hook.rerender('/v');
      expect(hook.result.current.landedOf(row)?.typed).toBe('The lead.');
    });
  });

  describe('while a save takes its time', () => {
    const files: Record<string, string> = {};
    const saves: Record<string, () => void> = {};
    beforeEach(async () => {
      Object.assign(files, { a: NOTE, b: NOTE });
      for (const slug of Object.keys(saves)) delete saves[slug];
      const both = await heldVaultThroughRust({ 'a.md': NOTE, 'b.md': NOTE });
      api.invoke.mockImplementation((command: string, args: Record<string, unknown>) => (TEXT_COMMANDS.includes(command) ? askTextCommand(command, args) : both.invoke(command, args)));
      api.read.mockImplementation(async (_root: string, slug: string) => (files[slug] === NOTE ? { questions: row.questions, passages: [] } : { questions: [], passages: [passage(slug === 'a' ? 'one' : 'two')] }));
      vault = { ...both.vault(), shownHandle: handleOf('/v'), saveDoc: (async (slug: string, text: string) => {
        await new Promise<void>((resolve) => { saves[slug] = resolve; });
        files[slug] = text;
        await both.save({ [`${slug}.md`]: text });
        return withoutByteOrderMark(text);
      }) as never };
    });
    const [a, b] = ['a', 'b'].map((slug) => ({ ...row, slug })) as [ForYouKeptRow, ForYouKeptRow];
    const end = async (hook: ReturnType<typeof open>, of: ForYouKeptRow) => {
      await vi.waitFor(() => expect(saves[of.slug]).toBeDefined());
      act(() => saves[of.slug]!());
      await vi.waitFor(() => expect(hook.result.current.busyOf(of)).toBe(false));
    };

    it('two documents answered one after the other both keep their answer and its Undo', async () => {
      const hook = open();
      act(() => { hook.result.current.onDraft(a, 'one'); hook.result.current.onDraft(b, 'two'); });
      act(() => hook.result.current.onWrite(a));
      act(() => hook.result.current.onWrite(b));
      await end(hook, a);
      await end(hook, b);
      expect(hook.result.current.landedOf(a)?.typed).toBe('one');
      expect(hook.result.current.landedOf(b)?.typed).toBe('two');
    });

    it('a screen left and opened again still shows the write, takes no second press, and shows what landed', async () => {
      const first = open();
      act(() => first.result.current.onDraft(a, 'one'));
      act(() => first.result.current.onWrite(a));
      await vi.waitFor(() => expect(saves.a).toBeDefined());
      first.unmount();
      const hook = open();
      expect(hook.result.current.busyOf(a)).toBe(true);
      const began = api.read.mock.calls.length;
      act(() => hook.result.current.onWrite(a));
      expect(api.read.mock.calls.length).toBe(began);
      await end(hook, a);
      expect(hook.result.current.landedOf(a)).toMatchObject({ typed: 'one', passage: { text: 'one' } });
    });
  });
});

it('finds the passage a save brought, beside an equal one of the same day', () => {
  const same = passage('Yes.');
  expect(landedPassage({ questions: [], passages: [same] }, { questions: [], passages: [same] }, null, 'Yes.')).toBeNull();
  expect(landedPassage({ questions: [], passages: [same] }, { questions: [], passages: [same, { ...same, line: 12 }] }, null, 'Yes.')).toEqual({ ...same, line: 12 });
  expect(landedPassage({ questions: [{ line: 1, statement: 'Q?' }], passages: [] }, { questions: [{ line: 1, statement: 'Q?' }], passages: [same] }, 'Q?', 'Yes.')).toBeNull();
  const twice = [1, 2].map((line) => ({ line, statement: 'Q?' }));
  expect(landedPassage({ questions: twice, passages: [] }, { questions: twice.slice(1), passages: [same] }, 'Q?', 'Yes.'), 'one of two copies answered').toEqual(same);
  const older = { ...same, text: 'Maybe.', stamp: "(a person's answer, 2026-12-20)" };
  const joined = { ...older, text: 'Q? Maybe.' };
  const asked = { questions: [{ line: 1, statement: 'Q?' }], passages: [older] };
  expect(landedPassage(asked, { questions: [], passages: [joined, same] }, 'Q?', 'Yes.'), 'an older answer beneath the question').toEqual(same);
  expect(landedPassage(asked, { questions: [], passages: [joined] }, 'Q?', 'Yes.'), 'the words typed are not there').toBeNull();
});

it('holds nothing for a document whose name every object answers to', () => {
  clearArrivalMemory();
  const { landed, refused } = keptAnswers.read('/v');
  for (const slug of ['constructor', 'toString', '__proto__']) expect([heldOf(landed, slug), heldOf(refused, slug)]).toEqual([undefined, undefined]);
});

it('holds the texts of a bounded number of answers over all folders, the newest ones', () => {
  clearArrivalMemory();
  const answer = { before: '', after: '', typed: '', question: null, passage: null };
  for (let at = 0; at < 25; at += 1) keptAnswers.land(at % 2 ? '/a' : '/b', `n${at}`, answer);
  const slugs = ['/a', '/b'].flatMap((folder) => Object.keys(keptAnswers.read(folder).landed));
  expect(slugs).toHaveLength(20);
  expect(slugs).not.toContain('n4');
  expect(slugs).toContain('n5');
});
