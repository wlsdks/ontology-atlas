import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DocumentDraft } from '@/shared/lib/open-vault/validation-protocol';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';

import { useDocumentProblems } from './use-document-problems';
import { useReviewRows, useReviewStanding } from './use-review-rows';
import { useVaultConceptGaps } from './use-vault-concept-gaps';
import { useVaultProblemCounts } from './use-vault-validation';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const UID = '0f0e5f1a-6c53-4a1b-9c2f-2f0f7b6a1d3';
const concept = (place: number, lines: string, body = '') => `---\nuid: ${UID}${place}\n${lines}---\n${body}`;
const FILES = {
  'domains/billing.md': concept(0, 'kind: domain\ntitle: Billing\nslug: domains/billing\ncapabilities: [capabilities/refund]\n', 'Charges a card once for each order a shopper confirms.\n\n## Includes\n\n- Charging\n\n## Excludes\n\n- Shipping\n\n## Uncertainty\n\n- Chargebacks were not read\n'),
  'capabilities/pay.md': concept(1, 'kind: capability\ntitle: Pay\nslug: capabilities/pay\nelements: [elements/gone, src/pay.ts]\n'),
  'capabilities/refund.md': concept(2, 'kind: capability\ntitle: Refund\nslug: capabilities/refund\nreview_state: human_decides\nreview_note: Who decides?\n'),
  'notes/trip.md': '---\nrelates: [nowhere]\n---\n\nA person\'s own note.\n',
  'notes/plain.md': '# Plain\n',
};

async function open(files: Record<string, string> = FILES): Promise<HeldVaultThroughRust> {
  const folder = await heldVaultThroughRust(files);
  api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
  return folder;
}

const inside = (folder: HeldVaultThroughRust) =>
  function Vault({ children }: { children: ReactNode }) {
    return <FixedLocalVault vault={folder.vault()}>{children}</FixedLocalVault>;
  };

describe('what Rust finds in the open folder', () => {
  beforeEach(() => {
    api.invoke.mockReset();
  });

  it('counts exactly what its documents list', async () => {
    const folder = await open();
    const wrapper = inside(folder);
    const counts = renderHook(() => useVaultProblemCounts(), { wrapper });
    await waitFor(() => expect(counts.result.current).not.toBeNull());

    let listed = 0;
    for (const { slug } of folder.vault().manifest!.docs) {
      const problems = renderHook(() => useDocumentProblems(slug, null), { wrapper });
      await waitFor(() => expect(problems.result.current).not.toBeNull());
      listed += problems.result.current!.issues.length + problems.result.current!.dangling.length;
      problems.unmount();
    }
    const { errors, warnings } = counts.result.current!;
    expect(errors + warnings).toBe(listed);
    expect(listed).toBeGreaterThan(0);
  });

  it('names what one document lacks, and judges a kind change as it would be saved', async () => {
    const wrapper = inside(await open());
    const { result, rerender } = renderHook(
      ({ draft }: { draft: DocumentDraft | null }) => useDocumentProblems('capabilities/pay', draft),
      { wrapper, initialProps: { draft: null as DocumentDraft | null } },
    );
    await waitFor(() => expect(result.current?.dangling).toEqual(['elements/gone']));
    const codes = () => result.current!.issues.map((issue) => issue.code);
    expect(codes()).toEqual(expect.arrayContaining(['missing-expected-field', 'definition-missing']));

    const saved = codes();
    rerender({ draft: { kind: 'element', domain: 'domains/billing', movesTo: null } });
    // The saved document's findings stay drawn until the draft's answer is in.
    expect(codes()).toEqual(saved);
    await waitFor(() => expect(codes()).toContain('slug-outside-kind-folder'));
    expect(codes()).not.toContain('missing-expected-field');
  });

  it('names the concepts a person can finish, and gives a person’s own note no gap', async () => {
    const { result } = renderHook(() => useVaultConceptGaps(), { wrapper: inside(await open()) });
    await waitFor(() => expect([...result.current.definition].sort()).toEqual(['capabilities/pay', 'capabilities/refund']));
    expect(result.current.domain.has('capabilities/pay')).toBe(true);
    expect(result.current.definition.has('notes/plain')).toBe(false);
    expect(result.current.domain.has('notes/plain')).toBe(false);
  });

  it('keeps the review rows shown through a save until the next revision is answered', async () => {
    const folder = await open();
    const { result, rerender } = renderHook(() => useReviewRows(), { wrapper: inside(folder) });
    await waitFor(() => expect(result.current.rows.map((row) => row.slug)).toEqual(['capabilities/refund']));
    await act(() => folder.save({ 'capabilities/stock.md': concept(4, 'kind: capability\ntitle: Stock\nreview_state: human_decides\n') }));
    rerender();
    expect(result.current.rows.length).toBeGreaterThan(0);
    await waitFor(() => expect(result.current.rows.map((row) => row.slug).sort()).toEqual(['capabilities/refund', 'capabilities/stock']));
  });

  it('says how an approval stands, and nothing of a document nobody names', async () => {
    const wrapper = inside(await open({ 'a.md': concept(0, `kind: domain\ntitle: A\nreview_state: confirmed\nreviewed_digest: ${'a'.repeat(32)}\n`) }));
    const standing = renderHook(() => useReviewStanding('a'), { wrapper });
    await waitFor(() => expect(standing.result.current).toBe('changed-since-review'));
    expect(renderHook(() => useReviewStanding(null), { wrapper }).result.current).toBeNull();
  });
});
