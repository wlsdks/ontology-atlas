import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { VaultDoc } from '@/entities/docs-vault';
import type { DocumentProblems, HeadFault, ReviewQueueRow } from '@/shared/lib/open-vault/validation-protocol';

const asked = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns', () => ({ recordedUnknownsInTexts: asked }));

const { PageBand } = await import('./PageBand');
const { useDocumentBand } = await import('../../model/use-document-band');

const doc: VaultDoc = {
  slug: 'capabilities/a', path: 'capabilities/a.md', title: 'A', tags: [], linksOut: [],
  updatedAt: '2026-12-22T12:00:00.000Z', frontmatter: { kind: 'capability', reviewed_at: '2026-11-02' },
};
const acts = { onFixLine: vi.fn(), onDecided: vi.fn(), onStillRight: vi.fn() };
const row = (reason: ReviewQueueRow['reason'], more: Partial<ReviewQueueRow> = {}) => ({ slug: doc.slug, title: 'A', reason, note: null, reviewedBy: null, ...more }) as ReviewQueueRow;
const unread = (fault: HeadFault): DocumentProblems => ({ issues: [], dangling: [], misfiled: [], unreadLine: { line: 4, fault } });
const FILE = '---\nkind: capability\ntitle: A\ncapabilities: [a, b\n---\n';
const readFile = async () => FILE;

function Band({ problems = null, reviewRow, canWrite = true, onSaveFirst = null }: { problems?: DocumentProblems | null; reviewRow?: ReviewQueueRow; canWrite?: boolean; onSaveFirst?: (() => void) | null }) {
  return <PageBand band={useDocumentBand({ doc, problems, reviewRow, getDocContent: readFile })} busy={false} acts={canWrite ? acts : null} onSaveFirst={onSaveFirst} />;
}
const draw = (props: Parameters<typeof Band>[0]) => render(<IntlProvider locale="en" messages={en}><Band {...props} /></IntlProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  asked.mockResolvedValue({ rows: [] });
});

it('leads with the line that cannot be read, shows it, and opens the editor there', async () => {
  draw({ problems: unread('bracketNeverCloses'), reviewRow: row('raised', { note: 'One or two?' }) });
  expect(screen.getByTestId('docs-band')).toHaveTextContent('Line 4 opens [ and never closes it, so the document’s head cannot be read');
  expect(screen.queryByText('One or two?')).not.toBeInTheDocument();
  expect(await screen.findByText('capabilities: [a, b')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Fix line 4' }));
  expect(acts.onFixLine).toHaveBeenCalledWith(4);
});

it('says that a file is no text before anything else, and offers nothing that would write to it', () => {
  const problems: DocumentProblems = { ...unread('bracketNeverCloses'), issues: [{ code: 'not-utf8', severity: 'error', message: '' }] };
  draw({ problems, reviewRow: row('raised', { note: 'One or two?' }) });
  expect(screen.getByTestId('docs-band')).toHaveTextContent(en.docsVault.frontmatterBlock.validatorIssues.notUtf8);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('leads to the unsaved words instead of marking the file they are not in', () => {
  const onSaveFirst = vi.fn();
  draw({ reviewRow: row('raised', { note: 'One or two?' }), onSaveFirst });
  expect(screen.queryByTestId('doc-review-release')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Open your edit' }));
  expect(onSaveFirst).toHaveBeenCalledOnce();
  expect(acts.onDecided).not.toHaveBeenCalled();
});

it('puts the question above the button, which says that it removes it', () => {
  draw({ reviewRow: row('raised', { note: 'One capability or two?' }) });
  const question = screen.getByText('One capability or two?');
  const button = screen.getByRole('button', { name: 'Mark as decided' });
  expect(question.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('This removes the question. Write what you decided in the text first.')).toBeInTheDocument();
  fireEvent.click(button);
  expect(acts.onDecided).toHaveBeenCalledOnce();
  expect(acts.onStillRight).not.toHaveBeenCalled();
});

it('takes the question from the text when the head states none, and says so when there is none', async () => {
  asked.mockResolvedValue({ rows: [{ state: 'answered', statement: 'Old' }, { state: 'question', statement: 'Who signs it?' }] });
  const { unmount } = draw({ reviewRow: row('raised') });
  expect(await screen.findByText('Who signs it?')).toBeInTheDocument();
  unmount();
  asked.mockResolvedValue({ rows: [] });
  draw({ reviewRow: row('raised') });
  expect(await screen.findByText('This document is marked as something to decide, with no question written')).toBeInTheDocument();
});

it('names who said it was right, and the written day, when the text changed since', () => {
  const { unmount } = draw({ reviewRow: row('changed-since-review') });
  expect(screen.getByText('This document changed after you said it was right on Nov 2, 2026')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Still right' }));
  expect(acts.onStillRight).toHaveBeenCalledOnce();
  unmount();
  draw({ reviewRow: row('changed-since-review', { reviewedBy: 'Mina' }) });
  expect(screen.getByText('This document changed after Mina said it was right on Nov 2, 2026')).toBeInTheDocument();
});

it('offers no act where the folder takes no write, and nothing at all when nothing waits', () => {
  const { unmount } = draw({ reviewRow: row('raised', { note: 'One or two?' }), canWrite: false });
  expect(screen.getByText('One or two?')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  unmount();
  draw({ reviewRow: row('unverifiable') });
  expect(screen.queryByTestId('docs-band')).not.toBeInTheDocument();
});
