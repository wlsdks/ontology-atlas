import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import type { DocumentProblems } from '@/shared/lib/open-vault/validation-protocol';
import { UnreadFrontmatterNotice } from './UnreadFrontmatterNotice';

let problems: DocumentProblems | null = null;
vi.mock('@/features/vault-ontology', () => ({ useDocumentProblems: () => problems }));

const notice = () => <IntlProvider locale="en" messages={enMessages}><UnreadFrontmatterNotice slug="capabilities/pay" /></IntlProvider>;

it('says where a file was saved that its kind cannot be read, and nothing of advice that waits for the preview', () => {
  const { rerender } = render(notice());
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  problems = {
    issues: [
      { severity: 'warning', code: 'unknown-kind' },
      { severity: 'warning', code: 'boundary-missing' },
    ],
    dangling: [],
    misfiled: [],
  } as DocumentProblems;
  rerender(notice());
  expect(screen.getByRole('status')).toHaveTextContent("This kind isn't one of the recognized values");
  expect(screen.getAllByTestId('doc-frontmatter-issue')).toHaveLength(1);
});
