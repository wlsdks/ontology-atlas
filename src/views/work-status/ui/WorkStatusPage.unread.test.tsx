import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';

/** The stage for a folder Git did not read: a repository Git refused is not called a folder without one. */

const env = vi.hoisted(() => ({ status: 'ready', attempts: [] as number[] }));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLocalVaultState: () => ({ status: 'loaded', handle: {}, restoreAttempted: true }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTauriVaultRootPath: () => '/work/shop',
}));
vi.mock('@/shared/lib/work-status/tauri-work-status', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isWorkStatusAvailable: () => true,
}));
vi.mock('../model/use-work-status', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useWorkStatus: (_root: string, attempt: number) => {
    env.attempts.push(attempt);
    return { snapshot: { status: env.status, root: '/work/shop', worktrees: [], baseBranch: null }, failed: false, readAtMs: 0 };
  },
}));
vi.mock('@/features/harness-report', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useHarnessRepository: () => null,
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

import { WorkStatusPage } from './WorkStatusPage';

const COPY = en.workStatus;
const without = COPY.notRepository.replace('{folder}', 'shop');

async function openWith(status: string) {
  env.status = status;
  env.attempts = [];
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><WorkStatusPage /></IntlProvider>);
  await act(async () => {});
}

beforeEach(() => window.localStorage.clear());

it('says Git could not read the repository, and reads it again when asked', async () => {
  await openWith('git-refused');
  expect(screen.getByTestId('work-status-stage')).toHaveTextContent(COPY.gitRefused.replace('{repo}', 'shop'));
  expect(screen.getByTestId('work-status-stage')).not.toHaveTextContent(without);
  const before = env.attempts.at(-1)!;
  fireEvent.click(screen.getByTestId('work-status-read-again'));
  expect(env.attempts.at(-1)).toBe(before + 1);
});

it('says the folder is not a repository only when Git found none there', async () => {
  await openWith('not-repository');
  expect(screen.getByTestId('work-status-stage')).toHaveTextContent(without);
  expect(screen.queryByTestId('work-status-read-again')).not.toBeInTheDocument();
});
