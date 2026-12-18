import { WIKI_DIR } from '../vault-document/parse-frontmatter';

/**
 * The words of the wiki page contract (`docs/ONTOLOGY-ATLAS-SPEC.md` §11) a screen draws or a brief
 * hands a writer: names, sections, citation syntax and the template. Rust judges a page
 * (`src-tauri/crates/wiki-pages`); `wiki-page-schema.contract.test.ts` holds these to it.
 */

/**
 * Vault folder holding wiki pages. Defined beside the link resolver in `parse-frontmatter.ts` and
 * re-exported so the folder contract and the renderer fold a bare `[[slug]]` into the same name.
 */
export { WIKI_DIR };

/** A file under `wiki/` named with a leading `_` (`_template.md`, `_log.md`) is furniture, not a page. */
export function isWikiFurnitureSlug(slug: string): boolean {
  if (typeof slug !== 'string') return false;
  const name = slug.slice(slug.lastIndexOf('/') + 1);
  return name.startsWith('_');
}
/** Vault folder holding the raw sources a page cites. */
export const WIKI_SOURCES_DIR = 'sources';

/** The five level-2 sections, in this order, always all five. */
export const WIKI_SECTION_ORDER = [
  'Summary',
  'Facts',
  'Decisions',
  'Open questions',
  'Not in sources',
] as const;

/** The `library.wiki.newPageSection.*` key that names each section in the reader's language; the file keeps the English heading. */
export const WIKI_SECTION_MESSAGE_KEYS = {
  Summary: 'summary',
  Facts: 'facts',
  Decisions: 'decisions',
  'Open questions': 'openQuestions',
  'Not in sources': 'notInSources',
} as const satisfies Record<(typeof WIKI_SECTION_ORDER)[number], string>;

/**
 * `[[src:sources/<path>#<anchor>]]`, where the anchor is `p<n>`, `s<n>`, `s<n>r<n>`,
 * `r<n>`, `l<n>`, or `h:<heading-slug>`. An anchor is required: "this document says so
 * somewhere" is not something a reader can check.
 */
export const WIKI_CITATION_ANCHOR_PATTERN =
  'p\\d+|s\\d+(?:r\\d+)?|r\\d+|l\\d+|h:[a-z0-9][a-z0-9-]*';
// The path stops at `[`, `]`, `#` and a line break, so the scan stays linear (twin of the MCP pattern).
export const WIKI_CITATION_PATTERN = `\\[\\[src:(${WIKI_SOURCES_DIR}\\/[^\\][#\\n]+)#(${WIKI_CITATION_ANCHOR_PATTERN})\\]\\]`;

/** What every writer is handed, so the contract test has Rust judge it: no shape here may be off-template. */
export const WIKI_PAGE_TEMPLATE = `---
title: <the page name>
created_by: agent:claude
compiled_at: 2026-01-01T00:00:00Z
sources:
  - sources/<file>
source_hash:
  sources/<file>: <sha256 of the bytes that were read>
status: draft
summary: <one sentence about what this page is about>
---

## Summary

<Two or three sentences. What a reader needs before the facts.>

## Facts

- <One claim, ending in its citation.> [[src:sources/<file>#p1]]
- <Another claim; several citations are fine.> [[src:sources/<file>#p2]] [[src:sources/<file>#p7]]

## Decisions

- <A decision the sources record, with its citation.> [[src:sources/<file>#p4]]

## Open questions

- <Something the sources raise but do not settle.>

## Not in sources

- <Anything you could not ground in a source. It goes here and nowhere else.>
`;
