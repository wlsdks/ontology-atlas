import { describe, expect, it } from 'vitest';

import { whatToAsk } from './what-to-ask';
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
    })).toBe('## Claims lead\n\n- [ ] Refunds: Who signs above 900?\n\n## Nobody named\n\n- [ ] Ledger: Who owns it: Nobody has said');
    // The owner's own file could not be read: nobody having said is not what the folder shows.
    const unread = { ...folder, problems: [{ where: 'organization/roles/lead', code: 'unreadable', detail: '' }, { where: 'organization/systems/ledger claim 1', code: 'target-missing', detail: 'organization/roles/lead' }] };
    expect(whatToAsk(unread, { titleOf: String, relationLabel: String, nobodySaid: 'Nobody has said', nobodyNamed: 'Nobody named', holderUnread: 'File not read' })).toContain('organization/systems/ledger: owned_by: File not read');
  });
});
