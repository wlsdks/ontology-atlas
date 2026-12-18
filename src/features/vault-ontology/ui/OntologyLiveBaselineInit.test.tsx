import { act, render, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getChangeBaseline, setChangeBaselineScope } from '@/entities/knowledge-graph';
import type { GraphChanges } from '@/shared/lib/open-vault/graph-protocol';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

import { useChangesSinceBaseline } from '../model/use-changes-since-baseline';
import { OntologyLiveBaselineInit } from './OntologyLiveBaselineInit';

const FILES = {
  'capabilities/a.md': '---\nkind: capability\ntitle: A\ndepends_on: [b]\n---\n',
  'capabilities/b.md': '---\nkind: capability\ntitle: B\n---\n',
};

let drawn: (GraphChanges | null)[] = [];
function Reader() {
  drawn.push(useChangesSinceBaseline());
  return null;
}
const page = (folder: HeldVaultThroughRust, example = false) => (
  <IntlProvider locale="en" messages={{}}>
    <FixedLocalVault vault={{ ...folder.vault(), example }}><OntologyLiveBaselineInit /><Reader /></FixedLocalVault>
  </IntlProvider>
);
const storedKeys = () => Object.keys(window.localStorage).filter((key) => key.startsWith('demo:change-baseline'));

describe('the folder measured against the baseline the page keeps', () => {
  beforeEach(() => {
    drawn = [];
    api.invoke.mockReset();
  });
  afterEach(() => {
    setChangeBaselineScope('local:elsewhere');
    window.localStorage.clear();
  });

  async function open(files: Record<string, string> = FILES) {
    const folder = await heldVaultThroughRust(files);
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
    return folder;
  }

  it('marks a folder once, then says what a save changed', async () => {
    const folder = await open();
    const { rerender } = render(page(folder));
    await waitFor(() => expect(getChangeBaseline()?.ids).toEqual(['capability:a', 'capability:b']));
    await waitFor(() => expect(drawn.at(-1)).toMatchObject({ total: 0 }));
    const marked = getChangeBaseline();
    expect(storedKeys()).toHaveLength(1);

    await folder.save({ 'capabilities/b.md': '---\nkind: capability\ntitle: Renamed\n---\n', 'capabilities/c.md': '---\nkind: capability\n---\n' });
    rerender(page(folder));
    await waitFor(() => expect(drawn.at(-1)).toMatchObject({ addedConcepts: 1, changedConcepts: 1, touched: ['capability:c', 'capability:b'] }));
    expect(getChangeBaseline()).toBe(marked);
  });

  it('asks for no baseline and stores none while the example is open', async () => {
    const folder = await open();
    render(page(folder, true));
    await waitFor(() => expect(drawn.at(-1)).toMatchObject({ total: 0 }));
    await act(() => Promise.allSettled(api.invoke.mock.results.map(({ value }) => value)));
    expect(getChangeBaseline()).toBeNull();
    expect(storedKeys()).toEqual([]);
  });

  it('restores the baseline of the last run instead of marking again', async () => {
    const first = render(page(await open()));
    await waitFor(() => expect(storedKeys()).toHaveLength(1));
    first.unmount();
    act(() => setChangeBaselineScope('local:elsewhere'));

    render(page(await open({ ...FILES, 'capabilities/c.md': '---\nkind: capability\n---\n' })));
    await waitFor(() => expect(drawn.at(-1)).toMatchObject({ total: 1, addedConcepts: 1 }));
    expect(getChangeBaseline()!.ids).toEqual(['capability:a', 'capability:b']);
  });

  it('marks at the next revision when Rust refused this one as outdated', async () => {
    const folder = await open();
    api.invoke.mockImplementation(() => Promise.reject('stale-revision'));
    const { rerender } = render(page(folder));
    await waitFor(() => expect(api.invoke).toHaveBeenCalled());
    await act(() => Promise.allSettled(api.invoke.mock.results.map(({ value }) => value)));
    expect(getChangeBaseline()).toBeNull();

    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
    await folder.save({ 'capabilities/c.md': '---\nkind: capability\n---\n' });
    rerender(page(folder));
    await waitFor(() => expect(getChangeBaseline()?.ids).toHaveLength(3));
  });
});
