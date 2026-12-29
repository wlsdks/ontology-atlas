import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { VaultDoc } from '@/entities/docs-vault';

const standing = vi.hoisted(() => ({ now: 'current' }));
vi.mock('@/features/vault-ontology', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/vault-ontology')>()),
  useReviewStanding: () => standing.now,
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const { DocumentEnd } = await import('./DocumentEnd');

/** Runs in a process of its own (`forkedDomFiles`), where a changed time zone reaches the dates. */
const before = process.env.TZ;
afterEach(() => {
  cleanup();
  process.env.TZ = before;
});

function saidOn(reviewed_at: string, zone: string) {
  process.env.TZ = zone;
  const doc: VaultDoc = {
    slug: 'capabilities/a', path: 'capabilities/a.md', title: 'A', tags: [], linksOut: [],
    updatedAt: '2026-06-05T12:00:00.000Z', frontmatter: { kind: 'capability', reviewed_at },
  };
  render(
    <IntlProvider locale="en" messages={en}>
      <DocumentEnd doc={doc} problems={null} offMap={null} takesKind={false} linkedFrom={[]} onNavigate={vi.fn()} acts={null} onSaveFirst={null} busy={false} bandAsks={false} />
    </IntlProvider>,
  );
  return screen.getByText(/^Marked as still right/).textContent;
}

it.each(['America/Los_Angeles', 'UTC', 'Asia/Seoul'])('says the written day a document was judged on in %s', (zone) => {
  expect(saidOn('2026-12-19', zone)).toBe('Marked as still right on Dec 19, 2026');
});

it("says the person's own day when a time was written", () => {
  expect(saidOn('2026-12-19T22:00:00Z', 'Asia/Seoul')).toBe('Marked as still right on Dec 20, 2026');
});
