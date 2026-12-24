import type { MarkdownNode } from '@/shared/lib/library/citation-tree';

/** The section headings Atlas and its agents write in a concept's document, always in English in the file. */
export const CONCEPT_SECTIONS = { Definition: 'definition', Includes: 'includes', Excludes: 'excludes', Evidence: 'evidence', Uncertainty: 'uncertainty', 'Open questions': 'openQuestions' } as const;
export type ConceptSection = (typeof CONCEPT_SECTIONS)[keyof typeof CONCEPT_SECTIONS];

/** How a page words a heading of a concept's document; any heading that is not one of ours comes back as written. */
export type SectionHeading = (heading: string) => string;

const SECTION_DEPTH = 2;
/** The letters that show a text is in the reader's language; a language without one keeps the file's headings. */
const LETTERS_OF_LOCALE: Readonly<Record<string, RegExp>> = { ko: /\p{Script=Hangul}/u, ja: /[\p{Script=Hiragana}\p{Script=Katakana}]/u, zh: /\p{Script=Han}/u };

/** Whether `body` is written in the reader's language, so our headings may stand in it too. O(body). */
export function isWrittenIn(locale: string, body: string): boolean {
  return LETTERS_OF_LOCALE[locale]?.test(body) ?? false;
}

export function conceptSectionOf(heading: string): ConceptSection | null {
  const name = heading.trim();
  return Object.hasOwn(CONCEPT_SECTIONS, name) ? CONCEPT_SECTIONS[name as keyof typeof CONCEPT_SECTIONS] : null;
}

/** Words our section headings through `wordOf`. After the anchors: a heading keeps the address the file gives it. */
export function remarkSectionHeadings(wordOf: SectionHeading) {
  return (tree: MarkdownNode) => {
    for (const node of tree.children ?? []) {
      if (node.type !== 'heading' || node.depth !== SECTION_DEPTH) continue;
      const written = node.children?.filter((child) => child.type !== 'headingAlias') ?? [];
      if (written.length === 1 && written[0]!.type === 'text') written[0]!.value = wordOf(written[0]!.value ?? '');
    }
  };
}
