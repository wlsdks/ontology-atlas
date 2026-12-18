import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentRef } from '@/entities/docs-vault';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';
import { useDocumentDetail } from './use-document-detail';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

/** Answers waiting for the test to let them through, oldest first, to observe what shows meanwhile. */
let held: Array<() => void> = [];
const release = () => act(async () => held.shift()!());

/** Opens `files` and answers each question about them once the test releases it. */
async function open(files: Record<string, string>) {
  const folder = await heldVaultThroughRust(files);
  api.invoke.mockImplementation(async (command: string, args: unknown) => {
    const answer = await folder.invoke(command, args);
    await new Promise<void>((resolve) => held.push(resolve));
    return answer;
  });
  return folder;
}

function withFolder(get: () => FixedVault) {
  return function FolderProvider({ children }: { children: ReactNode }) {
    return <FixedLocalVault vault={get()}>{children}</FixedLocalVault>;
  };
}

/** The note as the folder now holds it, with the time its next read is asked at. */
const refOf = (vault: FixedVault, slug = 'a'): DocumentRef => vault.manifest!.docs.find((doc) => doc.slug === slug)!;
const firstHeading = (detail: ReturnType<typeof useDocumentDetail>) => detail?.headings[0]?.text;
const asked = () => waitFor(() => expect(held).not.toHaveLength(0));

describe('useDocumentDetail', () => {
  beforeEach(() => {
    held = [];
    api.invoke.mockReset();
  });

  function show(vault: () => FixedVault, doc: () => DocumentRef | null) {
    return renderHook(() => useDocumentDetail(doc()), { wrapper: withFolder(vault) });
  }

  it('is pending, never empty, until Rust has read the note', async () => {
    const vault = (await open({ 'a.md': '# A\n\n## Part\n\nfour words of body' })).vault();
    const { result } = show(() => vault, () => refOf(vault));
    await asked();
    expect(result.current).toBeUndefined();
    await release();
    await waitFor(() => expect(result.current?.headings.map((heading) => heading.text)).toEqual(['A', 'Part']));
    expect(result.current?.excerpt).toContain('four words of body');
  });

  it('keeps the shown detail while a newer version of the same note is read', async () => {
    const folder = await open({ 'a.md': '# Before' });
    let vault = folder.vault();
    const { result, rerender } = show(() => vault, () => refOf(vault));
    await asked();
    await release();
    await waitFor(() => expect(firstHeading(result.current)).toBe('Before'));

    await folder.save({ 'a.md': '# After' });
    vault = folder.vault();
    rerender();
    await asked();
    expect(firstHeading(result.current)).toBe('Before');
    await release();
    await waitFor(() => expect(firstHeading(result.current)).toBe('After'));
  });

  it('shows a note read before at once, without asking again, also after another note is saved', async () => {
    const folder = await open({ 'a.md': '# Alpha', 'b.md': '# Beta', 'c.md': '# Third' });
    let vault = folder.vault();
    let slug = 'a';
    const { result, rerender } = show(() => vault, () => refOf(vault, slug));
    await asked();
    await release();
    await waitFor(() => expect(firstHeading(result.current)).toBe('Alpha'));
    slug = 'b';
    rerender();
    await asked();
    await release();
    await waitFor(() => expect(firstHeading(result.current)).toBe('Beta'));
    slug = 'a';
    rerender();
    expect(firstHeading(result.current)).toBe('Alpha');

    await folder.save({ 'c.md': '# Third, again' });
    vault = folder.vault();
    const before = api.invoke.mock.calls.length;
    rerender();
    expect(firstHeading(result.current)).toBe('Alpha');
    expect(api.invoke.mock.calls.length).toBe(before);
  });

  it('keeps the detail while the folder picker is open over the loaded folder', async () => {
    const vault = (await open({ 'a.md': '# Kept' })).vault();
    const doc = refOf(vault);
    const { result, rerender } = show(() => vault, () => doc);
    await asked();
    await release();
    await waitFor(() => expect(firstHeading(result.current)).toBe('Kept'));
    Object.assign(vault, { status: 'opening' });
    rerender();
    expect(firstHeading(result.current)).toBe('Kept');
  });

  it('forgets the shown detail once no document is shown, holding nothing of its folder', async () => {
    const folder = await open({ 'a.md': '# First' });
    let vault = folder.vault();
    let shown = true;
    const { result, rerender } = show(() => vault, () => (shown ? refOf(vault) : null));
    await asked();
    await release();
    await waitFor(() => expect(firstHeading(result.current)).toBe('First'));

    shown = false;
    rerender();
    await folder.save({ 'a.md': '# Second' });
    vault = folder.vault();
    shown = true;
    rerender();
    expect(result.current).toBeUndefined();
  });

  it('answers nothing from the earlier folder after a folder switch', async () => {
    let vault = (await open({ 'a.md': '# Earlier' })).vault();
    const { result, rerender } = show(() => vault, () => refOf(vault));
    await asked();
    await release();
    await waitFor(() => expect(firstHeading(result.current)).toBe('Earlier'));

    vault = (await open({ 'a.md': '# Next' })).vault();
    rerender();
    expect(result.current).toBeUndefined();
    await asked();
    await release();
    await waitFor(() => expect(firstHeading(result.current)).toBe('Next'));
  });
});
