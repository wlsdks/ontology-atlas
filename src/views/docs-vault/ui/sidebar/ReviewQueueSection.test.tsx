import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/ui/routing/link', () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => <a href={to} {...rest}>{children}</a>,
}));
import { ReviewQueueSection } from './ReviewQueueSection';

type T = Parameters<typeof ReviewQueueSection>[0]['t'];

/** The i18n contract covers the real catalogue; only the shape matters here. */
const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${Object.values(values).join(',')}` : key) as unknown as T;

describe('ReviewQueueSection', () => {
  it('draws nothing at all when nothing is waiting', () => {
    // No "0 waiting" row at the top of the list.
    const { container } = render(<ReviewQueueSection rows={[]} t={t} />);
    expect(container.firstChild).toBeNull();
  });

  it('is one row that counts every waiting document and opens Changes, where they are listed', () => {
    render(
      <ReviewQueueSection
        rows={[
          { slug: 'capabilities/a', title: 'A', reason: 'raised', note: 'Who owns this boundary?' },
          { slug: 'capabilities/b', title: 'B', reason: 'changed-since-review', reviewedBy: 'dana' },
          { slug: 'capabilities/c', title: 'C', reason: 'unverifiable' },
        ]}
        selectedSlug={null}
        onSelect={vi.fn()}
        t={t}
      />,
    );
    const link = screen.getByTestId('docs-review-queue-hub-link');
    expect(link).toHaveAttribute('href', '/$locale/changes/');
    expect(link).toHaveTextContent('review.hubLink:3');
    expect(screen.queryByText('A')).toBeNull();
  });
});
