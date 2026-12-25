import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { wroteInApp } from '@/shared/lib/edit-provenance/app-write-windows';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { ClosePromiseDialog } from './ClosePromiseDialog';

const mocks = vi.hoisted(() => ({ toast: { show: vi.fn(), dismiss: vi.fn() }, add: vi.fn(), undo: vi.fn() }));
vi.mock('@/shared/ui', async (load) => ({ ...(await load<object>()), useToast: () => mocks.toast }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', async (load) => ({
  ...(await load<object>()), nativeOrganizationAddRelation: mocks.add, nativeOrganizationUndoHandWrite: mocks.undo,
}));

afterEach(() => vi.clearAllMocks());

const PROMISE = { slug: 'organization/commitments/ledger-access', title: 'Ledger access' };
const LEAD = { slug: 'organization/roles/finance-lead', title: 'Finance lead' };
const RECEIPT = { created: [{ path: 'sources/notes/2026-12-10-1.md', version: 'v1' }], changed: [] };

function open(locale: 'en' | 'ko' = 'en') {
  const seen = { onChanged: vi.fn(() => Promise.resolve()), onRecorded: vi.fn(), onClose: vi.fn() };
  render(
    <IntlProvider locale={locale} messages={locale === 'en' ? en : ko} timeZone="UTC">
      <ClosePromiseDialog promise={PROMISE} roles={[LEAD]} rootPath="/work/customer" {...seen} />
    </IntlProvider>,
  );
  return seen;
}
const press = (testId: string) => fireEvent.click(screen.getByTestId(testId));
const write = (sentence: string) => fireEvent.change(screen.getByTestId('close-promise-sentence'), { target: { value: sentence } });
const missing = () => screen.queryByTestId('hand-form-missing')?.dataset.missing ?? null;
function answerAll(outcome: 'done' | 'dropped' = 'done') {
  press(`close-promise-${outcome}`);
  press('close-promise-basis-seen');
  write('The key arrived this morning.');
}

describe('recording how a promise ended', () => {
  it('chooses nothing beforehand and asks for each answer in turn', () => {
    open();
    expect(missing()).toBe('outcome');
    expect(screen.getByTestId('close-promise-save')).toHaveProperty('disabled', true);
    press('close-promise-done');
    expect(missing()).toBe('basis');
    press('close-promise-basis-seen');
    expect(missing()).toBe('sentence');
    write('The key arrived this morning.');
    expect(missing()).toBeNull();
    expect(screen.getByTestId('close-promise-save')).toHaveProperty('disabled', false);
  });

  it('writes what was answered as the app’s own, reads again, then offers an Undo that takes it back once', async () => {
    let writtenHere = false;
    mocks.add.mockImplementation(async () => {
      writtenHere = wroteInApp('/work/customer', Date.now(), PROMISE.slug);
      return { note: 'sources/notes/2026-12-10-1.md', receipt: RECEIPT };
    });
    const seen = open();
    answerAll('dropped');
    press('close-promise-save');
    await waitFor(() => expect(seen.onRecorded).toHaveBeenCalledOnce());
    expect(mocks.add).toHaveBeenCalledExactlyOnceWith('/work/customer', {
      from: PROMISE.slug, says: 'state', to: 'dropped', basis: 'seen', by: null, when: todayStamp(), sentence: 'The key arrived this morning.', today: todayStamp(),
    });
    expect(writtenHere).toBe(true);
    expect(seen.onChanged).toHaveBeenCalledExactlyOnceWith('closed');
    const [said, , action] = mocks.toast.show.mock.calls[0];
    expect(said).toBe('Ledger access: recorded as dropped');

    mocks.undo.mockResolvedValue(undefined);
    action.onClick();
    action.onClick();
    await waitFor(() => expect(seen.onChanged).toHaveBeenLastCalledWith('reopened'));
    expect(mocks.undo).toHaveBeenCalledExactlyOnceWith('/work/customer', RECEIPT);
  });

  it.each(['en', 'ko'] as const)('says beside the day which record it comes before, and keeps what was typed (%s)', async (locale) => {
    mocks.add.mockRejectedValue('organization-hand-newer-state: 2026-12-04');
    const seen = open(locale);
    answerAll();
    press('close-promise-save');
    const refusal = await screen.findByTestId('close-promise-refusal');
    expect(refusal.dataset.field).toBe('when');
    expect(refusal.textContent).toContain(locale === 'en' ? 'December 4' : '12월 4일');
    expect(screen.getByTestId('close-promise-sentence')).toHaveProperty('value', 'The key arrived this morning.');
    expect(seen.onRecorded).not.toHaveBeenCalled();
    expect(seen.onChanged).not.toHaveBeenCalled();
    expect(screen.getByTestId('close-promise-save')).toHaveProperty('disabled', false);
  });

  it('says the file needs correcting when its last record is dated after today', async () => {
    mocks.add.mockRejectedValue('organization-hand-newer-state: 2099-11-12');
    open();
    answerAll();
    press('close-promise-save');
    const refusal = await screen.findByTestId('close-promise-refusal');
    expect(refusal.dataset.field).toBe('general');
    expect(refusal.textContent).toContain('November 12, 2099');
  });

  it('offers the Undo again after a refusal that can pass, and not after one that cannot', async () => {
    mocks.add.mockResolvedValue({ note: 'sources/notes/2026-12-10-1.md', receipt: { ...RECEIPT } });
    const seen = open();
    answerAll();
    press('close-promise-save');
    await waitFor(() => expect(seen.onRecorded).toHaveBeenCalledOnce());
    const last = () => mocks.toast.show.mock.calls.at(-1)!;

    mocks.undo.mockRejectedValue('organization-file-changed');
    last()[2].onClick();
    await waitFor(() => expect(last()[0]).toBe(en.organization.map.hand.refusal.fileChanged));
    mocks.undo.mockRejectedValue('organization-hand-changed-since: organization/_log.md');
    last()[2].onClick();
    await waitFor(() => expect(last()[0]).toBe(en.organization.map.hand.refusal.changedSince));
    expect(last()[2]).toBeUndefined();
    expect(seen.onChanged).toHaveBeenCalledExactlyOnceWith('closed');
  });

  it('stops offering Record once somebody else recorded an outcome, and reads the page again', async () => {
    mocks.add.mockRejectedValue('organization-hand-already-closed: done');
    const seen = open();
    answerAll();
    press('close-promise-save');
    await screen.findByTestId('close-promise-refusal');
    expect(seen.onChanged).toHaveBeenCalledExactlyOnceWith('closed');
    expect(screen.getByTestId('close-promise-save')).toHaveProperty('disabled', true);
    expect(seen.onRecorded).not.toHaveBeenCalled();
  });
});
