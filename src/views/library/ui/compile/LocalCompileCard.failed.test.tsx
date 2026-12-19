import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import { expect, it, vi } from 'vitest';

import ko from '../../../../../messages/ko.json';

/** The card over the real Compile hook, with the app's turn ending in each failure it can give. */

const turn = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('@/features/vault-agent/model/compile/run-compile-turn', () => ({ runCompileTurn: turn.run }));
const vault = vi.hoisted(() => ({ fileHandles: new Map(), manifest: { docs: [] }, createDoc: vi.fn(), saveDoc: vi.fn(), refresh: vi.fn() }));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLocalVault: () => vault,
  useVaultSessionIdentityScope: () => 'folder',
}));

import { useLocalCompile } from '@/features/vault-agent';
import { LocalCompileCard } from './LocalCompileCard';

const labels = { createFile: (path: string) => path, modifyFile: (path: string) => path };
const endpoint = { baseUrl: 'http://localhost:11434', model: 'local' };
const NO_SOURCES: never[] = [];
function Card() {
  const session = useLocalCompile({ vaultRoot: '/vault', endpoint, sources: NO_SOURCES, labels });
  return (
    <>
      <button type="button" onClick={() => void session.run('write it up')}>run</button>
      <LocalCompileCard session={session} model="local" t={useTranslations('library')} />
    </>
  );
}

it.each(['network-failed', 'timed-out', 'rate-limited', 'rejected', 'audit-blocked', 'cloud-model', 'cloud-model-unconfirmed', 'provider-refused', 'failed'])(
  'gives the reason %s in the language of the screen', async (code) => {
    turn.run.mockResolvedValue({ kind: 'failed', code, detail: null });
    render(<IntlProvider locale="ko" messages={ko} timeZone="UTC"><Card /></IntlProvider>);
    fireEvent.click(screen.getByText('run'));
    const card = await screen.findByTestId('library-local-compile-failed');
    expect(card).not.toHaveTextContent(/[a-z]{3,} [a-z]{3,}/i);
    expect(card).not.toHaveTextContent(code);
  });
