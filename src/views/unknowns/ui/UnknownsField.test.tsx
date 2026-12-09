import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import unknowns from '../../../../messages/en/unknowns.json';
import { ROW_DOTS, unknownsField } from '../model/unknowns-field';
import type { FieldDots } from '../model/field-dots';
import { UnknownsField } from './UnknownsField';

const NO_DOMAINS = { order: [], domainOf: new Map() };
const DOTS: FieldDots = { batch: null, flying: new Set(), aside: new Set() };
const KEY_COUNTS = { batch: 0, flying: 0, aside: 0, waiting: 5000 };
const noop = () => undefined;
const noTitle = () => '';

function thousandsOfLines(): RecordedUnknown[] {
  const rows: RecordedUnknown[] = [];
  for (let concept = 0; concept < 100; concept += 1) {
    for (let line = 1; line <= 50; line += 1) {
      rows.push({ slug: `capabilities/c${concept}`, line, statement: `c${concept} line ${line}`, state: 'unread', paths: [] });
    }
  }
  return rows;
}

/** The page around the field: a draft typed elsewhere re-renders it with the field's props unchanged. */
function PageWithDraft({ conceptTitle }: { conceptTitle: (slug: string) => string }) {
  const [draft, setDraft] = useState('');
  const [field] = useState(() => unknownsField(thousandsOfLines(), NO_DOMAINS));
  return (
    <>
      <textarea aria-label="draft" value={draft} onChange={(event) => setDraft(event.target.value)} />
      <UnknownsField
        rows={field}
        count={5000}
        keyCounts={KEY_COUNTS}
        listed={false}
        onPickFigure={noop}
        selectedSlug={null}
        dots={DOTS}
        domainTitle={noTitle}
        conceptTitle={conceptTitle}
        onPickConcept={noop}
        domainsRef={null}
      />
    </>
  );
}

describe('UnknownsField at 5,000 lines', () => {
  it('draws a bounded number of dots and does not redraw while an answer is typed', () => {
    const conceptTitle = vi.fn((slug: string) => slug);
    const { container } = render(
      <IntlProvider locale="en" messages={{ unknowns }}>
        <PageWithDraft conceptTitle={conceptTitle} />
      </IntlProvider>,
    );
    expect(container.querySelectorAll('[data-dot]').length).toBe(ROW_DOTS);
    // The key counts every line, the ones past the drawing budget too.
    expect(screen.getByTestId('unknowns-dot-key')).toHaveTextContent('Waiting5000');
    expect(screen.getByTestId('unknowns-field-more').textContent).toMatch(/^\+\d+$/);
    const rendersBefore = conceptTitle.mock.calls.length;
    const draft = screen.getByLabelText('draft');
    for (const text of ['Y', 'Ye', 'Yes']) fireEvent.change(draft, { target: { value: text } });
    expect(conceptTitle.mock.calls.length).toBe(rendersBefore);
  });
});
