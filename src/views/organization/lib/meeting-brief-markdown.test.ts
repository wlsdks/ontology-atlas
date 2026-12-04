import { describe, expect, it } from 'vitest';

import type { MeetingBrief } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { claim } from '../model/organization-overview.fixture';
import { meetingBriefMarkdown, type MeetingBriefWords } from './meeting-brief-markdown';

const LEAD = { slug: 'organization/roles/lead', title: 'Claims lead' };
const FINANCE = { slug: 'organization/roles/finance', title: 'Finance lead' };
const TITLES = new Map([[LEAD.slug, LEAD.title], [FINANCE.slug, FINANCE.title]]);

const WORDS: MeetingBriefWords = {
  heading: 'Before a meeting',
  titleOf: (slug) => TITLES.get(slug) ?? slug,
  relationLabel: (says) => ({ decided_by: 'Who decides', takes: 'How long it takes', held_by: 'Held by' })[says] ?? says,
  answerLabel: (says, answer) => (says === 'state' && answer === 'promised' ? 'Promised' : answer),
  due: (date) => `Due ${date}`,
  pastDue: 'Past due',
  why: (why) => ({ said: 'said one side', named: 'is one of the answers', decides: 'decides this' })[why],
  throughUnit: (unit) => `through ${unit}`,
  stance: (says, subject, speakers) => `${says === 'opposed_by' ? 'Opposed by' : 'Wanted by'} ${subject} · said by ${speakers}`,
  more: (count) => `${count} more`,
  alsoBacks: (count) => `and ${count} more from the same words`,
  nothing: 'Nothing is on file for this seat yet.',
  sections: { betweenThem: 'They said different things', ask: 'Ask', couldSettle: 'Could settle', promised: 'Promised', owed: 'Owed to them', saidAbout: 'Said about them', lastWord: 'Last said' },
};

const said = (by: string, quote: string, source: string, when = '2026-11-12') => claim({ basis: 'said', by, quote, source, when });

const BRIEF: MeetingBrief = {
  seats: [],
  room: [LEAD.slug, FINANCE.slug],
  betweenThem: [{
    slug: 'organization/decisions/threshold', title: 'Refund threshold', says: 'decided_by',
    sides: [
      { answer: 'Claims lead', to: LEAD.slug, saidBy: [LEAD], claims: [said(LEAD.slug, 'I sign up to 700.', 'sources/shadowing.md', '2026-11-20')] },
      { answer: 'Finance lead', to: FINANCE.slug, saidBy: [FINANCE], claims: [said(FINANCE.slug, 'Above 500 comes to me.', 'sources/finance.md')] },
    ],
  }],
  people: [
    {
      seat: LEAD,
      ask: [{ slug: 'organization/systems/ledger', title: 'Ledger', text: ' Who owns the ledger? ' }],
      couldSettle: [{
        slug: 'organization/work/refunds', title: 'Refund approval', says: 'takes', why: 'decides', throughUnit: { slug: 'organization/units/claims', title: 'Claims team' },
        sides: [{ answer: '2 days', to: null, saidBy: [], claims: [claim({ quote: 'Two days.', source: 'sources/manual.md' })] }],
      }],
      promised: [],
      owed: [{ slug: 'organization/commitments/sample', title: 'Sample analysis', due: '2026-11-20', state: 'promised', pastDue: true, throughUnit: null }],
      saidAbout: [{ slug: 'organization/goals/faster', title: 'Faster refunds', says: 'opposed_by', saidBy: [FINANCE], throughUnit: null }],
      lastWord: [
        { slug: 'organization/roles/lead', title: 'Claims lead', says: 'held_by', answer: 'Rui', to: null, claim: said(LEAD.slug, 'I have led claims since spring.', 'sources/lead.md'), alsoBacks: 0 },
        { slug: 'organization/decisions/threshold', title: 'Refund threshold', says: 'decided_by', answer: 'Finance lead', to: FINANCE.slug, claim: said(LEAD.slug, 'Above 500 we get finance to sign.', 'sources/finance.md'), alsoBacks: 3 },
      ],
      lastWordMore: 2,
    },
    { seat: FINANCE, ask: [], couldSettle: [], promised: [], owed: [], saidAbout: [], lastWord: [], lastWordMore: 0 },
  ],
};

describe('meetingBriefMarkdown', () => {
  it('writes the date, the seats, and every line as a checkbox with its file, its quotes, who said them and what else rests on the same words', () => {
    expect(meetingBriefMarkdown(BRIEF, '2026-12-04', WORDS)).toBe([
      '# Before a meeting · 2026-12-04',
      '',
      'Claims lead · Finance lead',
      '',
      '## They said different things',
      '',
      '- [ ] Refund threshold · Who decides (organization/decisions/threshold.md)',
      '  - Claims lead: “I sign up to 700.” (Claims lead, 2026-11-20, sources/shadowing.md)',
      '  - Finance lead: “Above 500 comes to me.” (Finance lead, 2026-11-12, sources/finance.md)',
      '',
      '## Claims lead',
      '',
      '### Ask',
      '',
      '- [ ] Ledger: Who owns the ledger? (organization/systems/ledger.md)',
      '',
      '### Could settle',
      '',
      '- [ ] Refund approval · How long it takes · decides this · through Claims team (organization/work/refunds.md)',
      '  - 2 days: “Two days.” (2026-11-01, sources/manual.md)',
      '',
      '### Owed to them',
      '',
      '- [ ] Sample analysis · Due 2026-11-20 · Promised · Past due (organization/commitments/sample.md)',
      '',
      '### Said about them',
      '',
      '- [ ] Faster refunds · Opposed by Claims lead · said by Finance lead (organization/goals/faster.md)',
      '',
      '### Last said',
      '',
      '- [ ] Claims lead · Held by · Rui: “I have led claims since spring.” (Claims lead, 2026-11-12, sources/lead.md)',
      '- [ ] Refund threshold · Who decides · Finance lead: “Above 500 we get finance to sign.” (Claims lead, 2026-11-12, sources/finance.md) · and 3 more from the same words',
      '- 2 more',
      '',
      '## Finance lead',
      '',
      'Nothing is on file for this seat yet.',
      '',
    ].join('\n'));
  });
});
