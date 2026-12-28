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
import { landedPassage, useKeptAnswers } from './use-kept-answers';

const api = vi.hoisted(() => ({ invoke: vi.fn(), show: vi.fn(), dismiss: vi.fn(), read: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (actual) => ({ ...(await actual<object>()), isTauri: () => true, invoke: api.invoke }));
vi.mock('@/shared/ui', () => ({ useToast: () => ({ show: api.show, dismiss: api.dismiss }) }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-document-answers', () => ({ readDocumentAnswers: api.read }));

const SLUG = 'capabilities/refund';
const PATH = `${SLUG}.md`;
const ASKS = 'Who approves a refund?';
const NOTE = `\uFEFF---\nkind: capability\nreview_state: human_decides\ntitle: "Refund"\n---\n\nPays back.\n\n## Uncertainty\n\n- ${ASKS}\n`;
const row: ForYouKeptRow = { kind: 'kept', slug: SLUG, note: null, questions: [{ line: 11, statement: ASKS }], name: 'Refund', domain: null, document: null };
const passage = (text: string) => ({ line: 9, text, stamp: "(a person's answer, 2026-12-28)", under: null });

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
      return withoutByteOrderMark(disk);
    };
    vault = { ...folder.vault(), saveDoc: saveDoc as never };
  });

  const open = () => renderHook(() => useKeptAnswers('/v'), {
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
    expect(hook.result.current.refusedOf(row)).toBe('changed');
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
});

it('finds the passage a save brought, beside an equal one of the same day', () => {
  const same = passage('Yes.');
  expect(landedPassage({ questions: [], passages: [same] }, { questions: [], passages: [same] }, null)).toBeNull();
  expect(landedPassage({ questions: [], passages: [same] }, { questions: [], passages: [same, { ...same, line: 12 }] }, null)).toEqual({ ...same, line: 12 });
  expect(landedPassage({ questions: [{ line: 1, statement: 'Q?' }], passages: [] }, { questions: [{ line: 1, statement: 'Q?' }], passages: [same] }, 'Q?')).toBeNull();
});
