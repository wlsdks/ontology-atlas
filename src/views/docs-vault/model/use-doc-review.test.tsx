import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';

import { useDocReview } from './use-doc-review';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));
vi.mock('use-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (key: string) => key }));
const evidence = vi.hoisted(() => ({ stalePaths: new Map<string, unknown>(), untold: new Map<string, unknown>() }));
vi.mock('@/features/vault-ontology/model/use-map-evidence-states', () => ({ useMapEvidenceStates: () => evidence }));

const concept = (title: string, review: string) =>
  `---\nkind: capability\ntitle: ${title}\ndisplay_ko: ${title} 기능\n${review}---\n\n${title} does its work.\n`;
const raised = (note: string) => `review_state: human_decides\nreview_note: ${note}\n`;

async function open(files: Record<string, string>) {
  const folder = await heldVaultThroughRust(files);
  api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
  return folder;
}

it('counts what Review lists in the whole folder: raised questions and code that moved, a concept once', async () => {
  const folder = await open({
    'capabilities/checkout.md': concept('Checkout', raised('One capability or two?')),
    'capabilities/refund.md': concept('Refund', ''),
    'capabilities/stock.md': concept('Stock', ''),
  });
  evidence.stalePaths = new Map([['capability:checkout', {}], ['capability:refund', {}]]);
  const wrapper = ({ children }: { children: ReactNode }) => <FixedLocalVault vault={folder.vault()}>{children}</FixedLocalVault>;
  const { result } = renderHook(() => useDocReview({ scopedDocs: folder.vault().manifest!.docs, selectedSlug: null, selectedDoc: null }), { wrapper });
  await waitFor(() => expect(result.current.toReview).toMatchObject({ kind: 'due', total: 2 }));
});
