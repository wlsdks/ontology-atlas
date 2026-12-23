import { describe, expect, it } from 'vitest';

import { missingAnswer, whatToAsk } from './what-to-ask';
import { document, overview } from './organization-overview.fixture';

describe('whatToAsk', () => {
  it('writes one checklist heading per role to ask, nobody named last', () => {
    const folder = overview({
      documents: [
        document('organization/decisions/refunds', 'decision', { title: 'Refunds', openQuestions: [{ text: ' Who signs above 900? ', ask: 'organization/roles/lead' }] }),
        document('organization/roles/lead', 'role', { title: 'Claims lead' }),
        document('organization/systems/ledger', 'system', { title: 'Ledger' }),
      ],
      notKnown: [{ slug: 'organization/systems/ledger', missing: 'owned_by', lastAnswerEnded: [] }],
    });
    const titles = new Map(folder.documents.map((doc) => [doc.slug, doc.title]));
    expect(whatToAsk(folder, {
      titleOf: (slug) => titles.get(slug) ?? slug,
      relationLabel: (says) => (says === 'owned_by' ? 'Who owns it' : says),
      nobodySaid: 'Nobody has said',
      nobodyNamed: 'Nobody named',
      holderUnread: 'File not read',
      ruledOut: (date) => `Ruled out ${date}`,
    })).toBe('## Claims lead\n\n- [ ] Refunds: Who signs above 900?\n\n## Nobody named\n\n- [ ] Ledger: Who owns it: Nobody has said');
    // The owner's own file could not be read: nobody having said is not what the folder shows.
    const unread = { ...folder, problems: [{ where: 'organization/roles/lead', code: 'unreadable', detail: '' }, { where: 'organization/systems/ledger claim 1', code: 'target-missing', detail: 'organization/roles/lead' }] };
    expect(whatToAsk(unread, { titleOf: String, relationLabel: String, nobodySaid: 'Nobody has said', nobodyNamed: 'Nobody named', holderUnread: 'File not read', ruledOut: String })).toContain('organization/systems/ledger: owned_by: File not read');
  });

  it('says when the last answer was ruled out, never that nobody has said', () => {
    const words = { nobodySaid: 'Nobody has said', holderUnread: 'File not read', ruledOut: (date: string) => `Ruled out ${date}` };
    const claim = (ruledOut: string | null) => ({ basis: 'said' as const, by: null, when: '2026-11-01', since: null, until: null, ruledOut, source: 's', quote: 'q', quoteChecked: true });
    const answer = (to: string, ruledOut: string | null) => ({ answer: to, to, standing: ruledOut === null, retired: ruledOut ? 'ruledOut' as const : null, claims: [claim(ruledOut)], claimIds: [] });
    const ledger = (answers: ReturnType<typeof answer>[]) => document('organization/systems/ledger', 'system', { relations: [{ says: 'owned_by', one: true, answers }] });
    expect(missingAnswer(ledger([answer('a', '2026-11-20'), answer('b', '2026-11-25')]), 'owned_by', false, words)).toBe('Ruled out 2026-11-25');
    expect(missingAnswer(ledger([]), 'owned_by', false, words)).toBe('Nobody has said');
    expect(missingAnswer(undefined, 'owned_by', true, words)).toBe('File not read');
  });
});
