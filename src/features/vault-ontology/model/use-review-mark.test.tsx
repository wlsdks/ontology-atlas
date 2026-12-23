import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { waitFor } from '@/tests/helpers/wait-for';
import { VaultConflictError } from '@/entities/vault-session';
import { askTextCommand } from '@/tests/helpers/text-commands';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';

import { useReviewMark } from './use-review-mark';

const api = vi.hoisted(() => ({ invoke: vi.fn(), show: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));
vi.mock('@/shared/ui', () => ({ useToast: () => ({ show: api.show, dismiss: vi.fn() }) }));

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

  const open = async (text: string) => {
    disk = text;
    folder = await heldVaultThroughRust({ [PATH]: text });
    api.invoke.mockImplementation((command: string, args: Record<string, unknown>) => (command === 'vault_edit_text' ? askTextCommand(command, args) : folder.invoke(command, args)));
    const saveDoc = async (_slug: string, text: string, { expectedText }: { expectedText: string }) => {
      if (refuse) throw refuse;
      if (disk !== expectedText) throw new VaultConflictError(SLUG, 1, 2);
      disk = text;
      await folder.save({ [PATH]: text });
      Object.assign(vault, folder.vault());
    };
    vault = { ...folder.vault(), saveDoc: saveDoc as never };
  };

  beforeEach(async () => {
    clearArrivalMemory();
    api.show.mockReset();
    refuse = null;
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
    expect([message, tone, about]).toEqual(['Marked as still right.', 'success', { description: 'Refund' }]);
    await pressUndo();
    // The mark goes once the save has ended, not when it begins.
    await waitFor(() => expect(result.current.marks).toEqual({}));
    expect(disk).toBe(APPROVED);
  });

  it('puts back a question that was marked as decided, exactly as it was asked', async () => {
    await open(ASKED);
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.release(doc()));
    expect(disk).not.toContain('Who decides');
    await pressUndo();
    await waitFor(() => expect(disk).toBe(ASKED));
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
    expect(api.show).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('still has something to decide'), 'warning', undefined, { description: '환불' });
  });

  it('names the concept as the pressed row does', async () => {
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true, name: '환불' }));
    expect(api.show.mock.calls[0][3]).toEqual({ description: '환불' });
  });

  it('keeps nothing to undo when the write was refused, and says so', async () => {
    refuse = new Error('disk is full');
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    expect(api.show).toHaveBeenCalledWith('Could not save your review to the file. Nothing was changed.', 'error');
    expect(result.current.marks).toEqual({});
  });
});
