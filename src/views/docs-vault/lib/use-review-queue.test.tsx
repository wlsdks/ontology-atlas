import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';

import { useReviewQueue } from './use-review-queue';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));
vi.mock('use-intl', () => ({ useLocale: () => 'ko' }));

const concept = (title: string, review: string) =>
  `---\nkind: capability\ntitle: ${title}\ndisplay_ko: ${title} 기능\n${review}---\n\n${title} does its work.\n`;
const raised = (note: string) => `review_state: human_decides\nreview_note: ${note}\n`;

async function open(files: Record<string, string>) {
  const folder = await heldVaultThroughRust(files);
  api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
  return folder;
}

function queueOf(folder: HeldVaultThroughRust, shown?: readonly string[]) {
  const wrapper = ({ children }: { children: ReactNode }) => <FixedLocalVault vault={folder.vault()}>{children}</FixedLocalVault>;
  const docs = folder.vault().manifest!.docs.filter((doc) => shown?.includes(doc.slug) ?? true);
  return renderHook(() => useReviewQueue(docs), { wrapper });
}

describe('useReviewQueue', () => {
  beforeEach(() => {
    api.invoke.mockReset();
  });

  it('lists what waits for a person, named in the reader’s language, and only what this reader shows', async () => {
    const folder = await open({
      'capabilities/checkout.md': concept('Checkout', raised('One capability or two?')),
      'capabilities/refund.md': concept('Refund', raised('Who decides?')),
      'capabilities/stock.md': concept('Stock', ''),
    });
    const { result } = queueOf(folder, ['capabilities/checkout', 'capabilities/stock']);
    await waitFor(() =>
      expect(result.current).toEqual([
        expect.objectContaining({ slug: 'capabilities/checkout', title: 'Checkout 기능', reason: 'raised', note: 'One capability or two?' }),
      ]),
    );
  });

  it('draws the rows it already had on the first frame of a remount, so the tree below does not drop', async () => {
    const folder = await open({ 'capabilities/checkout.md': concept('Checkout', raised('One capability or two?')) });
    const first = queueOf(folder);
    await waitFor(() => expect(first.result.current).toHaveLength(1));
    first.unmount();
    expect(queueOf(folder).result.current.map((row) => row.slug)).toEqual(['capabilities/checkout']);
  });

  it('asks nothing of a folder where no document carries a review', async () => {
    const folder = await open({ 'capabilities/stock.md': concept('Stock', '') });
    expect(queueOf(folder).result.current).toEqual([]);
    await Promise.resolve();
    expect(api.invoke).not.toHaveBeenCalledWith('open_vault_validation', expect.anything());
  });
});
