import type { OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { selectionGroups } from './organization-lists';

export interface WhatToAskWords {
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
  nobodySaid: string;
  nobodyNamed: string;
}

/** The Not known yet rows as a Markdown checklist, one heading per role to ask, nobody named last. */
export function whatToAsk(overview: OrganizationOverview, words: WhatToAskWords): string {
  return selectionGroups(overview, 'notKnown')
    .map((group) => {
      const heading = group.heading?.kind === 'ask' && group.heading.slug ? words.titleOf(group.heading.slug) : words.nobodyNamed;
      const items = group.rows.map((row) => {
        const where = words.titleOf(row.slug ?? '');
        if (row.kind === 'question') return `- [ ] ${where}: ${row.text.trim()}`;
        if (row.kind === 'missing') return `- [ ] ${where}: ${words.relationLabel(row.says)}: ${words.nobodySaid}`;
        return null;
      }).filter((item): item is string => item !== null);
      return [`## ${heading}`, '', ...items].join('\n');
    })
    .join('\n\n');
}
