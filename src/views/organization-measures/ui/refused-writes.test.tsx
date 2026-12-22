import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { holdEditorText } from '@/entities/docs-vault';
import type { useLocalVaultActions } from '@/entities/vault-session';

import type { HandReceipt } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { useAddValue } from '../model/use-add-value';
import { AddValueDialog } from './AddValueDialog';
import { SetTargetDialog } from './SetTargetDialog';

const mocks = vi.hoisted(() => ({ toast: { show: vi.fn(), dismiss: vi.fn() }, undo: vi.fn(), log: vi.fn() }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVaultActions: () => ({ markSelfWrite: vi.fn(), unmarkSelfWrite: vi.fn() }) as unknown as ReturnType<typeof useLocalVaultActions>,
}));
vi.mock('@/shared/ui', async (load) => ({ ...(await load<object>()), useToast: () => mocks.toast }));
vi.mock('@/shared/lib/failures/report-webview-error', () => ({ reportWebviewError: mocks.log }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', async (load) => ({
  ...(await load<object>()), nativeOrganizationUndoHandWrite: mocks.undo,
}));

const RAW = 'organization-hand-judged: claims[2] quote-not-found';
const REFUSAL = { key: 'map.hand.refusal.general', field: 'general' as const, code: RAW };
const GOAL = { slug: 'organization/goals/settle-faster', title: 'Settle faster' };

afterEach(() => vi.clearAllMocks());

function Undo({ created }: { created: HandReceipt['created'] }) {
  const { undo } = useAddValue({ rootPath: '/folder', reread: () => Promise.resolve(null), onAdded: () => {} });
  return <button type="button" onClick={() => void undo({ created, changed: [] })}>undo</button>;
}

describe.each([['en', en], ['ko', ko]] as const)('a refused write on Measures (%s)', (locale, words) => {
  const intl = (children: ReactNode) => render(<IntlProvider locale={locale} messages={words} timeZone="UTC">{children}</IntlProvider>);
  const refusedWith = async (testId: string) => {
    fireEvent.change(screen.getByTestId(`${testId}-number`), { target: { value: '9' } });
    fireEvent.change(screen.getByTestId(`${testId}-sentence`), { target: { value: 'I counted nine.' } });
    fireEvent.click(screen.getByTestId(`${testId}-save`));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(words.organization.map.hand.refusal.general);
    expect(screen.queryByText(/quote-not-found/u)).toBeNull();
    expect(screen.getByTestId(`${testId}-sentence`)).toHaveProperty('value', 'I counted nine.');
    fireEvent.click(screen.getByRole('button', { name: words.acpChat.trouble.details }));
    expect(screen.getByTestId('failure-details').textContent).toContain(RAW);
  };

  it('says the value was not saved, keeps what was typed and folds the refusal', async () => {
    intl(<AddValueDialog target={{ goal: GOAL, measure: { name: 'Open claims', unit: null } }} roles={[]} today="2026-12-22" onSubmit={() => Promise.resolve(REFUSAL)} onClose={() => {}} />);
    await refusedWith('measure-add-value');
  });

  it('says the target was not saved, keeps what was typed and folds the refusal', async () => {
    intl(<SetTargetDialog target={{ goal: GOAL, measure: { name: 'Open claims', unit: null } }} roles={[]} onSubmit={() => Promise.resolve(REFUSAL)} onClose={() => {}} />);
    await refusedWith('measure-set-target');
  });

  it('says a failed Undo in one sentence and sends its text to the app log', async () => {
    const thrown = 'Permission denied (os error 13)';
    mocks.undo.mockRejectedValue(thrown);
    intl(<Undo created={[]} />);
    fireEvent.click(screen.getByText('undo'));
    await waitFor(() => expect(mocks.toast.show).toHaveBeenCalled());
    expect(mocks.toast.show.mock.calls).toEqual([[words.organization.map.hand.refusal.undoGeneral, 'error']]);
    expect(mocks.log).toHaveBeenCalledWith('error', thrown);
  });

  it('leaves the note a value made while the editor holds unsaved words for it, and says so', async () => {
    const release = holdEditorText('local:folder', 'sources/notes/a');
    intl(<Undo created={[{ path: 'sources/notes/a.md', version: 'v1' }]} />);
    fireEvent.click(screen.getByText('undo'));
    await waitFor(() => expect(mocks.toast.show).toHaveBeenCalled());
    release();
    expect(mocks.toast.show.mock.calls).toEqual([[words.organization.map.hand.refusal.changedSince, 'error']]);
    expect(mocks.undo).not.toHaveBeenCalled();
  });
});
