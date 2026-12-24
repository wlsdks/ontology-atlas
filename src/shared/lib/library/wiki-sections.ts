import type { useTranslations } from 'use-intl';

import type { MarkdownNode } from './citation-tree';
import { WIKI_SECTION_MESSAGE_KEYS, WIKI_SECTION_ORDER } from './wiki-page-schema';

/** The five fixed sections of a wiki page by their English heading, in the reader's language. */
export function wikiSectionLabels(t: ReturnType<typeof useTranslations<'library'>>): ReadonlyMap<string, string> {
  return new Map(WIKI_SECTION_ORDER.map((section) => [section, t(`wiki.newPageSection.${WIKI_SECTION_MESSAGE_KEYS[section]}`)]));
}

const plainText = (node: MarkdownNode): string =>
  node.type === 'text' ? node.value ?? '' : (node.children ?? []).map(plainText).join('');

/** Draws a level-2 heading that is a fixed section by its label; false when it is none. The text it was read from is not changed. */
export function nameWikiSection(node: MarkdownNode, labels: ReadonlyMap<string, string>): boolean {
  if (node.type !== 'heading' || node.depth !== 2) return false;
  const label = labels.get(plainText(node).trim());
  if (!label) return false;
  node.children = [{ type: 'text', value: label }];
  return true;
}

/** Whether a message is a page body: its first level-2 heading is the one a page begins with. */
export function readsAsWikiPage(text: string): boolean {
  return /^ {0,3}##[ \t]+(.*?)[ \t]*$/mu.exec(text)?.[1] === WIKI_SECTION_ORDER[0];
}
