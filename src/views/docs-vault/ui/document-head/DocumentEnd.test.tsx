import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { VaultDoc } from '@/entities/docs-vault';
import type { DocumentProblems } from '@/shared/lib/open-vault/validation-protocol';

const standing = vi.hoisted(() => ({ now: 'not-confirmed' }));
vi.mock('@/features/vault-ontology', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/vault-ontology')>()),
  useReviewStanding: () => standing.now,
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const { DocumentEnd } = await import('./DocumentEnd');

const note = (slug: string, frontmatter: VaultDoc['frontmatter'] = { kind: 'capability' }): VaultDoc => ({
  slug, path: `${slug}.md`, title: slug, tags: [], linksOut: [], updatedAt: '2026-06-05T12:00:00.000Z', frontmatter,
});
const acts = { onMoveToKindFolder: vi.fn(), onGiveUid: vi.fn(), onStillRight: vi.fn() };
const lacking: DocumentProblems = { issues: [{ code: 'boundary-missing', severity: 'warning' }], dangling: ['capabilities/gone'], misfiled: [], unreadLine: null };

function end(props: Partial<Parameters<typeof DocumentEnd>[0]> = {}) {
  return render(
    <IntlProvider locale="en" messages={en}>
      <DocumentEnd doc={note('capabilities/a')} problems={null} offMap={null} takesKind linkedFrom={[]} onNavigate={vi.fn()} acts={acts} onSaveFirst={null} busy={false} bandAsks={false} {...props} />
    </IntlProvider>,
  );
}

beforeEach(() => {
  standing.now = 'not-confirmed';
  vi.clearAllMocks();
});

it('says what the text lacks and what to fix, and neither while the head cannot be read', () => {
  const { unmount } = end({ problems: lacking });
  expect(screen.getByTestId('doc-missing-parts')).toHaveTextContent('Still missingWhat it covers and leaves out');
  expect(screen.getByTestId('doc-frontmatter-issue')).toHaveTextContent('capabilities/gone');
  unmount();
  end({ problems: { ...lacking, unreadLine: { line: 4, fault: 'bracketNeverCloses' } } });
  expect(screen.queryByTestId('docs-end')).not.toBeInTheDocument();
});

it('offers three of the documents that name this one, and the rest on asking', () => {
  const onNavigate = vi.fn();
  end({ linkedFrom: ['a', 'b', 'c', 'd', 'e'].map((slug) => note(slug)), onNavigate });
  expect(screen.queryByRole('button', { name: 'd' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '2 more' }));
  fireEvent.click(screen.getByRole('button', { name: 'd' }));
  expect(onNavigate).toHaveBeenCalledWith('d');
});

it('takes a reader\'s mark once, and never beside a band that asks', () => {
  const { unmount } = end();
  fireEvent.click(screen.getByRole('button', { name: 'Still right' }));
  expect(acts.onStillRight).toHaveBeenCalledOnce();
  unmount();
  const asking = end({ bandAsks: true });
  expect(screen.queryByRole('button', { name: 'Still right' })).not.toBeInTheDocument();
  asking.unmount();
  standing.now = 'current';
  end({ doc: note('capabilities/a', { kind: 'capability', reviewed_at: '2026-11-02' }) });
  expect(screen.getByTestId('doc-meaning-time')).toHaveTextContent('Marked as still right on Nov 2, 2026');
  expect(screen.queryByRole('button', { name: 'Still right' })).not.toBeInTheDocument();
});

it('takes no mark while the page draws words the file does not hold', () => {
  const onSaveFirst = vi.fn();
  end({ onSaveFirst });
  expect(screen.queryByRole('button', { name: 'Still right' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Open your edit' }));
  expect(onSaveFirst).toHaveBeenCalledOnce();
});

it('says why a document is not on the map, and points to the choice only where one can be made', () => {
  const { unmount } = end({ offMap: 'noKind' });
  expect(screen.getByTestId('doc-off-map')).toHaveTextContent('Choose one above to add it.');
  unmount();
  end({ offMap: 'noKind', takesKind: false });
  expect(screen.getByTestId('doc-off-map')).toHaveTextContent(/so it is not on the map\.$/);
});
