import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';
import { useCitingCapabilities } from './use-citing-capabilities';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const PATHS = ['src/pay/card.ts', 'README.md'];

function Citing({ paths }: { paths: readonly string[] }) {
  const citing = useCitingCapabilities(paths, null);
  return <p data-testid="citing">{citing === null ? 'waiting' : [...citing].map(([path, slugs]) => `${path}=${slugs.join('+')}`).join(' ') || 'none'}</p>;
}

let folder: HeldVaultThroughRust;
const page = (paths: readonly string[] = PATHS) => <FixedLocalVault vault={folder.vault()}><Citing paths={paths} /></FixedLocalVault>;
const citing = () => screen.getByTestId('citing').textContent;
const capability = (title: string, path: string) => `---\nkind: capability\ntitle: ${title}\npath: ${path}\n---\n`;

beforeEach(async () => {
  folder = await heldVaultThroughRust({ 'capabilities/pay.md': capability('Pay', 'src/pay'), 'capabilities/ship.md': capability('Ship', 'src/ship') });
  api.invoke.mockReset();
  api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
});

it('names the capabilities that cite a changed file or its folder, by the note each position means', async () => {
  const { rerender } = render(page());
  expect(citing()).toBe('waiting');
  await waitFor(() => expect(citing()).toBe('src/pay/card.ts=capabilities/pay'));

  // A note before the others moves every position; the names follow the revision asked.
  await act(() => folder.save({ 'capabilities/card.md': capability('Card', 'src/pay/card.ts') }));
  rerender(page());
  await waitFor(() => expect(citing()).toBe('src/pay/card.ts=capabilities/card+capabilities/pay'));
});

it('asks nothing about no paths, and puts no path under a capability after a failure', async () => {
  const { rerender } = render(page([]));
  expect(citing()).toBe('none');
  expect(api.invoke).not.toHaveBeenCalled();
  api.invoke.mockRejectedValue('failed');
  rerender(page());
  await waitFor(() => expect(citing()).toBe('none'));
});
