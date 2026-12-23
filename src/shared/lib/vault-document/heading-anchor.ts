/** A heading's Markdown line as words: no code marks, emphasis or link targets. */
export function plainHeadingText(heading: string): string {
  return heading
    .replace(/`/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|\*/g, '')
    .trim();
}

/**
 * The anchor id a heading gets, shared by a document's outline, which reads the Markdown line, and
 * the viewer, which reads the parsed heading; both pass through `headingAnchorSlug`, so inline
 * markup is stripped here. Letters and numbers of every script are kept, so a Japanese, Chinese or
 * Korean heading gets a real anchor; `_` and `-` stay, and each run of whitespace becomes one `-`.
 * `slugifyName` (node ids) is a separate rule and a vault contract. The bundling script keeps a copy
 * (`scripts/docs-vault/generator/markdown-fields.mjs`), held equal by
 * `tests/contract/vault-format/heading-anchor-parity.contract.test.ts`.
 */
export function headingAnchorSlug(heading: string): string {
  return plainHeadingText(heading)
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

/**
 * One document's ids under `slug`, unique by GitHub's rule: a repeat gets `-1`, `-2` and so on,
 * skipping an id an earlier heading already holds. Make one per document, in heading order.
 */
export function createUniqueSlugger(slug: (heading: string) => string): (heading: string) => string {
  const occurrences = new Map<string, number>();
  return (heading) => {
    const base = slug(heading);
    let id = base;
    while (occurrences.has(id)) {
      const next = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, next);
      id = `${base}-${next}`;
    }
    occurrences.set(id, 0);
    return id;
  };
}
