import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { ToastProvider } from '@/shared/ui';
import { certaintyIndex } from '../model/answer-certainty';
import { OrganizationDetail } from './OrganizationDetail';

afterEach(cleanup);

const answered = (answer: string, standing = true) => ({ answer, to: null, standing, retired: standing ? null : 'olderWord', claims: [], claimIds: [] });
const documentOf = (type: string, states: ReturnType<typeof answered>[]) => ({
  slug: 'organization/commitments/ledger-access', type, title: 'Ledger access', summary: 'Finance opens the ledger.',
  relations: states.length > 0 ? [{ says: 'state', one: true, answers: states }] : [], openQuestions: [], hasReading: false,
}) as unknown as OverviewDocument;
const press = (document: OverviewDocument) => {
  render(
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <ToastProvider>
        <OrganizationDetail
          document={document} documents={new Map([[document.slug, document]])} marks={{ relation: null, questions: false }} differing={new Set()}
          rootPath="/work/customer" certainty={certaintyIndex(null)} rulingBlockedReason={null} onRule={vi.fn()} onPutBack={vi.fn()} onRecordOutcome={vi.fn()} onShowDocument={vi.fn()}
        />
      </ToastProvider>
    </IntlProvider>,
  );
  return screen.queryByTestId('organization-record-outcome');
};

it.each([
  ['a promise nobody gave a state', documentOf('commitment', []), true],
  ['a promise still promised', documentOf('commitment', [answered('promised')]), true],
  ['a promise whose older word was done', documentOf('commitment', [answered('promised'), answered('done', false)]), true],
  ['a promise done', documentOf('commitment', [answered('done')]), false],
  ['a promise dropped by one account of two', documentOf('commitment', [answered('promised'), answered('dropped')]), false],
  ['a document that is no promise', documentOf('decision', [answered('promised')]), false],
])('%s', (_, document, isOffered) => {
  expect(press(document) !== null).toBe(isOffered);
});
