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

  const nothing = { writableCount: 0, refusedCount: 0, proposal: null, rows: [] };
  it.each(['no-tool-call', 'round-cap', 'output-limit', null] as const)('says why no page came of a turn that ended by %s', (endedBy) => {
    show({ status: 'waiting', allow: vi.fn(), dismiss: vi.fn(), endedBy, card: nothing });
    const words = koMessages.library.localCompile;
    expect(screen.getByTestId('library-local-compile-nothing')).toHaveTextContent(endedBy ? words.nothingBy[endedBy] : words.nothing);
    expect(screen.getByRole('heading')).toHaveTextContent(words.nothingTitle);
    expect(screen.getByTestId('library-local-compile-deny')).toHaveTextContent(words.close);
  });
});

describe.each([['en', messages], ['ko', koMessages]] as const)('local Compile that stopped (%s)', (locale, words) => {
  function Card({ session }: { session: LocalCompileSession }) {
    return <LocalCompileCard session={session} model="local" t={useTranslations('library')} />;
  }
  const stop = (session: object) => {
    render(<IntlProvider locale={locale} messages={words}><Card session={{ status: 'failed', writtenPaths: [], refreshFailure: null, ...session } as unknown as LocalCompileSession} /></IntlProvider>);
    return screen.getByTestId('library-local-compile-failed');
  };
  const openDetails = () => fireEvent.click(screen.getByRole('button', { name: words.agentTalk.trouble.details }));
  const compile = words.library.localCompile;

  it("folds the model runner's own words, whole, under Details", () => {
    const said = '500 Internal Server Error: llama runner process has terminated';
    const card = stop({ failure: { kind: 'turn', code: 'provider-error', detail: said } });
    expect(card).toHaveTextContent(compile.failure['provider-error']);
    expect(card).not.toHaveTextContent('llama runner');
    openDetails();
    expect(card).toHaveTextContent(compile.runnerSaid.replace('{detail}', said));
  });

  it('says that a model check whose end was not recorded may have been sent, and blames no runner', () => {
    const card = stop({ failure: { kind: 'turn', code: 'failed', detail: 'audit-end-failed: audit-log-busy' } });
    expect(card).toHaveTextContent(words.failures['audit-end-failed']);
    expect(card).not.toHaveTextContent(compile.failure.failed);
    openDetails();
    expect(card).toHaveTextContent('audit-end-failed: audit-log-busy');
    expect(card).not.toHaveTextContent(compile.runnerSaid.split('{detail}')[0]!.trim());
  });

  it("leaves a failure's own words that only look like an OS error to the card", () => {
    const card = stop({ failure: { kind: 'turn', code: 'failed', detail: 'open /models/x.gguf: no such file or directory' } });
    expect(card).toHaveTextContent(compile.failure.failed);
  });

  it('keeps the saved files on screen and folds both errors when the reload failed too', () => {
    const card = stop({
      failure: { kind: 'thrown', during: 'write', error: 'Permission denied (os error 13)' },
      refreshFailure: { thrown: new Error('walk stopped at wiki/') },
      writtenPaths: ['wiki/records.md'],
    });
    expect(card).toHaveTextContent('wiki/records.md');
    expect(card).toHaveTextContent(compile.refreshFailed);
    expect(card).not.toHaveTextContent('os error');
    expect(card).not.toHaveTextContent('walk stopped');
    openDetails();
    expect(card).toHaveTextContent('Permission denied (os error 13)');
    expect(card).toHaveTextContent('walk stopped at wiki/');
  });

  it('offers no Details when nothing was said', () => {
    stop({ failure: { kind: 'turn', code: 'network-failed', detail: null } });
    expect(screen.queryByTestId('failure-details')).toBeNull();
  });
});
