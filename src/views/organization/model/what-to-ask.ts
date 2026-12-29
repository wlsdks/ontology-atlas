import type { OrganizationOverview, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { leftRuledOut } from '@/shared/lib/organization/ruled-out';
import { HOLDER_RELATIONS, holderUnread } from '@/shared/lib/organization/unread-files';

import { selectionGroups } from './organization-lists';

export interface WhatToAskWords {
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
  /** A whole sentence: nobody has said what this relation asks. */
  nobodySaid: (says: string) => string;
  nobodyNamed: string;
  /** Said instead of `nobodySaid` for a holder whose own file could not be read. */
  holderUnread: string;
  /** Said instead of `nobodySaid` where the last answer was ruled out on `date`. */
  ruledOut: (date: string) => string;
  /** Said instead of `nobodySaid` where the last answer named documents that are gone. */
  namesGone: (says: string, values: readonly string[]) => string;
  /** The heading over what the folder's statements disagree on. */
  saidDifferently: string;
  answerLabel: (says: string, answer: string) => string;
}

/** The line of a relation with no answer: it names documents that are gone, its holder's file was not read, its answer was ruled out, or nobody has said. */
export function missingLine(document: OverviewDocument | undefined, { says, lastAnswerEnded }: { says: string; lastAnswerEnded: readonly string[] }, unread: boolean, words: Pick<WhatToAskWords, 'relationLabel' | 'nobodySaid' | 'holderUnread' | 'ruledOut' | 'namesGone'>): string {
  if (lastAnswerEnded.length > 0) return words.namesGone(says, lastAnswerEnded);
  const named = (what: string) => `${words.relationLabel(says)}: ${what}`;
  if (unread && HOLDER_RELATIONS.has(says)) return named(words.holderUnread);
  const ruledOut = leftRuledOut(document?.relations.find((relation) => relation.says === says));
  return ruledOut ? named(words.ruledOut(ruledOut)) : words.nobodySaid(says);
}

/** One line per relation whose standing answers disagree, with those answers. */
function disputedLines(overview: OrganizationOverview, documents: ReadonlyMap<string, OverviewDocument>, words: WhatToAskWords): string[] {
  return overview.accountsDiffer.map(({ slug, says }) => {
    const answers = documents.get(slug)?.relations.find((relation) => relation.says === says)?.answers.filter((answer) => answer.standing) ?? [];
    const said = answers.map((answer) => (answer.to ? words.titleOf(answer.to) : words.answerLabel(says, answer.answer)));
    return `- [ ] ${words.titleOf(slug)}: ${[words.relationLabel(says), said.join(' / ')].filter(Boolean).join(': ')}`;
  });
}

/** What people said differently, then the Not known yet rows, as a Markdown checklist: one heading per role to ask, nobody named last. */
export function whatToAsk(overview: OrganizationOverview, words: WhatToAskWords): string {
  const unread = holderUnread(overview.problems);
  const documents = new Map(overview.documents.map((document) => [document.slug, document]));
  const disputed = disputedLines(overview, documents, words);
  const notKnown = selectionGroups(overview, 'notKnown')
    .map((group) => {
      const heading = group.heading?.kind === 'ask' && group.heading.slug ? words.titleOf(group.heading.slug) : words.nobodyNamed;
      const items = group.rows.map((row) => {
        const where = words.titleOf(row.slug ?? '');
        if (row.kind === 'question') return `- [ ] ${where}: ${row.text.trim()}`;
        if (row.kind === 'missing') return `- [ ] ${where}: ${missingLine(documents.get(row.slug), row, unread.has(row.slug), words)}`;
        return null;
      }).filter((item): item is string => item !== null);
      return [`## ${heading}`, '', ...items].join('\n');
    });
  return [...(disputed.length > 0 ? [[`## ${words.saidDifferently}`, '', ...disputed].join('\n')] : []), ...notKnown].join('\n\n');
}
