const FRONTMATTER_BLOCK = /^---[\s\S]*?\n---\n?/;

/** The body the preview draws: the leading frontmatter block is not prose. */
export function stripFrontmatterBlock(content: string): string {
  return content.replace(FRONTMATTER_BLOCK, '');
}

/** Where the prose begins: just past the frontmatter block and the blank lines after it. */
export function bodyStartOffset(content: string): number {
  const block = FRONTMATTER_BLOCK.exec(content)?.[0].length ?? 0;
  return block + (/^\n*/.exec(content.slice(block))?.[0].length ?? 0);
}

/** The end of the last property, where another is added; the start of a file that holds none. */
export function fieldsEndOffset(content: string): number {
  return Math.max(FRONTMATTER_BLOCK.exec(content)?.[0].lastIndexOf('\n---') ?? 0, 0);
}
