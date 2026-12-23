import type { OrganizationOverview, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { leftRuledOut } from '@/shared/lib/organization/ruled-out';
import { HOLDER_RELATIONS, holderUnread } from '@/shared/lib/organization/unread-files';

import { selectionGroups } from './organization-lists';

export interface WhatToAskWords {
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
  nobodySaid: string;
  nobodyNamed: string;
  /** Said instead of `nobodySaid` for a holder whose own file could not be read. */
  holderUnread: string;
  /** Said instead of `nobodySaid` where the last answer was ruled out on `date`. */
  ruledOut: (date: string) => string;
}

/** What a relation with no answer says: its holder's file was not read, its answer was ruled out, or nobody has said. */
export function missingAnswer(document: OverviewDocument | undefined, says: string, unread: boolean, words: Pick<WhatToAskWords, 'nobodySaid' | 'holderUnread' | 'ruledOut'>): string {
  if (unread && HOLDER_RELATIONS.has(says)) return words.holderUnread;
  const ruledOut = leftRuledOut(document?.relations.find((relation) => relation.says === says));
  return ruledOut ? words.ruledOut(ruledOut) : words.nobodySaid;
}

/** The Not known yet rows as a Markdown checklist, one heading per role to ask, nobody named last. */
export function whatToAsk(overview: OrganizationOverview, words: WhatToAskWords): string {
  const unread = holderUnread(overview.problems);
  const documents = new Map(overview.documents.map((document) => [document.slug, document]));
  return selectionGroups(overview, 'notKnown')
    .map((group) => {
      const heading = group.heading?.kind === 'ask' && group.heading.slug ? words.titleOf(group.heading.slug) : words.nobodyNamed;
      const items = group.rows.map((row) => {
        const where = words.titleOf(row.slug ?? '');
        if (row.kind === 'question') return `- [ ] ${where}: ${row.text.trim()}`;
        if (row.kind === 'missing') return `- [ ] ${where}: ${words.relationLabel(row.says)}: ${missingAnswer(documents.get(row.slug), row.says, unread.has(row.slug), words)}`;
        return null;
      }).filter((item): item is string => item !== null);
      return [`## ${heading}`, '', ...items].join('\n');
    })
    .join('\n\n');
}
