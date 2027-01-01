import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { waitFor } from '@/tests/helpers/wait-for';
import { VaultConflictError } from '@/entities/vault-session';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';
import { askTextCommand } from '@/tests/helpers/text-commands';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';

import { useReviewMark } from './use-review-mark';

const api = vi.hoisted(() => ({ invoke: vi.fn(), show: vi.fn(), dismiss: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));
vi.mock('@/shared/ui', () => ({ useToast: () => ({ show: api.show, dismiss: api.dismiss }) }));

const SLUG = 'capabilities/refund';
const PATH = `${SLUG}.md`;
/** Keys out of the writer's order, quoted by hand: what a patch of the old values would not give back. */
const note = (state: string) => `---\nreviewed_at: "2026-12-01"   # by hand\nkind: capability\nreview_note: 'Who decides: us?'\n${state}\ntitle: "Refund"\n---\n\nPays back.\n`;
const APPROVED = note("review_state: 'confirmed'");
const ASKED = note('review_state: human_decides');

describe('useReviewMark', () => {
  let folder: HeldVaultThroughRust;
  let disk: string;
  let vault: FixedVault;
  let refuse: Error | null;
  /** What the writer makes of a text before it saves it. */
  let saved: (text: string) => string;

  const open = async (text: string) => {
    disk = text;
    folder = await heldVaultThroughRust({ [PATH]: text });
    api.invoke.mockImplementation((command: string, args: Record<string, unknown>) => (command === 'vault_edit_text' ? askTextCommand(command, args) : folder.invoke(command, args)));
    const saveDoc = async (_slug: string, text: string, { expectedText }: { expectedText: string }) => {
      if (refuse) throw refuse;
      if (withoutByteOrderMark(disk) !== expectedText) throw new VaultConflictError(SLUG, 1, 2);
      disk = saved(text);
      await folder.save({ [PATH]: disk });
      Object.assign(vault, folder.vault());
      return withoutByteOrderMark(disk);
    };
    vault = { ...folder.vault(), saveDoc: saveDoc as never };
  };

  beforeEach(async () => {
    clearArrivalMemory();
    api.show.mockReset();
    api.dismiss.mockReset();
    refuse = null;
    saved = (text) => text;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await open(APPROVED);
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <FixedLocalVault vault={vault}><IntlProvider locale="en" messages={en}>{children}</IntlProvider></FixedLocalVault>
  );
  const doc = () => vault.manifest!.docs.find((held) => held.slug === SLUG)!;
  const pressUndo = () => act(() => api.show.mock.calls[0][2].onClick());

  it('says a review was written, and Undo in its message puts the file back byte for byte', async () => {
    const { result, rerender } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    rerender();
    expect(disk).toMatch(/reviewed_digest: /);
    expect(result.current.undoable(doc())).toBe(true);
    const [message, tone, , about] = api.show.mock.calls[0];
    expect([message, tone, about]).toEqual(['Marked as still right.', 'success', expect.objectContaining({ description: 'Refund' })]);
    await pressUndo();
    // The mark goes once the save has ended, not when it begins.
    await waitFor(() => expect(result.current.marks).toEqual({}));
    expect(disk).toBe(APPROVED);
  });

  it.each([
    ['says it is still right', APPROVED, 'confirm'],
    ['marks a question as decided', ASKED, 'release'],
  ] as const)('keeps the byte order mark of a file when a person %s, and after Undo', async (_what, text, press) => {
    await open(`\uFEFF${text}`);
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => (press === 'confirm' ? result.current.confirm(doc(), { waited: true }) : result.current.release(doc())));
    expect(disk).toMatch(/^\uFEFF---\n/);
    expect(disk).not.toBe(`\uFEFF${text}`);
    await pressUndo();
    await waitFor(() => expect(result.current.marks).toEqual({}));
    expect(disk).toBe(`\uFEFF${text}`);
  });

  it('takes its message away with the screen it was pressed on, and no sooner', async () => {
    const { result, rerender, unmount } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    rerender();
    expect(api.dismiss).not.toHaveBeenCalled();
    unmount();
    expect(api.dismiss).toHaveBeenCalledExactlyOnceWith(api.show.mock.calls[0][3].offer);
  });

  it('writes the moment of the review with its time zone, so it still counts after a restart', async () => {
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    const before = Math.floor(Date.now() / 1000) * 1000;
    await act(() => result.current.confirm(doc(), { waited: true }));
    const written = /^reviewed_at: "?([^"\s]+)"?/m.exec(disk)![1]!;
    expect(written).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    expect(Date.parse(written)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(written)).toBeLessThanOrEqual(Date.now());
  });

  it.each([
    ['names who pressed where another person is named', "reviewed_by: dana\nreview_state: 'confirmed'", 'Min Walker', 'Min Walker'],
    ['names nobody where Git knows no name', "reviewed_by: dana\nreview_state: 'confirmed'", null, null],
    ['adds no name to a document that names nobody', "review_state: 'confirmed'", 'Min Walker', null],
  ])('%s', async (_what, state, author, written) => {
    await open(note(state));
    vault.handle = { rootPath: '/v' } as never;
    const answer = api.invoke.getMockImplementation()!;
    api.invoke.mockImplementation((command: string, args: Record<string, unknown>) => (command === 'git_identity' ? Promise.resolve({ name: author }) : answer(command, args)));
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    expect(/^reviewed_by: "?([^"\n]*)"?$/m.exec(disk)?.[1] ?? null).toBe(written);
    expect(disk).toMatch(/^reviewed_digest: /m);
  });

  it('says which review is being taken back until the file is, and brings it back when that fails', async () => {
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    refuse = new Error('disk is full');
    let taken: Promise<void>;
    act(() => { taken = result.current.undo(SLUG); });
    expect([...result.current.undoing]).toEqual([SLUG]);
    await act(() => taken);
    expect([...result.current.undoing]).toEqual([]);
    expect(Object.keys(result.current.marks)).toEqual([SLUG]);
  });

  it('counts two quick presses on one document as one', async () => {
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    const pressed = doc();
    await act(() => Promise.all([result.current.confirm(pressed, { waited: true }), result.current.confirm(pressed, { waited: true })]));
    expect(api.show.mock.calls.map(([message]) => message)).toEqual(['Marked as still right.']);
    await act(() => result.current.undo(SLUG));
    expect(disk).toBe(APPROVED);
  });

  it('puts back a question that was marked as decided, exactly as it was asked', async () => {
    await open(ASKED);
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.release(doc()));
    expect(disk).not.toContain('Who decides');
    await pressUndo();
    await waitFor(() => expect(result.current.marks).toEqual({}));
    expect(disk).toBe(ASKED);
  });

  it('keeps its Undo when the save gives the note its first uid and binds the review to it', async () => {
    const uid = 'uid: 1f1e2d3c-4b5a-4678-9abc-def012345678\n---\n\nPays';
    saved = (text) => text.replace('---\n\nPays', uid).replace(/^reviewed_digest: .*$/m, `reviewed_digest: ${'a'.repeat(32)}`);
    const { result, rerender } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    rerender();
    expect(result.current.undoable(doc())).toBe(true);
    await pressUndo();
    await waitFor(() => expect(result.current.marks).toEqual({}));
    expect(disk, 'a uid once given stays').toBe(APPROVED.replace('---\n\nPays', uid));
  });

  it('leaves a file that changed after the press, and says so', async () => {
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    disk += 'A line somebody else wrote.\n';
    const changed = disk;
    await pressUndo();
    await waitFor(() => expect(api.show).toHaveBeenLastCalledWith('This document changed since, so its review was left as it is.', 'error'));
    expect(disk).toBe(changed);
  });

  it('never erases an open question by saying the document is still right', async () => {
    await open(ASKED);
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true, name: '환불' }));
    expect(disk).toBe(ASKED);
    expect(api.show).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('still has something to decide'), 'warning', undefined, expect.objectContaining({ description: '환불' }));
  });

  it('names the concept as the pressed row does', async () => {
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true, name: '환불' }));
    expect(api.show.mock.calls[0][3]).toEqual(expect.objectContaining({ description: '환불' }));
  });

  it('keeps nothing to undo when the write was refused, and says so', async () => {
    refuse = new Error('disk is full');
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    expect(api.show).toHaveBeenCalledWith('Could not save your review to the file. Nothing was changed.', 'error');
    expect(result.current.marks).toEqual({});
  });
});
