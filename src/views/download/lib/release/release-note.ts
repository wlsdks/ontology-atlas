/** The frontmatter a release record carries (`docs/records/releases/<tag>.md`), or null when either field is missing. */
export function readReleaseRecord(source: string): { date: string; title: string } | null {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(source)?.[1] ?? '';
  const field = (name: string) => new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(frontmatter)?.[1]?.trim().replace(/^(["'])(.*)\1$/, '$2');
  const date = field('date');
  const title = field('title');
  return date && title ? { date, title } : null;
}
