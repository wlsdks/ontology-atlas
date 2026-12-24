import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { MeetingWord } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import enMessages from '../../../../messages/en.json';
import { MeetingBriefSections } from './MeetingBriefSections';

afterEach(cleanup);

const LEAD = { slug: 'organization/roles/lead', title: 'Claims lead' };
const word = (index: number): MeetingWord => ({
  slug: `organization/goals/${index}`,
  title: `Goal ${index}`,
  says: 'wanted_by',
  answer: LEAD.title,
  to: LEAD.slug,
  claim: { basis: 'said', by: LEAD.slug, when: '2026-11-12', since: null, until: null, ruledOut: null, source: 'sources/lead.md', quote: `Word ${index}.`, quoteChecked: true },
  alsoBacks: 0,
});

it("opens the rest of a seat's last words", () => {
  const lastWord = Array.from({ length: 7 }, (_, index) => word(index + 1));
  render(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <MeetingBriefSections
        brief={{ seats: [], room: [LEAD.slug], betweenThem: [], people: [{ seat: LEAD, ask: [], couldSettle: [], promised: [], owed: [], saidAbout: [], lastWord }] }}
        seats={[]}
        documents={new Map()}
        titleOf={String}
        relationLabel={String}
        answerLabel={(_, answer) => answer}
        onOpenLine={vi.fn()}
      />
    </IntlProvider>,
  );
  expect(screen.getAllByTestId('organization-brief-line')).toHaveLength(5);
  const more = screen.getByTestId('organization-brief-more');
  expect(more).toHaveTextContent('2 more');
  fireEvent.click(more);
  expect(screen.getAllByTestId('organization-brief-line')).toHaveLength(7);
  expect(screen.queryByTestId('organization-brief-more')).toBeNull();
});
