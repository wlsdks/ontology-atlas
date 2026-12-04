import { fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { MeetingBrief } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import enMessages from '../../../../messages/en.json';
import golden from '../../../../src-tauri/crates/organization-documents/tests/fixtures/meeting-brief-claims-lead-and-finance-lead.json';
import { renderInAppRouter } from '../../../../tests/helpers/app-router';
import { meetingBriefMarkdown } from '../lib/meeting-brief-markdown';
import { relationLabel } from '../model/relation-label';
import { MeetingBriefSections, type BriefLineTarget } from './MeetingBriefSections';

/** The crate's own answer for a room of the claims team lead and the finance lead. */
const BRIEF = golden as MeetingBrief;
const TITLES = new Map(BRIEF.seats.map((seat) => [seat.slug, seat.title]));
const RELATIONS = enMessages.organization.relations as Record<string, string>;
const labelOf = (says: string) => relationLabel(says, { has: (key) => key.slice('relations.'.length) in RELATIONS, word: (key) => RELATIONS[key.slice('relations.'.length)]! });

async function renderBrief(onOpenLine: (target: BriefLineTarget) => void) {
  return renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages}>
      <MeetingBriefSections
        brief={BRIEF}
        seats={BRIEF.seats}
        documents={new Map()}
        titleOf={(slug) => TITLES.get(slug) ?? slug}
        relationLabel={labelOf}
        answerLabel={(_says, answer) => answer}
        onOpenLine={onOpenLine}
      />
    </IntlProvider>,
    { address: '/en/organization/' },
  );
}

const personOf = (title: string) => screen.getByRole('heading', { level: 3, name: new RegExp(title) }).closest('section')!;

describe('the brief drawn from the crate\'s answer', () => {
  it('names both seats and reads one line of every section the answer holds', async () => {
    await renderBrief(() => undefined);
    // Two seats that never said different standing answers to each other: no such section.
    expect(screen.queryByText('They said different things')).toBeNull();

    const lead = within(personOf('Claims team lead'));
    expect(lead.getByRole('button', { name: /Refund approval.*How long it takes.*decides this/ })).toBeTruthy();
    expect(lead.getByRole('button', { name: /Refund threshold.*Applies when.*700.*“Claims lead: the threshold is 700 since the new policy\.”/ })).toBeTruthy();
    expect(lead.getByText('4 more')).toBeTruthy();

    const finance = within(personOf('Finance lead'));
    expect(finance.getByRole('button', { name: /Who owns the ledger\?.*Ledger/ })).toBeTruthy();
    expect(finance.getByRole('button', { name: /Refund threshold.*Who decides.*is one of the answers/ })).toBeTruthy();
    expect(finance.getByRole('button', { name: /Ledger access.*Due 2026-11-18.*Past due/ })).toBeTruthy();
    expect(finance.getByRole('button', { name: /Faster refunds.*Opposed by Finance · said by Claims team lead.*through Finance/ })).toBeTruthy();

    // One sentence backs five relations of Ledger access: one row, the other four counted.
    const financeLastWord = within(finance.getByTestId('organization-brief-last-word'));
    expect(financeLastWord.getByTestId('organization-brief-section-count').textContent).toBe('4');
    expect(financeLastWord.getAllByTestId('organization-brief-line')).toHaveLength(4);
    expect(financeLastWord.getAllByRole('button', { name: /I will send ledger access/ })).toHaveLength(1);
    expect(financeLastWord.getByRole('button', { name: /Ledger access.*and 4 more from the same words/ })).toBeTruthy();
    expect(lead.queryByTestId('organization-brief-also-backs')).toBeNull();
  });

  it('names a fact by its name, never by fact:, on the page and in the copied Markdown', async () => {
    await renderBrief(() => undefined);
    const lead = within(personOf('Claims team lead'));
    expect(lead.getByRole('button', { name: /Refund approval.*refunds a month.*said one side/ })).toBeTruthy();
    const financeLastWord = within(within(personOf('Finance lead')).getByTestId('organization-brief-last-word'));
    expect(financeLastWord.getByRole('button', { name: /Finance.*books closed.*the 5th of each month/ })).toBeTruthy();
    expect(document.body.textContent).not.toContain('fact:');
    const markdown = meetingBriefMarkdown(BRIEF, '2026-11-25', {
      heading: 'Before a meeting',
      titleOf: (slug) => TITLES.get(slug) ?? slug,
      relationLabel: labelOf,
      answerLabel: (_says, answer) => answer,
      due: (date) => `Due ${date}`,
      pastDue: 'Past due',
      why: (why) => why,
      throughUnit: (unit) => `through ${unit}`,
      stance: (says, subject, speakers) => `${says} ${subject} ${speakers}`,
      more: (count) => `${count} more`,
      alsoBacks: (count) => `and ${count} more`,
      nothing: 'Nothing',
      sections: { betweenThem: 'Between', ask: 'Ask', couldSettle: 'Could settle', promised: 'Promised', owed: 'Owed', saidAbout: 'Said about', lastWord: 'Last said' },
    });
    expect(markdown).toContain('refunds a month');
    expect(markdown).toContain('books closed');
    expect(markdown).not.toContain('fact:');
  });

  it('asks for the line\'s own document slug, and its relation, when a line is pressed', async () => {
    const onOpenLine = vi.fn();
    await renderBrief(onOpenLine);
    fireEvent.click(within(personOf('Finance lead')).getByRole('button', { name: /Who owns the ledger\?/ }));
    fireEvent.click(within(personOf('Finance lead')).getByRole('button', { name: /Ledger access.*Past due/ }));
    expect(onOpenLine.mock.calls).toEqual([
      [{ slug: 'organization/systems/ledger', relation: null, questions: true }],
      [{ slug: 'organization/commitments/ledger-access', relation: 'promised_by', questions: false }],
    ]);
  });
});
