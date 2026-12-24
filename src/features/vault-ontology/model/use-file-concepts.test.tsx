import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';
import { resetGitAnswers } from './git-answers';
import { useFileConcepts } from './use-file-concepts';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const PATHS = ['src/pay/card.ts', 'README.md'];

function Concepts({ paths }: { paths: readonly string[] }) {
  const concepts = useFileConcepts(paths, null, null);
  const told = [...(concepts ?? [])].map(([path, answer]) => `${path}=${answer.kind === 'touches' ? answer.marks.map((mark) => mark.note).join('+') : answer.kind}`);
  return <p data-testid="concepts">{concepts === null ? 'waiting' : told.join(' ') || 'none'}</p>;
}

let folder: HeldVaultThroughRust;
const page = (paths: readonly string[] = PATHS) => <FixedLocalVault vault={folder.vault()}><Concepts paths={paths} /></FixedLocalVault>;
const concepts = () => screen.getByTestId('concepts').textContent;
const capability = (title: string, path: string) => `---\nkind: capability\ntitle: ${title}\npath: ${path}\n---\n`;

beforeEach(async () => {
  resetGitAnswers();
  folder = await heldVaultThroughRust({ 'capabilities/pay.md': capability('Pay', 'src/pay'), 'capabilities/ship.md': capability('Ship', 'src/ship') });
  api.invoke.mockReset();
  api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
});

it('names the concepts each file touches, and again once the map is edited', async () => {
  const { rerender } = render(page());
  expect(concepts()).toBe('waiting');
  await waitFor(() => expect(concepts()).toBe('src/pay/card.ts=capabilities/pay README.md=no-concept'));

  await act(() => folder.save({ 'capabilities/card.md': capability('Card', 'src/pay/card.ts') }));
  rerender(page());
  await waitFor(() => expect(concepts()).toBe('src/pay/card.ts=capabilities/card README.md=no-concept'));
});

it('asks nothing about no paths, and has no answer after a failure', async () => {
  const { rerender } = render(page([]));
  expect(concepts()).toBe('none');
  expect(api.invoke).not.toHaveBeenCalled();
  api.invoke.mockRejectedValue('failed');
  rerender(page());
  await waitFor(() => expect(concepts()).toBe('none'));
});
