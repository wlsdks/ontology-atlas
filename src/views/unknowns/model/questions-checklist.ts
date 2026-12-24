import type { ListBlock } from './unknown-figures';

/** The blocks a person answers or decides, which a checklist carries. */
export function askedBlocks(blocks: readonly ListBlock[]): ListBlock[] {
  return blocks.filter(({ figure }) => figure === 'question' || figure === 'kept');
}

/**
 * The questions and the reserved documents as a Markdown checklist, one heading per concept, for a meeting or a message.
 * A reserved document without a note stands as `reservedLine`.
 */
export function questionsChecklist(
  blocks: readonly ListBlock[],
  titleOf: (slug: string) => string,
  reservedLine: string,
): string {
  return blocks
    .map((group) => [
      `## ${titleOf(group.slug)}`,
      '',
      ...group.rows.map((row) => `- [ ] ${row.statement.trim() || reservedLine}`),
    ].join('\n'))
    .join('\n\n');
}
