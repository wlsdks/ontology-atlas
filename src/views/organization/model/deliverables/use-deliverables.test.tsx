import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { nativeOrganizationDeliverables, type DeliverablesAnswer } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { useDeliverables } from './use-deliverables';

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', () => ({ nativeOrganizationDeliverables: vi.fn() }));

const listing = (...paths: string[]) => ({ items: paths.map((path) => ({ path, title: path })), documents: [] }) as unknown as DeliverablesAnswer;

it('shows what a read told its caller though a later read still runs, and never an older one after it', async () => {
  const answers: ((answer: DeliverablesAnswer) => void)[] = [];
  vi.mocked(nativeOrganizationDeliverables).mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
  const { result, rerender } = renderHook(({ overview }) => useDeliverables('/work', overview), { initialProps: { overview: {} } });
  await act(async () => answers[0]!(listing()));
  let told: unknown;
  act(() => { void result.current.readNow().then((read) => { told = read?.items[0]?.path; }); });
  // The turn's end read the folder, so the list is read once more beside it.
  rerender({ overview: {} });
  await act(async () => answers[1]!(listing('deliverables/weekly.md')));
  expect(told).toBe('deliverables/weekly.md');
  expect(result.current.read?.items.map(({ path }) => path)).toEqual(['deliverables/weekly.md']);

  act(() => { void result.current.readNow(); });
  await act(async () => answers[3]!(listing('deliverables/weekly.md', 'deliverables/scope.md')));
  await act(async () => answers[2]!(listing()));
  expect(result.current.read?.items).toHaveLength(2);
});
