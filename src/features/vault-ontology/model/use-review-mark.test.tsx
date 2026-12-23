import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { waitFor } from '@/tests/helpers/wait-for';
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
const noteWith = (keys: string) => `---\nkind: capability\ntitle: Refund\n${keys}---\n\nPays back.\n`;

describe('useReviewMark', () => {
  let folder: HeldVaultThroughRust;
  let writes: Record<string, unknown>[];
  let vault: FixedVault;
  let refuse: Error | null;

  beforeEach(async () => {
    folder = await heldVaultThroughRust({ [`${SLUG}.md`]: noteWith('review_state: human_decides\nreview_note: Who decides?\n') });
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
    api.show.mockReset();
    writes = [];
    refuse = null;
    const updateFrontmatter = async (_slug: string, patch: Record<string, unknown>) => {
      if (refuse) throw refuse;
      writes.push(patch);
      const keys = Object.entries(patch).filter(([, value]) => value !== null).map(([key, value]) => `${key}: ${String(value)}\n`).join('');
      await folder.save({ [`${SLUG}.md`]: noteWith(keys) });
      Object.assign(vault, folder.vault());
      return true;
    };
    vault = { ...folder.vault(), updateFrontmatter: updateFrontmatter as never };
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <FixedLocalVault vault={vault}><IntlProvider locale="en" messages={en}>{children}</IntlProvider></FixedLocalVault>
  );
  const doc = () => vault.manifest!.docs.find((held) => held.slug === SLUG)!;

  it('says a check was written, and Undo in its message puts back what the document said before', async () => {
    const { result, rerender } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    rerender();
    expect(writes[0]).toMatchObject({ review_state: 'confirmed', review_note: null });
    expect(result.current.undoable(doc())).toBe(true);
    const [message, tone, action, about] = api.show.mock.calls[0];
    expect([message, tone, about]).toEqual(['Marked as still right.', 'success', { description: 'Refund' }]);
    act(() => action.onClick());
    // The mark goes once the save has ended, not when it begins.
    await waitFor(() => expect(result.current.marks).toEqual({}));
    expect(writes[1]).toMatchObject({ review_state: 'human_decides', review_note: 'Who decides?', reviewed_digest: null });
    expect(writes).toHaveLength(2);
  });

  it('names the concept as the pressed row does', async () => {
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true, name: '환불' }));
    expect(api.show.mock.calls[0][3]).toEqual({ description: '환불' });
  });

  it('keeps nothing to undo when the write was refused, and says so', async () => {
    refuse = new Error('disk is full');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderHook(() => useReviewMark(), { wrapper });
    await act(() => result.current.confirm(doc(), { waited: true }));
    expect(api.show).toHaveBeenCalledWith('Could not save your review to the file. Nothing was changed.', 'error');
    expect(result.current.marks).toEqual({});
  });
});
