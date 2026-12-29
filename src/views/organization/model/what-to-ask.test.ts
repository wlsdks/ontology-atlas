import { describe, expect, it } from 'vitest';

import { missingLine, whatToAsk } from './what-to-ask';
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
      nobodySaid: (says: string) => `Nobody has said ${says}`,
      nobodyNamed: 'Nobody named',
      holderUnread: 'File not read',
      ruledOut: (date) => `Ruled out ${date}`,
      namesGone: String,
      saidDifferently: 'Said differently',
      answerLabel: (_, answer) => answer,
    })).toBe('## Claims lead\n\n- [ ] Refunds: Who signs above 900?\n\n## Nobody named\n\n- [ ] Ledger: Nobody has said owned_by');
    // The owner's own file could not be read: nobody having said is not what the folder shows.
    const unread = { ...folder, problems: [{ where: 'organization/roles/lead', code: 'unreadable', detail: '' }, { where: 'organization/systems/ledger claim 1', code: 'target-missing', detail: 'organization/roles/lead' }] };
    expect(whatToAsk(unread, { titleOf: String, relationLabel: String, nobodySaid: (says: string) => `Nobody has said ${says}`, nobodyNamed: 'Nobody named', holderUnread: 'File not read', ruledOut: String, namesGone: String, saidDifferently: '', answerLabel: String })).toContain('organization/systems/ledger: owned_by: File not read');
  });

  it('leads with what people said differently, each standing answer on its line', () => {
    const answer = (text: string, standing = true) => ({ answer: text, to: null, standing, retired: null, claims: [], claimIds: [] });
    const folder = overview({
      documents: [document('organization/decisions/refunds', 'decision', { title: 'Refund limit', relations: [{ says: 'takes', one: true, answers: [answer('500'), answer('700'), answer('300', false)] }] })],
      accountsDiffer: [{ slug: 'organization/decisions/refunds', says: 'takes', between: ['said-said'] }],
    });
    expect(whatToAsk(folder, { titleOf: () => 'Refund limit', relationLabel: () => 'Amount', nobodySaid: String, nobodyNamed: '', holderUnread: '', ruledOut: String, namesGone: String, saidDifferently: 'They said different things', answerLabel: (_, text) => text }))
      .toBe('## They said different things\n\n- [ ] Refund limit: Amount: 500 / 700');
  });

  it('says when the last answer was ruled out, never that nobody has said', () => {
    const words = { relationLabel: (says: string) => (says === 'owned_by' ? 'Who owns it' : says), nobodySaid: (says: string) => `Nobody has said ${says}`, holderUnread: 'File not read', ruledOut: (date: string) => `Ruled out ${date}`, namesGone: (_: string, values: readonly string[]) => `Gone: ${values.join()}` };
    const claim = (ruledOut: string | null) => ({ basis: 'said' as const, by: null, when: '2026-11-01', since: null, until: null, ruledOut, source: 's', quote: 'q', quoteChecked: true });
    const answer = (to: string, ruledOut: string | null) => ({ answer: to, to, standing: ruledOut === null, retired: ruledOut ? 'ruledOut' as const : null, claims: [claim(ruledOut)], claimIds: [] });
    const ledger = (answers: ReturnType<typeof answer>[]) => document('organization/systems/ledger', 'system', { relations: [{ says: 'owned_by', one: true, answers }] });
    expect(missingLine(ledger([answer('a', '2026-11-20'), answer('b', '2026-11-25')]), { says: 'owned_by', lastAnswerEnded: [] }, false, words)).toBe('Who owns it: Ruled out 2026-11-25');
    expect(missingLine(ledger([]), { says: 'owned_by', lastAnswerEnded: [] }, false, words)).toBe('Nobody has said owned_by');
    expect(missingLine(undefined, { says: 'owned_by', lastAnswerEnded: [] }, true, words)).toBe('Who owns it: File not read');
    expect(missingLine(ledger([]), { says: 'owned_by', lastAnswerEnded: ['Operations office'] }, false, words), 'the paper named somebody, so nobody having said is not what the folder shows').toBe('Gone: Operations office');
  });
});
