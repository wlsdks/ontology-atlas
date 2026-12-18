import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';
import { useFolderAnswer } from './use-folder-answer';

const ask = vi.fn<(at: OpenVaultIdentity) => Promise<string>>();

function Screen({ name, isShown = true }: { name: string; isShown?: boolean }) {
  return <p data-testid={name}>{useFolderAnswer('question', ask, isShown) ?? 'none'}</p>;
}

let folder: HeldVaultThroughRust;
const page = (dockShown: boolean) => (
  <FixedLocalVault vault={folder.vault()}>
    <Screen name="map" />
    <Screen name="list" />
    <Screen name="dock" isShown={dockShown} />
  </FixedLocalVault>
);
const shown = () => ['map', 'list', 'dock'].map((name) => screen.getByTestId(name).textContent);
const save = async (title: string) => act(() => folder.save({ 'a.md': `---\nkind: capability\ntitle: ${title}\n---\n` }));

beforeEach(async () => {
  ask.mockReset();
  ask.mockImplementation(({ revision }) => Promise.resolve(`at ${revision}`));
  folder = await heldVaultThroughRust({ 'a.md': '---\nkind: capability\ntitle: A\n---\n' });
});

it('asks once for each revision, however many screens draw the answer', async () => {
  const { rerender } = render(page(true));
  await waitFor(() => expect(shown()).toEqual(['at 1', 'at 1', 'at 1']));
  await save('B');
  rerender(page(true));
  await waitFor(() => expect(shown()).toEqual(['at 2', 'at 2', 'at 2']));
  expect(ask.mock.calls.map(([at]) => at.revision)).toEqual([1, 2]);
});

it('asks nothing for a screen that is not shown, which opens on the last answer it had', async () => {
  const alone = (isShown: boolean) => <FixedLocalVault vault={folder.vault()}><Screen name="dock" isShown={isShown} /></FixedLocalVault>;
  const dock = () => screen.getByTestId('dock').textContent;
  const { rerender } = render(alone(false));
  await act(async () => undefined);
  expect(ask).not.toHaveBeenCalled();
  rerender(alone(true));
  await waitFor(() => expect(dock()).toBe('at 1'));

  rerender(alone(false));
  await save('B');
  rerender(alone(false));
  await save('C');
  rerender(alone(false));
  expect(ask).toHaveBeenCalledTimes(1);

  let answer: (value: string) => void = () => undefined;
  ask.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  rerender(alone(true));
  expect(dock()).toBe('at 1');
  await act(async () => answer('at 3'));
  expect(dock()).toBe('at 3');
  expect(ask).toHaveBeenCalledTimes(2);
});

it('asks again after a failure', async () => {
  ask.mockRejectedValueOnce('read-failed');
  const { unmount } = render(page(false));
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  unmount();
  render(page(false));
  await waitFor(() => expect(shown().slice(0, 2)).toEqual(['at 1', 'at 1']));
  expect(ask).toHaveBeenCalledTimes(2);
});
