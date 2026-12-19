import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { IntlProvider, useTranslations } from 'use-intl';

import messages from '../../../../../messages/en.json';
import koMessages from '../../../../../messages/ko.json';
import type { LocalCompileSession } from '@/features/vault-agent';
import { LocalCompileCard } from './LocalCompileCard';

const BEFORE = '---\ntitle: Prior page\n---\n\nPersonal note: wait for Morgan.\n';
const AFTER = '---\ntitle: Revised page\n---\n\nPersonal note: wait for Morgan.\nMigration is unconfirmed.\n';

function Harness({ existing = true }: { existing?: boolean }) {
  const t = useTranslations('library');
  const session = {
    status: 'waiting',
    allow: vi.fn(), dismiss: vi.fn(),
    card: {
      writableCount: 1, refusedCount: 0,
      rows: [{ path: 'wiki/records.md', title: 'Records', ok: true, replaces: existing,
        sections: [], citationCount: 1, sourcesRead: ['sources/records.md'],
        sourcesTruncated: [], sourcesUnreadable: [], problems: [], page: AFTER }],
      proposal: { changes: [{ files: [{ path: 'wiki/records.md', before: existing ? BEFORE : null, after: AFTER }] }] },
    },
  } as unknown as LocalCompileSession;
  return <LocalCompileCard session={session} model="local" t={t} />;
}

describe('local Compile review text', () => {
  it('lets the person inspect the exact replacement and the complete prior page before Allow', () => {
    render(<IntlProvider locale="en" messages={messages}><Harness /></IntlProvider>);
    expect(screen.getByTestId('library-local-compile-preview').textContent).toBe(AFTER);
    fireEvent.click(screen.getByRole('radio', { name: 'Previous page' }));
    expect(screen.getByTestId('library-local-compile-preview').textContent).toBe(BEFORE);
    fireEvent.click(screen.getByRole('radio', { name: 'Proposed page' }));
    expect(screen.getByTestId('library-local-compile-preview').textContent).toBe(AFTER);
    expect(screen.getByTestId('library-local-compile-allow')).toBeEnabled();
  });

  it('offers a new page preview without inventing a previous version', () => {
    render(<IntlProvider locale="en" messages={messages}><Harness existing={false} /></IntlProvider>);
    fireEvent.click(screen.getByTestId('library-local-compile-review-toggle'));
    expect(screen.getByTestId('library-local-compile-preview').textContent).toBe(AFTER);
    expect(screen.queryByRole('radio', { name: 'Previous page' })).not.toBeInTheDocument();
  });
});

describe('local Compile that wrote nothing, on a Korean screen', () => {
  function KoreanCard({ session }: { session: LocalCompileSession }) {
    return <LocalCompileCard session={session} model="local" t={useTranslations('library')} />;
  }
  const show = (session: object) =>
    render(<IntlProvider locale="ko" messages={koMessages}><KoreanCard session={session as LocalCompileSession} /></IntlProvider>);

  it('tells each fault of a refused page in words, without its code or the instruction meant for the model', () => {
    show({
      status: 'waiting', allow: vi.fn(), dismiss: vi.fn(),
      card: {
        writableCount: 0, refusedCount: 1, proposal: null,
        rows: [{ path: 'wiki/records.md', title: 'Records', ok: false, replaces: false, sections: [], citationCount: 0, sourcesRead: [], sourcesTruncated: [], sourcesUnreadable: [], page: null,
          problems: [{ code: 'uncited-fact', message: 'Every bullet under `## Facts` ends in at least one citation (`[[src:sources/<file>#p3]]`). This one does not: "Capacity is 18".',
            detail: { key: 'uncited-line', values: { text: 'Capacity is 18' } } }] }],
      },
    });
    const row = screen.getByTestId('library-local-compile-row');
    expect(row).toHaveTextContent('근거 없이 쓴 문장이 있어요: 「Capacity is 18」');
    expect(row).not.toHaveTextContent('uncited-fact');
    expect(row).not.toHaveTextContent('Every bullet');
  });
});
